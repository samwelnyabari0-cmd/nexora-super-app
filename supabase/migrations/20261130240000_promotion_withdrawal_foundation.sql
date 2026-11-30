-- Withdrawal foundation: verified payout destinations, fee-inclusive requests, and immutable audit trail.
-- All amounts are KES minor units. A withdrawal request reserves the full requested amount.
-- Provider payout integrations and OTP delivery are added in subsequent application tasks.

create table if not exists public.promotion_payout_destinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  method text not null check (method in ('mpesa','bank')),
  display_label text not null check (length(trim(display_label)) between 2 and 80),
  destination_token text not null,
  destination_last4 text not null check (destination_last4 ~ '^[0-9]{4}$'),
  provider_code text,
  verified_at timestamptz,
  verification_method text check (verification_method in ('otp','provider_name_match','admin_review')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, method, destination_token)
);
create unique index if not exists promotion_payout_one_active_destination
  on public.promotion_payout_destinations(user_id) where is_active;
create index if not exists promotion_payout_destinations_owner_idx
  on public.promotion_payout_destinations(user_id, created_at desc);

create table if not exists public.promotion_withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  destination_id uuid not null references public.promotion_payout_destinations(id) on delete restrict,
  method text not null check (method in ('mpesa','bank')),
  destination_snapshot jsonb not null check (jsonb_typeof(destination_snapshot) = 'object'),
  requested_amount_minor bigint not null check (requested_amount_minor >= 50000),
  fee_amount_minor bigint not null check (fee_amount_minor >= 0),
  payout_amount_minor bigint not null check (payout_amount_minor > 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending'
    check (status in ('pending','held_for_review','processing','queued','paid','failed','cancelled')),
  hold_reason text,
  provider_reference text unique,
  provider_payout_id text,
  failure_reason text,
  idempotency_key text not null unique check (length(idempotency_key) between 8 and 200),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  processed_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (requested_amount_minor = fee_amount_minor + payout_amount_minor)
);
create index if not exists promotion_withdrawal_owner_idx
  on public.promotion_withdrawal_requests(user_id, requested_at desc);
create index if not exists promotion_withdrawal_queue_idx
  on public.promotion_withdrawal_requests(status, requested_at)
  where status in ('pending','held_for_review','queued');

