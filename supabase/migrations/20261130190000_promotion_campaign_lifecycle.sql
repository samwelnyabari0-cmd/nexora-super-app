-- Audited, server-authoritative lifecycle controls for new promotion campaigns.
-- Sponsored Pin participation rows are created here so cancellation can be
-- rejected atomically after the first promoter joins.

alter table public.promotion_campaigns
  add column if not exists paused_at timestamptz;

-- A pending-payment campaign may be cancelled without ever starting its clock.
alter table public.promotion_campaigns
  drop constraint if exists promotion_campaigns_timing_state_check;
alter table public.promotion_campaigns
  add constraint promotion_campaigns_timing_state_check
  check (
    (
      (status = 'pending_payment' or (status = 'cancelled' and payment_status <> 'confirmed'))
      and starts_at is null and ends_at is null
    )
    or
    (
      status <> 'pending_payment'
      and not (status = 'cancelled' and payment_status <> 'confirmed')
      and starts_at is not null and ends_at is not null
    )
  );

create table if not exists public.sponsored_pin_participants (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  promoter_id uuid not null references auth.users(id) on delete restrict,
  joined_at timestamptz not null default now(),
  attribution_token_hash text not null unique,
  status text not null default 'active' check (status in ('active', 'disqualified')),
  unique (campaign_id, promoter_id)
);
create index if not exists sponsored_pin_participants_campaign_joined_idx
  on public.sponsored_pin_participants(campaign_id, joined_at);

alter table public.sponsored_pin_participants enable row level security;
revoke all on public.sponsored_pin_participants from anon, authenticated;
grant all on public.sponsored_pin_participants to service_role;

create table if not exists public.promotion_campaign_audit_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete restrict,
  previous_state text not null,
  new_state text not null,
  reason text not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists promotion_campaign_audit_campaign_created_idx
  on public.promotion_campaign_audit_log(campaign_id, created_at desc);
alter table public.promotion_campaign_audit_log enable row level security;
revoke all on public.promotion_campaign_audit_log from anon, authenticated;
grant all on public.promotion_campaign_audit_log to service_role;

-- Campaign audit history is append-only; corrections are new audit events.
create or replace function public.reject_promotion_campaign_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $audit$
begin
  raise exception 'Campaign audit history is immutable; append a new audit event.';
end;
$audit$;

drop trigger if exists promotion_campaign_audit_log_immutable
  on public.promotion_campaign_audit_log;
create trigger promotion_campaign_audit_log_immutable
before update or delete on public.promotion_campaign_audit_log
for each row execute function public.reject_promotion_campaign_audit_mutation();

revoke all on function public.reject_promotion_campaign_audit_mutation()
  from public, anon, authenticated;

