-- A client retry must never create a second campaign or reserve the wallet twice.
alter table public.promotion_campaigns
  add column if not exists request_id uuid;

update public.promotion_campaigns
set request_id = gen_random_uuid()
where request_id is null;

alter table public.promotion_campaigns
  alter column request_id set not null;

create unique index if not exists promotion_campaigns_owner_request_uidx
  on public.promotion_campaigns(owner_id, request_id);

drop function if exists public.create_promotion_campaign(uuid,text,text,text,bigint,integer,text,jsonb);

create or replace function public.create_promotion_campaign(
  p_post_id uuid,
  p_campaign_type text,
  p_goal text,
  p_pin_tier text,
  p_total_budget_minor bigint,
  p_duration_minutes integer,
  p_payment_method text,
  p_request_id uuid,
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
  v_existing public.promotion_campaigns%rowtype;
  v_id uuid;
  v_days integer;
  v_daily_budget numeric(12,2);
  v_legacy_id uuid;
  v_commission bigint;
  v_pool bigint;
  v_targeting jsonb := coalesce(p_targeting, '{}'::jsonb);
begin
  if v_owner is null then raise exception 'Sign in to create a campaign.'; end if;
  if p_request_id is null then raise exception 'A campaign request ID is required.'; end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_owner::text || ':' || p_request_id::text, 0)
  );

  select * into v_existing
  from public.promotion_campaigns
  where owner_id = v_owner and request_id = p_request_id
  for update;

  if found then
    if coalesce(v_existing.post_id::text, v_existing.post_snapshot ->> 'id') is distinct from p_post_id::text
      or v_existing.campaign_type is distinct from p_campaign_type
      or v_existing.goal is distinct from p_goal
      or v_existing.pin_tier is distinct from p_pin_tier
      or v_existing.total_budget_minor is distinct from p_total_budget_minor
      or v_existing.duration_minutes is distinct from p_duration_minutes
      or v_existing.payment_method is distinct from p_payment_method
      or v_existing.targeting is distinct from v_targeting then
      raise exception 'Campaign request ID was reused with different details.';
    end if;
    return v_existing.id;
  end if;

  if public.is_my_account_suspended() is distinct from false then
    raise exception 'Account status does not allow promotions.';
  end if;
  if p_payment_method not in ('wallet', 'paystack') then raise exception 'Unsupported payment method.'; end if;
  if jsonb_typeof(v_targeting) <> 'object' then raise exception 'Invalid audience targeting.'; end if;
  if p_total_budget_minor is null or p_total_budget_minor <= 0 then
    raise exception 'Campaign budget must be a positive integer in minor units.';
  end if;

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
    if p_goal <> 'pin' or p_pin_tier is null or p_pin_tier not in ('top6', 'top10', 'top20')
      or p_duration_minutes not between 1440 and 20160 then
      raise exception 'Invalid Sponsored Pin tier, goal, or duration.';
    end if;
    if p_total_budget_minor < (case p_pin_tier when 'top6' then 100000 when 'top10' then 500000 when 'top20' then 1000000 else 9223372036854775807 end) then
      raise exception 'Sponsored Pin budget is below the selected tier minimum.';
    end if;
  else
    raise exception 'Unsupported campaign type.';
  end if;

  if p_duration_minutes is null then raise exception 'Campaign duration is required.'; end if;

  insert into public.promotion_campaigns(
    owner_id, post_id, post_snapshot, campaign_type, goal, pin_tier,
    total_budget_minor, duration_minutes, targeting, payment_method, request_id
  ) values (
    v_owner, p_post_id, to_jsonb(v_post),
    p_campaign_type, p_goal, p_pin_tier, p_total_budget_minor,
    p_duration_minutes, v_targeting, p_payment_method, p_request_id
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
      targeting, payment_method, status, starts_at, ends_at, promotion_campaign_id
    ) values (
      v_owner, p_post_id, p_goal, v_daily_budget,
      p_total_budget_minor::numeric / 100, v_days, v_targeting,
      'wallet', 'active', now(), now() + make_interval(mins => p_duration_minutes), v_id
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

revoke all on function public.create_promotion_campaign(uuid,text,text,text,bigint,integer,text,uuid,jsonb) from public, anon;
grant execute on function public.create_promotion_campaign(uuid,text,text,text,bigint,integer,text,uuid,jsonb) to authenticated;
