-- Promotion commission, owner earnings ledger, and retry-safe campaign creation.
alter table public.boost_campaigns
  add column if not exists request_id uuid;

create unique index if not exists boost_campaigns_owner_request_uidx
  on public.boost_campaigns(owner_id, request_id)
  where request_id is not null;

create table if not exists public.promotion_commission_ledger (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique references public.boost_campaigns(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  payment_method text not null check (payment_method in ('wallet','paystack')),
  payment_reference text,
  budget_amount numeric(12,2) not null check (budget_amount > 0),
  commission_rate numeric(5,4) not null default 0.1000 check (commission_rate = 0.1000),
  commission_amount numeric(12,2) not null check (commission_amount >= 0),
  currency varchar(3) not null default 'KES' check (currency = 'KES'),
  status text not null check (status in ('earned','refunded','reversed')),
  earned_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists promotion_commission_ledger_earned_idx
  on public.promotion_commission_ledger(status, earned_at desc);
alter table public.promotion_commission_ledger enable row level security;
revoke all on public.promotion_commission_ledger from public, anon, authenticated;
grant all on public.promotion_commission_ledger to service_role;

drop function if exists public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb);
create function public.create_wallet_boost_campaign(
  p_post_id uuid, p_daily_budget numeric, p_duration_days integer,
  p_goal text, p_targeting jsonb, p_request_id uuid
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_budget numeric(12,2);
  v_fee numeric(12,2);
  v_charge numeric(12,2);
  v_balance numeric(12,2);
  v_id uuid;
begin
  if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
  if p_request_id is null then raise exception 'A campaign request ID is required.'; end if;
  if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
  if p_daily_budget < 100 or p_daily_budget > 5000 or p_duration_days not between 1 and 30 then raise exception 'Choose a valid daily budget and duration.'; end if;
  if p_goal not in ('views','profile','messages','pin') then raise exception 'Invalid campaign goal.'; end if;
  if jsonb_typeof(coalesce(p_targeting,'{}'::jsonb)) <> 'object' then raise exception 'Invalid audience targeting.'; end if;
  if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then raise exception 'Choose your own published public post.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_request_id::text, 0));
  perform 1 from public.profiles where id=v_user for update;
  select id into v_id from public.boost_campaigns where owner_id=v_user and request_id=p_request_id;
  if v_id is not null then return v_id; end if;

  v_budget := round(p_daily_budget * p_duration_days, 2);
  v_fee := round(v_budget * 0.10, 2);
  v_charge := v_budget + v_fee;
  select coalesce(sum(case when kind='in' and status='completed' and verified_at is not null then amount when kind='out' and status='completed' then -amount else 0 end),0)
    into v_balance from public.wallet_txns where user_id=v_user and currency='KES';
  if v_balance < v_charge then raise exception 'Insufficient Nexora Wallet balance. The 10%% promotion fee is added to your campaign budget.'; end if;

  insert into public.boost_campaigns(owner_id,post_id,goal,daily_budget,total_budget,platform_fee,duration_days,targeting,payment_method,status,starts_at,ends_at,request_id)
  values(v_user,p_post_id,p_goal,p_daily_budget,v_budget,v_fee,p_duration_days,coalesce(p_targeting,'{}'::jsonb),'wallet','active',now(),now()+make_interval(days=>p_duration_days),p_request_id)
  returning id into v_id;

  insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
  values(v_user,'out',v_budget,'Nexora boost escrow','Campaign budget reserved for paced delivery.','KES','Nexora Wallet','completed',now());
  insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
  values(v_user,'out',v_fee,'Nexora promotion commission','10% platform commission; separate from campaign delivery budget.','KES','Nexora Wallet','completed',now());

  insert into public.promotion_commission_ledger(campaign_id,owner_id,payment_method,budget_amount,commission_amount,status,earned_at)
  values(v_id,v_user,'wallet',v_budget,v_fee,'earned',now());
  return v_id;
end; $$;
revoke all on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb,uuid) from public,anon;
grant execute on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb,uuid) to authenticated;

drop function if exists public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb);
create function public.create_pending_paystack_boost_campaign(
  p_post_id uuid, p_daily_budget numeric, p_duration_days integer,
  p_goal text, p_targeting jsonb, p_request_id uuid
) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_user uuid := auth.uid(); v_id uuid; v_budget numeric(12,2); v_fee numeric(12,2);
begin
  if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
  if p_request_id is null then raise exception 'A campaign request ID is required.'; end if;
  if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
  if p_daily_budget < 100 or p_daily_budget > 5000 or p_duration_days not between 1 and 30 then raise exception 'Choose a valid daily budget and duration.'; end if;
  if p_goal not in ('views','profile','messages','pin') then raise exception 'Invalid campaign goal.'; end if;
  if jsonb_typeof(coalesce(p_targeting,'{}'::jsonb)) <> 'object' then raise exception 'Invalid audience targeting.'; end if;
  if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then raise exception 'Choose your own published public post.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_request_id::text, 0));
  select id into v_id from public.boost_campaigns where owner_id=v_user and request_id=p_request_id;
  if v_id is not null then return v_id; end if;

  v_budget := round(p_daily_budget * p_duration_days, 2);
  v_fee := round(v_budget * 0.10, 2);
  insert into public.boost_campaigns(owner_id,post_id,goal,daily_budget,total_budget,platform_fee,duration_days,targeting,payment_method,status,request_id)
  values(v_user,p_post_id,p_goal,p_daily_budget,v_budget,v_fee,p_duration_days,coalesce(p_targeting,'{}'::jsonb),'paystack','pending_payment',p_request_id)
  returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb,uuid) from public,anon;