create table if not exists public.promotion_withdrawal_audit_log (
  id bigint generated always as identity primary key,
  withdrawal_id uuid not null references public.promotion_withdrawal_requests(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete restrict,
  previous_state text,
  new_state text not null,
  reason text not null check (length(trim(reason)) between 3 and 500),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

alter table public.promotion_payout_destinations enable row level security;
alter table public.promotion_withdrawal_requests enable row level security;
alter table public.promotion_withdrawal_audit_log enable row level security;
revoke all on public.promotion_payout_destinations,
  public.promotion_withdrawal_requests,
  public.promotion_withdrawal_audit_log from public, anon, authenticated;
grant select on public.promotion_payout_destinations,
  public.promotion_withdrawal_requests to authenticated;
grant all on public.promotion_payout_destinations,
  public.promotion_withdrawal_requests,
  public.promotion_withdrawal_audit_log to service_role;

drop policy if exists "Users read own payout destinations" on public.promotion_payout_destinations;
create policy "Users read own payout destinations"
  on public.promotion_payout_destinations for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users read own withdrawal requests" on public.promotion_withdrawal_requests;
create policy "Users read own withdrawal requests"
  on public.promotion_withdrawal_requests for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.quote_promotion_withdrawal_fee(
  p_method text,
  p_requested_amount_minor bigint
)
returns table(fee_amount_minor bigint, payout_amount_minor bigint)
language plpgsql
immutable
set search_path = ''
as $$
declare v_fee bigint;
begin
  if p_method not in ('mpesa','bank') then raise exception 'Unsupported payout method.'; end if;
  if p_requested_amount_minor is null or p_requested_amount_minor < 50000 then
    raise exception 'Minimum withdrawal is KES 500.';
  end if;
  if p_method = 'mpesa' then
    v_fee := case
      when p_requested_amount_minor <= 150000 then 2000
      when p_requested_amount_minor <= 2000000 then 4000
      else 6000 end;
  else
    v_fee := case
      when p_requested_amount_minor <= 1000000 then 8000
      when p_requested_amount_minor <= 5000000 then 12000
      else 14000 end;
  end if;
  if p_requested_amount_minor <= v_fee then
    raise exception 'Withdrawal amount must exceed the transfer fee.';
  end if;
  return query select v_fee, p_requested_amount_minor - v_fee;
end;
$$;
revoke all on function public.quote_promotion_withdrawal_fee(text,bigint) from public, anon;
grant execute on function public.quote_promotion_withdrawal_fee(text,bigint) to authenticated, service_role;

create or replace function public.request_promotion_withdrawal(
  p_user_id uuid,
  p_destination_id uuid,
  p_requested_amount_minor bigint,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_destination public.promotion_payout_destinations%rowtype;
  v_fee bigint;
  v_payout bigint;
  v_status text;
  v_request public.promotion_withdrawal_requests%rowtype;
  v_wallet jsonb;
  v_count bigint;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_user_id is null or p_destination_id is null then raise exception 'User and payout destination are required.'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception 'Valid idempotency key required.'; end if;

  select * into v_destination
  from public.promotion_payout_destinations
  where id = p_destination_id and user_id = p_user_id
    and is_active and verified_at is not null
  for update;
  if not found then raise exception 'Choose an active, verified payout destination.'; end if;

  select fee_amount_minor, payout_amount_minor into v_fee, v_payout
  from public.quote_promotion_withdrawal_fee(v_destination.method, p_requested_amount_minor);

  select * into v_request
  from public.promotion_withdrawal_requests
  where idempotency_key = p_idempotency_key;
  if found then
    if v_request.user_id <> p_user_id or v_request.destination_id <> p_destination_id
      or v_request.requested_amount_minor <> p_requested_amount_minor
      or v_request.fee_amount_minor <> v_fee or v_request.payout_amount_minor <> v_payout then
      raise exception 'Idempotency key replay does not match the original withdrawal.';
    end if;
    return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,
      'status',v_request.status,'requested_amount_minor',v_request.requested_amount_minor,
      'fee_amount_minor',v_request.fee_amount_minor,'payout_amount_minor',v_request.payout_amount_minor);
  end if;

  select count(*) into v_count
  from public.promotion_withdrawal_requests
  where user_id = p_user_id
    and status in ('pending','held_for_review','processing','queued');
  if v_count >= 3 then raise exception 'You already have three withdrawals awaiting completion.'; end if;

  -- KES 50,000+ held for review. Cumulative KES 100,000+ requires full identity verification.
  select case
    when p_requested_amount_minor >= 5000000 then 'held_for_review'
    when coalesce(sum(requested_amount_minor) filter (where status in ('paid','processing','queued','pending','held_for_review')),0)
       + p_requested_amount_minor >= 10000000 then 'held_for_review'
    else 'pending' end
  into v_status
  from public.promotion_withdrawal_requests
  where user_id = p_user_id;

  if v_status = 'pending' then
    v_wallet := public.post_promotion_wallet_transaction(
      p_user_id,'withdrawable_earnings','debit','reward_withdrawal',
      p_requested_amount_minor,'withdrawal_reserve:' || md5(p_idempotency_key),
      p_user_id,null,p_idempotency_key,
      jsonb_build_object('purpose','withdrawal_reservation','fee_minor',v_fee,'payout_minor',v_payout)
    );
  else
    -- Reserve funds even while held; no money leaves the platform before review.
    v_wallet := public.post_promotion_wallet_transaction(
      p_user_id,'withdrawable_earnings','debit','reward_withdrawal',
      p_requested_amount_minor,'withdrawal_reserve:' || md5(p_idempotency_key),
      p_user_id,null,p_idempotency_key,
      jsonb_build_object('purpose','withdrawal_reservation','fee_minor',v_fee,'payout_minor',v_payout,'security_hold',true)
    );
  end if;

  insert into public.promotion_withdrawal_requests(
    user_id,destination_id,method,destination_snapshot,requested_amount_minor,
    fee_amount_minor,payout_amount_minor,status,hold_reason,idempotency_key
  ) values (
    p_user_id,v_destination.id,v_destination.method,
    jsonb_build_object('method',v_destination.method,'label',v_destination.display_label,
      'last4',v_destination.destination_last4,'provider_code',v_destination.provider_code),
    p_requested_amount_minor,v_fee,v_payout,v_status,
    case when v_status='held_for_review' then 'Security review and identity checks required.' else null end,
    p_idempotency_key
  ) returning * into v_request;

  insert into public.promotion_withdrawal_audit_log(
    withdrawal_id,actor_id,previous_state,new_state,reason,metadata
  ) values (
    v_request.id,p_user_id,null,v_status,'Withdrawal request created',
    jsonb_build_object('requested_amount_minor',p_requested_amount_minor,'fee_amount_minor',v_fee,'payout_amount_minor',v_payout)
  );

  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,
    'status',v_status,'requested_amount_minor',p_requested_amount_minor,
    'fee_amount_minor',v_fee,'payout_amount_minor',v_payout);
end;
$$;
revoke all on function public.request_promotion_withdrawal(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.request_promotion_withdrawal(uuid,uuid,bigint,text) to service_role;

create or replace function public.fail_promotion_withdrawal(
  p_withdrawal_id uuid,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_request public.promotion_withdrawal_requests%rowtype; v_wallet jsonb;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then raise exception 'Service role required.'; end if;
  select * into v_request from public.promotion_withdrawal_requests where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal not found.'; end if;
  if v_request.status='failed' then
    return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status','failed');
  end if;
  if v_request.status not in ('processing','queued','pending','held_for_review') then
    raise exception 'Only an unpaid withdrawal can be failed and restored.';
  end if;
  v_wallet := public.post_promotion_wallet_transaction(
    v_request.user_id,'withdrawable_earnings','credit','admin_adjustment',
    v_request.requested_amount_minor,'withdrawal_restore:' || md5(p_idempotency_key),
    null,null,p_idempotency_key,
    jsonb_build_object('withdrawal_id',v_request.id,'reason',left(coalesce(p_reason,'Payout failed'),500))
  );
  update public.promotion_withdrawal_requests
  set status='failed',failure_reason=left(coalesce(p_reason,'Payout failed'),500),updated_at=now()
  where id=v_request.id;
  insert into public.promotion_withdrawal_audit_log(withdrawal_id,actor_id,previous_state,new_state,reason)
  values(v_request.id,null,v_request.status,'failed',left(coalesce(p_reason,'Payout failed'),500));
  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status','failed');
end;
$$;
revoke all on function public.fail_promotion_withdrawal(uuid,text,text) from public, anon, authenticated;
grant execute on function public.fail_promotion_withdrawal(uuid,text,text) to service_role;
