-- Additive campaign model for Regular Promotions and Sponsored Pins.
-- Legacy boost_campaigns remain intact for existing delivery/history. New
-- campaigns link to the legacy delivery row only after funds are confirmed.

create table if not exists public.promotion_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  post_id uuid references public.user_media_posts(id) on delete set null,
  post_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(post_snapshot) = 'object'),
  campaign_type text not null check (campaign_type in ('regular', 'sponsored_pin')),
  goal text not null check (goal in ('views', 'profile', 'messages', 'pin')),
  pin_tier text check (pin_tier in ('top6', 'top10', 'top20')),
  total_budget_minor bigint not null check (total_budget_minor > 0),
  duration_minutes integer not null,
  targeting jsonb not null default '{}'::jsonb check (jsonb_typeof(targeting) = 'object'),
  payment_method text not null check (payment_method in ('wallet', 'paystack')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'confirmed', 'failed', 'refund_pending', 'refunded')),
  payment_reference text unique,
  status text not null default 'pending_payment' check (status in ('pending_payment', 'active', 'paused', 'cancelled', 'ended_settling', 'completed', 'policy_removed')),
  legacy_campaign_id uuid references public.boost_campaigns(id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (campaign_type = 'regular' and goal <> 'pin' and pin_tier is null
      and duration_minutes between 1440 and 43200
      and total_budget_minor >= 20000)
    or
    (campaign_type = 'sponsored_pin' and goal = 'pin' and pin_tier is not null
      and duration_minutes between 1440 and 20160
      and total_budget_minor >= case pin_tier when 'top6' then 100000 when 'top10' then 500000 when 'top20' then 1000000 else 9223372036854775807 end)
  ),
  check (
    (status in ('pending_payment', 'policy_removed') and starts_at is null and ends_at is null)
    or (status not in ('pending_payment', 'policy_removed') and starts_at is not null and ends_at is not null)
  )
);

create index if not exists promotion_campaigns_owner_created_idx
  on public.promotion_campaigns(owner_id, created_at desc);
create index if not exists promotion_campaigns_discovery_idx
  on public.promotion_campaigns(status, ends_at)
  where campaign_type = 'sponsored_pin' and status = 'active';