grant execute on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb,uuid) to authenticated;

create or replace function public.activate_paystack_boost_campaign(
  p_campaign_id uuid, p_owner_id uuid, p_reference text, p_paid_amount numeric
) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_campaign public.boost_campaigns%rowtype; v_charge numeric(12,2);
begin
  if coalesce(current_setting('role',true),'') <> 'service_role' then raise exception 'Server verification required.'; end if;
  select * into v_campaign from public.boost_campaigns where id=p_campaign_id and owner_id=p_owner_id for update;
  if not found then raise exception 'Campaign not found.'; end if;
  if v_campaign.status='active' and v_campaign.payment_reference=p_reference then return true; end if;
  if v_campaign.status <> 'pending_payment' or v_campaign.payment_method <> 'paystack' then raise exception 'Campaign is not awaiting payment.'; end if;
  v_charge := v_campaign.total_budget + v_campaign.platform_fee;
  if round(p_paid_amount,2) <> v_charge then raise exception 'Verified payment amount does not match campaign budget plus 10%% commission.'; end if;

  update public.boost_campaigns set status='active',payment_reference=p_reference,starts_at=now(),ends_at=now()+make_interval(days=>duration_days),updated_at=now() where id=p_campaign_id;
  insert into public.wallet_txns(user_id,kind,amount,label,note,gateway_reference,currency,payment_channel,status,verified_at)
  values(p_owner_id,'in',v_charge,'Paystack promotion payment','Verified campaign budget plus 10% Nexora commission.',p_reference,'KES','Paystack','completed',now())
  on conflict(gateway_reference) where gateway_reference is not null do nothing;
  insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
  values(p_owner_id,'out',v_charge,'Paystack promotion settlement','Direct Paystack campaign payment; not a Nexora Wallet balance credit.','KES','Paystack Settlement','completed',now());
  insert into public.promotion_commission_ledger(campaign_id,owner_id,payment_method,payment_reference,budget_amount,commission_amount,status,earned_at)
  values(p_campaign_id,p_owner_id,'paystack',p_reference,v_campaign.total_budget,v_campaign.platform_fee,'earned',now())
  on conflict(campaign_id) do nothing;
  return true;
end; $$;
revoke all on function public.activate_paystack_boost_campaign(uuid,uuid,text,numeric) from public,anon,authenticated;
grant execute on function public.activate_paystack_boost_campaign(uuid,uuid,text,numeric) to service_role;

create or replace function public.set_boost_campaign_status(p_campaign_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_campaign public.boost_campaigns%rowtype; v_refund numeric(12,2);
begin
  select * into v_campaign from public.boost_campaigns where id=p_campaign_id and owner_id=v_user for update;
  if not found then raise exception 'Campaign not found.'; end if;
  if p_action='pause' and v_campaign.status='active' then
    update public.boost_campaigns set status='paused',updated_at=now() where id=p_campaign_id;
  elsif p_action='resume' and v_campaign.status='paused' and v_campaign.ends_at>now() and v_campaign.spent_amount<v_campaign.total_budget then
    update public.boost_campaigns set status='active',updated_at=now() where id=p_campaign_id;
  elsif p_action='cancel' and v_campaign.status in ('active','paused','pending_payment') then
    if v_campaign.status='pending_payment' then
      update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
      return jsonb_build_object('status','cancelled','wallet_refund',0,'refund_note','No payment was captured; no refund is due.');
    end if;
    if v_campaign.payment_method='wallet' then
      v_refund:=greatest(0,v_campaign.total_budget-v_campaign.spent_amount);
      if v_refund>0 then
        insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
        values(v_user,'in',v_refund,'Boost campaign refund','Unspent campaign budget returned after cancellation. Commission is retained after launch.','KES','Nexora Wallet','completed',now());
      end if;
      update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
      return jsonb_build_object('status','cancelled','wallet_refund',v_refund,'refund_note','Unspent budget returned. Commission retained after launch.');
    end if;
    update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
    return jsonb_build_object('status','cancelled','wallet_refund',0,'refund_note','Unused campaign budget requires a verified Paystack gateway refund. Commission is retained after launch.');
  else
    raise exception 'That campaign action is not available.';
  end if;
  return jsonb_build_object('status',p_action);
end; $$;
revoke all on function public.set_boost_campaign_status(uuid,text) from public,anon;
grant execute on function public.set_boost_campaign_status(uuid,text) to authenticated;
