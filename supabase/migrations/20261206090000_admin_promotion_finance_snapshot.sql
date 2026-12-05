-- Server-only read snapshot for the Nexora Admin promotion finance dashboard.
-- Read-only: no withdrawal, identity, risk-decision, settlement, or payout mutations.
create or replace function public.get_promotion_finance_admin_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  with
  regular_totals as (
    select coalesce(sum(amount_minor), 0)::bigint as total
    from public.regular_promotion_revenue_ledger
  ),
  commission_totals as (
    select coalesce(sum(amount_minor), 0)::bigint as total
    from public.sponsored_pin_commission_ledger
  ),
  reward_totals as (
    select
      coalesce(sum(amount_minor), 0)::bigint as outstanding,
      coalesce(sum(case when entry_type = 'reward_settled' then abs(amount_minor) else 0 end), 0)::bigint as settled
    from public.promoter_reward_liability_ledger
  ),
  wallet_totals as (
    select
      coalesce(sum(promotional_balance_minor), 0)::bigint as promotional,
      coalesce(sum(withdrawable_earnings_minor), 0)::bigint as withdrawable
    from public.promotion_wallet_accounts
  ),
  risk_by_campaign as (
    select
      c.campaign_id,
      count(*)::integer as click_rows,
      count(distinct c.visitor_user_id)::integer as distinct_accounts,
      min(c.clicked_at) as first_seen_at,
      max(c.clicked_at) as last_seen_at
    from public.sponsored_pin_attribution_clicks c
    where c.risk_review_required is true
    group by c.campaign_id
  ),
  campaigns_json as (
    select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb) as rows
    from (
      select
        p.created_at,
        jsonb_build_object(
          'id', p.id,
          'owner_id', p.owner_id,
          'campaign_type', p.campaign_type,
          'goal', p.goal,
          'pin_tier', p.pin_tier,
          'total_budget_minor', p.total_budget_minor,
          'status', p.status,
          'starts_at', p.starts_at,
          'ends_at', p.ends_at,
          'settlement_ends_at', p.settlement_ends_at,
          'risk_signal_count', coalesce(r.click_rows, 0),
          'commission_minor', pool.commission_minor,
          'reward_pool_minor', pool.reward_pool_minor,
          'remaining_pool_minor', pool.remaining_pool_minor,
          'pool_status', pool.status,
          'owner', case when owner_profile.id is null then null else
            jsonb_build_object('id', owner_profile.id, 'display_name', owner_profile.display_name, 'handle', owner_profile.handle)
          end
        ) as item
      from public.promotion_campaigns p
      left join public.profiles owner_profile on owner_profile.id = p.owner_id
      left join public.sponsored_pin_reward_pools pool on pool.campaign_id = p.id
      left join risk_by_campaign r on r.campaign_id = p.id
      order by p.created_at desc
      limit 250
    ) q
  ),
  regular_rows as (
    select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb) as rows
    from (
      select
        l.created_at,
        jsonb_build_object(
          'id', l.id, 'campaign_id', coalesce(p.id, l.campaign_id),
          'entry_type', l.entry_type, 'amount_minor', l.amount_minor,
          'currency', l.currency, 'created_at', l.created_at,
          'account', case when a.id is null then null else jsonb_build_object('display_name', a.display_name, 'handle', a.handle) end,
          'campaign', jsonb_build_object(
            'id', coalesce(p.id, b.id),
            'campaign_type', coalesce(p.campaign_type, case when b.goal = 'pin' then 'sponsored_pin' else 'regular_promotion' end)
          )
        ) as item
      from public.regular_promotion_revenue_ledger l
      left join public.promotion_campaigns p on p.legacy_campaign_id = l.campaign_id
      left join public.boost_campaigns b on b.id = l.campaign_id
      left join public.profiles a on a.id = l.owner_id
      order by l.created_at desc
      limit 250
    ) q
  ),
  commission_rows as (
    select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb) as rows
    from (
      select
        l.created_at,
        jsonb_build_object(
          'id', l.id, 'campaign_id', coalesce(p.id, l.campaign_id),
          'entry_type', l.entry_type, 'amount_minor', l.amount_minor,
          'currency', l.currency, 'created_at', l.created_at,
          'account', case when a.id is null then null else jsonb_build_object('display_name', a.display_name, 'handle', a.handle) end,
          'campaign', jsonb_build_object(
            'id', coalesce(p.id, b.id),
            'campaign_type', coalesce(p.campaign_type, 'sponsored_pin')
          )
        ) as item
      from public.sponsored_pin_commission_ledger l
      left join public.promotion_campaigns p on p.legacy_campaign_id = l.campaign_id
      left join public.boost_campaigns b on b.id = l.campaign_id
      left join public.profiles a on a.id = l.owner_id
      order by l.created_at desc
      limit 250
    ) q
  ),
  reward_rows as (
    select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb) as rows
    from (
      select
        l.created_at,
        jsonb_build_object(
          'id', l.id, 'campaign_id', coalesce(p.id, l.campaign_id),
          'entry_type', l.entry_type, 'amount_minor', l.amount_minor,
          'currency', l.currency, 'created_at', l.created_at,
          'account', case when a.id is null then null else jsonb_build_object('display_name', a.display_name, 'handle', a.handle) end,
          'campaign', jsonb_build_object(
            'id', coalesce(p.id, b.id),
            'campaign_type', coalesce(p.campaign_type, 'sponsored_pin')
          )
        ) as item
      from public.promoter_reward_liability_ledger l
      left join public.promotion_campaigns p on p.legacy_campaign_id = l.campaign_id
      left join public.boost_campaigns b on b.id = l.campaign_id
      left join public.profiles a on a.id = l.promoter_id
      order by l.created_at desc
      limit 250
    ) q
  ),
  wallets_json as (
    select coalesce(jsonb_agg(item order by updated_at desc), '[]'::jsonb) as rows
    from (
      select
        w.updated_at,
        jsonb_build_object(
          'user_id', w.user_id,
          'promotional_balance_minor', w.promotional_balance_minor,
          'withdrawable_earnings_minor', w.withdrawable_earnings_minor,
          'updated_at', w.updated_at,
          'account', case when a.id is null then null else jsonb_build_object('display_name', a.display_name, 'handle', a.handle) end
        ) as item
      from public.promotion_wallet_accounts w
      left join public.profiles a on a.id = w.user_id
      order by w.updated_at desc
      limit 250
    ) q
  ),
  risk_json as (
    select coalesce(jsonb_agg(item order by last_seen_at desc), '[]'::jsonb) as rows
    from (
      select
        r.last_seen_at,
        jsonb_build_object(
          'campaign_id', r.campaign_id,
          'signal_type', 'risk_review_required',
          'distinct_accounts', r.distinct_accounts,
          'click_rows', r.click_rows,
          'first_seen_at', r.first_seen_at,
          'last_seen_at', r.last_seen_at,
          'campaign', case when p.id is null then null else jsonb_build_object('id', p.id, 'status', p.status) end
        ) as item
      from risk_by_campaign r
      left join public.promotion_campaigns p on p.id = r.campaign_id
      order by r.last_seen_at desc
      limit 100
    ) q
  )
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'regularPromotionRevenueMinor', (select total from regular_totals),
      'sponsoredPinCommissionMinor', (select total from commission_totals),
      'promoterRewardOutstandingMinor', (select outstanding from reward_totals),
      'promoterRewardsSettledMinor', (select settled from reward_totals),
      'promotionalBalanceLiabilityMinor', (select promotional from wallet_totals),
      'withdrawableEarningsLiabilityMinor', (select withdrawable from wallet_totals),
      'activeRiskSignals', (select count(*) from risk_by_campaign),
      'pendingWithdrawals', 0,
      'heldWithdrawals', 0,
      'queuedWithdrawals', 0,
      'withdrawalReservedMinor', 0,
      'campaigns', (select count(*) from public.promotion_campaigns)
    ),
    'ledgers', jsonb_build_object(
      'regularRevenue', (select rows from regular_rows),
      'pinCommission', (select rows from commission_rows),
      'promoterRewards', (select rows from reward_rows)
    ),
    'wallets', (select rows from wallets_json),
    'campaigns', (select rows from campaigns_json),
    'riskSignals', (select rows from risk_json),
    -- The live v2 risk table is click-level, not a campaign decision history.
    -- Return no fabricated campaign reviews; risk decisions remain disabled.
    'riskReviews', '[]'::jsonb
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_promotion_finance_admin_snapshot() from public, anon, authenticated;
grant execute on function public.get_promotion_finance_admin_snapshot() to service_role;