create table if not exists public.sponsored_pin_reward_pools (
  campaign_id uuid primary key references public.promotion_campaigns(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  gross_budget_minor bigint not null check (gross_budget_minor > 0),
  commission_minor bigint not null check (commission_minor >= 0),
  reward_pool_minor bigint not null check (reward_pool_minor >= 0),
  remaining_pool_minor bigint not null check (remaining_pool_minor >= 0),
  status text not null default 'open' check (status in ('open', 'settling', 'settled', 'returned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (commission_minor + reward_pool_minor = gross_budget_minor),
  check (remaining_pool_minor <= reward_pool_minor)
);

alter table public.promotion_campaigns enable row level security;
alter table public.sponsored_pin_reward_pools enable row level security;
revoke all on public.promotion_campaigns, public.sponsored_pin_reward_pools from anon, authenticated;
grant select on public.promotion_campaigns to authenticated;
grant all on public.promotion_campaigns, public.sponsored_pin_reward_pools to service_role;
drop policy if exists promotion_campaigns_select_owner on public.promotion_campaigns;
create policy promotion_campaigns_select_owner on public.promotion_campaigns
  for select to authenticated using (owner_id = (select auth.uid()));

create or replace function public.create_promotion_campaign(
  p_post_id uuid,
  p_campaign_type text,
  p_goal text,
  p_pin_tier text,
  p_total_budget_minor bigint,
  p_duration_minutes integer,
  p_payment_method text,
  p_targeting jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_post public.user_media_posts%rowtype;
  v_id uuid;
  v_days integer;
  v_daily_budget numeric(12,2);
  v_legacy_id uuid;
  v_commission bigint;
  v_pool bigint;
begin
  if v_owner is null then raise exception 'Sign in to create a campaign.'; end if;
  if public.is_my_account_suspended() is distinct from false then
    raise exception 'Account status does not allow promotions.';
  end if;
  if p_payment_method not in ('wallet', 'paystack') then raise exception 'Unsupported payment method.'; end if;
  if jsonb_typeof(coalesce(p_targeting, '{}'::jsonb)) <> 'object' then raise exception 'Invalid audience targeting.'; end if;
  select * into v_post from public.user_media_posts
   where id = p_post_id and user_id = v_owner and audience = 'public'
   for share;
  if not found then raise exception 'Choose your own published public post.'; end if;

  if p_campaign_type = 'regular' then
    if p_goal not in ('views', 'profile', 'messages') or p_pin_tier is not null
      or p_total_budget_minor < 20000 or p_duration_minutes not between 1440 and 43200 then
      raise exception 'Invalid Regular Promotion budget, goal, or duration.';
    end if;
  elsif p_campaign_type = 'sponsored_pin' then
    if p_goal <> 'pin' or p_pin_tier not in ('top6', 'top10', 'top20')
      or p_duration_minutes not between 1440 and 20160 then
      raise exception 'Invalid Sponsored Pin tier, goal, or duration.';
    end if;
    if p_total_budget_minor < (case p_pin_tier when 'top6' then 100000 when 'top10' then 500000 when 'top20' then 1000000 else 9223372036854775807 end) then
      raise exception 'Sponsored Pin budget is below the selected tier minimum.';
    end if;
  else
    raise exception 'Unsupported campaign type.';
  end if;
  if p_total_budget_minor <= 0 then raise exception 'Campaign budget must be positive.'; end if;

  insert into public.promotion_campaigns(
    owner_id, post_id, post_snapshot, campaign_type, goal, pin_tier,
    total_budget_minor, duration_minutes, targeting, payment_method
  ) values (
    v_owner, p_post_id,
    jsonb_build_object('caption', v_post.caption, 'media_url', v_post.media_url,
      'media_type', v_post.media_type, 'thumbnail_url', v_post.thumbnail_url,
      'content_type', v_post.content_type),
    p_campaign_type, p_goal, p_pin_tier, p_total_budget_minor,
    p_duration_minutes, coalesce(p_targeting, '{}'::jsonb), p_payment_method
  ) returning id into v_id;

  if p_payment_method = 'wallet' then
    perform public.post_promotion_wallet_transaction(
      v_owner, 'promotional_balance', 'debit', 'campaign_reserve',
      p_total_budget_minor, 'promotion_reserve:' || v_id::text,
      v_owner, null, 'promotion_reserve:' || v_id::text,
      jsonb_build_object('promotion_campaign_id', v_id)
    );
    update public.promotion_campaigns
      set payment_status = 'confirmed', status = 'active',
          starts_at = now(), ends_at = now() + make_interval(mins => p_duration_minutes),
          updated_at = now()
      where id = v_id;
  end if;

  if p_payment_method = 'wallet' then
    v_days := ceil(p_duration_minutes / 1440.0)::integer;
    v_daily_budget := greatest(100, ceil((p_total_budget_minor::numeric / 100) / v_days));
    insert into public.boost_campaigns(
      owner_id, post_id, goal, daily_budget, total_budget, duration_days,
      targeting, payment_method, status, starts_at, ends_at
    ) values (
      v_owner, p_post_id, p_goal, v_daily_budget,
      p_total_budget_minor::numeric / 100, v_days, coalesce(p_targeting, '{}'::jsonb),
      'wallet', 'active', now(), now() + make_interval(mins => p_duration_minutes)
    ) returning id into v_legacy_id;
    update public.promotion_campaigns set legacy_campaign_id = v_legacy_id where id = v_id;
  end if;

  if p_campaign_type = 'regular' and p_payment_method = 'wallet' then
    perform public.post_promotion_ledger_entry(
      'regular_revenue', v_legacy_id, v_owner, 'revenue_recognized',
      p_total_budget_minor, 'promotion_revenue:' || v_id::text, null,
      jsonb_build_object('promotion_campaign_id', v_id)
    );
  elsif p_campaign_type = 'sponsored_pin' and p_payment_method = 'wallet' then
    v_commission := floor((p_total_budget_minor::numeric * 10 + 50) / 100)::bigint;
    v_pool := p_total_budget_minor - v_commission;
    insert into public.sponsored_pin_reward_pools(
      campaign_id, owner_id, gross_budget_minor, commission_minor,
      reward_pool_minor, remaining_pool_minor
    ) values (v_id, v_owner, p_total_budget_minor, v_commission, v_pool, v_pool);
    perform public.post_promotion_ledger_entry(
      'pin_commission', v_legacy_id, v_owner, 'commission_earned',
      v_commission, 'pin_commission:' || v_id::text, null,
      jsonb_build_object('promotion_campaign_id', v_id)
    );
  end if;
  return v_id;
end;
$$;
revoke all on function public.create_promotion_campaign(uuid,text,text,text,bigint,integer,text,jsonb) from public, anon;
grant execute on function public.create_promotion_campaign(uuid,text,text,text,bigint,integer,text,jsonb) to authenticated;

create or replace function public.activate_promotion_campaign(
  p_campaign_id uuid,
  p_owner_id uuid,
  p_reference text,
  p_paid_amount_minor bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_days integer;
  v_daily_budget numeric(12,2);
  v_legacy_id uuid;
  v_commission bigint;
  v_pool bigint;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Server payment verification required.';
  end if;
  select * into v_campaign from public.promotion_campaigns
    where id = p_campaign_id and owner_id = p_owner_id for update;
  if not found then raise exception 'Campaign not found.'; end if;
  if v_campaign.payment_status = 'confirmed' and v_campaign.payment_reference = p_reference then return true; end if;
  if v_campaign.status <> 'pending_payment' or v_campaign.payment_method <> 'paystack'
    or v_campaign.payment_status <> 'pending' then
    raise exception 'Campaign is not awaiting Paystack payment.';
  end if;
  if p_paid_amount_minor <> v_campaign.total_budget_minor then
    raise exception 'Verified payment amount does not match the campaign budget.';
  end if;
  if v_campaign.post_id is null or not exists (
    select 1 from public.user_media_posts where id = v_campaign.post_id
      and user_id = p_owner_id and audience = 'public'
  ) then
    update public.promotion_campaigns set payment_status = 'refund_pending', updated_at = now()
      where id = p_campaign_id;
    raise exception 'The selected post is no longer available. Payment requires refund review.';
  end if;

  v_days := ceil(v_campaign.duration_minutes / 1440.0)::integer;
  v_daily_budget := greatest(100, ceil((v_campaign.total_budget_minor::numeric / 100) / v_days));
  insert into public.boost_campaigns(
    owner_id, post_id, goal, daily_budget, total_budget, duration_days,
    targeting, payment_method, payment_reference, status, starts_at, ends_at
  ) values (
    p_owner_id, v_campaign.post_id, v_campaign.goal, v_daily_budget,
    v_campaign.total_budget_minor::numeric / 100, v_days,
    v_campaign.targeting, 'paystack', p_reference, 'active',
    now(), now() + make_interval(mins => v_campaign.duration_minutes)
  ) returning id into v_legacy_id;

  update public.promotion_campaigns set
    payment_status = 'confirmed', payment_reference = p_reference,
    status = 'active', legacy_campaign_id = v_legacy_id,
    starts_at = now(), ends_at = now() + make_interval(mins => duration_minutes),
    updated_at = now()
    where id = p_campaign_id;

  if v_campaign.campaign_type = 'regular' then
    perform public.post_promotion_ledger_entry(
      'regular_revenue', v_legacy_id, p_owner_id, 'revenue_recognized',
      v_campaign.total_budget_minor, 'promotion_revenue:' || p_campaign_id::text, null,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'paystack_reference', p_reference)
    );
  else
    v_commission := floor((v_campaign.total_budget_minor::numeric * 10 + 50) / 100)::bigint;
    v_pool := v_campaign.total_budget_minor - v_commission;
    insert into public.sponsored_pin_reward_pools(
      campaign_id, owner_id, gross_budget_minor, commission_minor,
      reward_pool_minor, remaining_pool_minor
    ) values (p_campaign_id, p_owner_id, v_campaign.total_budget_minor, v_commission, v_pool, v_pool);
    perform public.post_promotion_ledger_entry(
      'pin_commission', v_legacy_id, p_owner_id, 'commission_earned',
      v_commission, 'pin_commission:' || p_campaign_id::text, null,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'paystack_reference', p_reference)
    );
  end if;
  return true;
end;
$$;
revoke all on function public.activate_promotion_campaign(uuid,uuid,text,bigint) from public, anon, authenticated;
grant execute on function public.activate_promotion_campaign(uuid,uuid,text,bigint) to service_role;

create or replace function public.get_my_promotion_campaigns()
returns setof public.promotion_campaigns
language sql stable security invoker
set search_path = ''
as $$
  select * from public.promotion_campaigns
  where owner_id = (select auth.uid())
  order by created_at desc
  limit 50;
$$;
revoke all on function public.get_my_promotion_campaigns() from public, anon;
grant execute on function public.get_my_promotion_campaigns() to authenticated;

alter table public.boost_campaigns
  add column if not exists promotion_campaign_id uuid
  references public.promotion_campaigns(id) on delete set null;
create unique index if not exists boost_campaigns_promotion_campaign_uidx
  on public.boost_campaigns(promotion_campaign_id)
  where promotion_campaign_id is not null;