create or replace function public.set_promotion_campaign_status(
  p_campaign_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campaign public.promotion_campaigns%rowtype;
  v_legacy public.boost_campaigns%rowtype;
  v_previous text;
  v_refund_minor bigint := 0;
  v_spent_minor bigint := 0;
  v_commission_minor bigint := 0;
  v_reward_pool_minor bigint := 0;
  v_remaining_pool_minor bigint := 0;
  v_paused_for interval;
begin
  if v_user is null then raise exception 'Sign in to manage this campaign.'; end if;
  if p_action not in ('pause', 'resume', 'cancel') then
    raise exception 'Unsupported campaign action.';
  end if;

  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id and owner_id = v_user
  for update;
  if not found then raise exception 'Campaign not found.'; end if;
  v_previous := v_campaign.status;

  if p_action = 'pause' then
    if v_campaign.campaign_type <> 'regular' or v_campaign.status <> 'active' then
      raise exception 'Only an active Regular Promotion can be paused.';
    end if;
    update public.promotion_campaigns
      set status = 'paused', paused_at = now(), updated_at = now()
      where id = p_campaign_id;
    if v_campaign.legacy_campaign_id is not null then
      update public.boost_campaigns set status = 'paused', updated_at = now()
        where id = v_campaign.legacy_campaign_id;
    end if;
    insert into public.promotion_campaign_audit_log(
      campaign_id, actor_id, previous_state, new_state, reason
    ) values (p_campaign_id, v_user, v_previous, 'paused', 'owner_pause');
    return jsonb_build_object('status', 'paused', 'refund_minor', 0);
  end if;

  if p_action = 'resume' then
    if v_campaign.campaign_type <> 'regular'
      or v_campaign.status <> 'paused'
      or v_campaign.paused_at is null then
      raise exception 'Only a paused Regular Promotion can be resumed.';
    end if;
    v_paused_for := greatest(interval '0 seconds', now() - v_campaign.paused_at);
    update public.promotion_campaigns
      set status = 'active',
          ends_at = ends_at + v_paused_for,
          paused_at = null,
          updated_at = now()
      where id = p_campaign_id;
    if v_campaign.legacy_campaign_id is not null then
      update public.boost_campaigns
        set status = 'active', ends_at = ends_at + v_paused_for, updated_at = now()
        where id = v_campaign.legacy_campaign_id;
    end if;
    insert into public.promotion_campaign_audit_log(
      campaign_id, actor_id, previous_state, new_state, reason, metadata
    ) values (
      p_campaign_id, v_user, v_previous, 'active', 'owner_resume',
      jsonb_build_object('paused_seconds', extract(epoch from v_paused_for))
    );
    return jsonb_build_object('status', 'active', 'refund_minor', 0);
  end if;

  -- A payment already received but not activated is held for refund review;
  -- an owner action must never erase that outstanding provider obligation.
  if v_campaign.payment_status = 'refund_pending' then
    raise exception 'This payment is awaiting refund review and cannot be cancelled here.';
  end if;

  -- Cancellation is allowed only for regular promotions, or for a Sponsored
  -- Pin before the first promoter has joined. Once joined, escrow is protected.
  if v_campaign.campaign_type = 'sponsored_pin' then
    if exists (
      select 1 from public.sponsored_pin_participants
      where campaign_id = p_campaign_id
    ) then
      raise exception 'Sponsored Pin cannot be cancelled after a promoter joins.';
    end if;
    if v_campaign.status not in ('active', 'pending_payment') then
      raise exception 'Sponsored Pin is not cancellable in its current state.';
    end if;
  elsif v_campaign.campaign_type = 'regular' then
    if v_campaign.status not in ('active', 'paused', 'pending_payment') then
      raise exception 'Regular Promotion is not cancellable in its current state.';
    end if;
  end if;

  if v_campaign.payment_status = 'confirmed' then
    if v_campaign.legacy_campaign_id is null then
      raise exception 'Campaign delivery record is missing; cancellation requires review.';
    end if;
    select * into v_legacy
      from public.boost_campaigns
      where id = v_campaign.legacy_campaign_id
      for update;
    if not found then raise exception 'Campaign delivery record is missing.'; end if;

    if v_campaign.campaign_type = 'regular' then
      v_spent_minor := least(
        v_campaign.total_budget_minor,
        greatest(0, ceil(coalesce(v_legacy.spent_amount, 0) * 100)::bigint)
      );
      v_refund_minor := greatest(0, v_campaign.total_budget_minor - v_spent_minor);
    else
      v_refund_minor := v_campaign.total_budget_minor;
    end if;

    if v_refund_minor > 0 then
      perform public.post_promotion_wallet_transaction(
        v_user, 'promotional_balance', 'credit', 'campaign_refund',
        v_refund_minor, 'promotion_cancel_refund:' || p_campaign_id::text,
        v_user, v_campaign.legacy_campaign_id,
        'promotion_cancel_refund:' || p_campaign_id::text,
        jsonb_build_object(
          'promotion_campaign_id', p_campaign_id,
          'reason', 'owner_cancel',
          'campaign_type', v_campaign.campaign_type
        )
      );
    end if;

    if v_campaign.campaign_type = 'regular' and v_refund_minor > 0 then
      perform public.post_promotion_ledger_entry(
        'regular_revenue', v_campaign.legacy_campaign_id, v_user,
        'revenue_reversed', -v_refund_minor,
        'promotion_cancel_revenue_reverse:' || p_campaign_id::text,
        null, jsonb_build_object('promotion_campaign_id', p_campaign_id, 'reason', 'owner_cancel')
      );
    elsif v_campaign.campaign_type = 'sponsored_pin' then
      select commission_minor, reward_pool_minor, remaining_pool_minor
        into v_commission_minor, v_reward_pool_minor, v_remaining_pool_minor
        from public.sponsored_pin_reward_pools
        where campaign_id = p_campaign_id and status = 'open'
        for update;
      if not found or v_remaining_pool_minor <> v_reward_pool_minor then
        raise exception 'Sponsored Pin reward pool is missing or already allocated; cancellation requires review.';
      end if;
      if v_commission_minor > 0 then
        perform public.post_promotion_ledger_entry(
          'pin_commission', v_campaign.legacy_campaign_id, v_user,
          'commission_reversed', -v_commission_minor,
          'promotion_cancel_commission_reverse:' || p_campaign_id::text,
          null, jsonb_build_object('promotion_campaign_id', p_campaign_id, 'reason', 'owner_cancel_before_join')
        );
      end if;
      update public.sponsored_pin_reward_pools
        set remaining_pool_minor = 0, status = 'returned', updated_at = now()
        where campaign_id = p_campaign_id and status = 'open';
    end if;
  end if;

  update public.promotion_campaigns
    set status = 'cancelled', paused_at = null, updated_at = now()
    where id = p_campaign_id;
  if v_campaign.legacy_campaign_id is not null then
    update public.boost_campaigns
      set status = 'cancelled', updated_at = now()
      where id = v_campaign.legacy_campaign_id;
  end if;

  insert into public.promotion_campaign_audit_log(
    campaign_id, actor_id, previous_state, new_state, reason, metadata
  ) values (
    p_campaign_id, v_user, v_previous, 'cancelled', 'owner_cancel',
    jsonb_build_object('refund_minor', v_refund_minor, 'campaign_type', v_campaign.campaign_type)
  );

  return jsonb_build_object(
    'status', 'cancelled',
    'refund_minor', v_refund_minor,
    'refund_kes', v_refund_minor::numeric / 100
  );
end;
$$;

revoke all on function public.set_promotion_campaign_status(uuid, text) from public, anon;
grant execute on function public.set_promotion_campaign_status(uuid, text) to authenticated;
