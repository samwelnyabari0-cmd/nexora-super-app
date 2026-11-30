-- Service-role-only finance snapshot for Nexora Admin-App.
-- Keeps private finance tables behind a single audited server-side read boundary.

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
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required for promotion finance reporting.';
  end if;

  select jsonb_build_object(
    'summary', jsonb_build_object(
      'regularPromotionRevenueMinor', coalesce((select sum(amount_minor) from public.regular_promotion_revenue_ledger),0)::text,
      'sponsoredPinCommissionMinor', coalesce((select sum(amount_minor) from public.sponsored_pin_commission_ledger),0)::text,
      'promoterRewardOutstandingMinor', coalesce((select sum(amount_minor) from public.promoter_reward_liability_ledger where entry_type <> 'reward_returned_to_owner'),0)::text,
      'promoterRewardsSettledMinor', coalesce((select -sum(amount_minor) from public.promoter_reward_liability_ledger where entry_type='reward_settled' and amount_minor<0),0)::text,
      'promoterRewardsVoidedMinor', coalesce((select -sum(amount_minor) from public.promoter_reward_liability_ledger where entry_type='reward_voided' and amount_minor<0),0)::text,
      'unusedPoolsReturnedMinor', coalesce((select -sum(amount_minor) from public.promoter_reward_liability_ledger where entry_type='reward_returned_to_owner' and amount_minor<0),0)::text,
      'promotionalBalanceLiabilityMinor', coalesce((select sum(promotional_balance_minor) from public.promotion_wallet_accounts),0)::text,
      'withdrawableEarningsLiabilityMinor', coalesce((select sum(withdrawable_earnings_minor) from public.promotion_wallet_accounts),0)::text,
      'walletAccounts', (select count(*) from public.promotion_wallet_accounts),
      'regularLedgerEntries', (select count(*) from public.regular_promotion_revenue_ledger),
      'commissionLedgerEntries', (select count(*) from public.sponsored_pin_commission_ledger),
      'rewardLedgerEntries', (select count(*) from public.promoter_reward_liability_ledger),
      'activeRiskSignals', (
        select count(*) from public.sponsored_pin_click_risk_review signal
        where coalesce((
          select review.decision from public.sponsored_pin_risk_reviews review
          where review.campaign_id = signal.campaign_id
          order by review.created_at desc, review.id desc limit 1
        ), '') <> 'cleared'
      ),
      'campaigns', (select count(*) from public.promotion_campaigns),
      'pendingWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='pending'),
      'heldWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='held_for_review'),
      'processingWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='processing'),
      'queuedWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='queued'),
      'paidWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='paid'),
      'failedWithdrawals', (select count(*) from public.promotion_withdrawal_requests where status='failed'),
      'withdrawalReservedMinor', coalesce((
        select sum(requested_amount_minor) from public.promotion_withdrawal_requests
        where status in ('pending','held_for_review','processing','queued')
      ),0)::text,
      'withdrawalFeesPaidMinor', coalesce((
        select sum(fee_amount_minor) from public.promotion_withdrawal_requests where status='paid'
      ),0)::text
    ),
    'ledgers', jsonb_build_object(
      'regularRevenue', coalesce((
        select jsonb_agg(to_jsonb(rows) order by rows.created_at desc)
        from (
          select l.id,l.campaign_id,l.owner_id,l.entry_type,l.amount_minor::text as amount_minor,l.currency,l.created_at,
            case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end as account,
            case when c.id is null then null else jsonb_build_object('id',c.id,'campaign_type',c.campaign_type,'goal',c.goal,'pin_tier',c.pin_tier,'status',c.status) end as campaign
          from public.regular_promotion_revenue_ledger l
          left join public.profiles p on p.id=l.owner_id
          left join public.promotion_campaigns c on c.legacy_campaign_id=l.campaign_id
          order by l.created_at desc limit 250
        ) rows
      ), '[]'::jsonb),
      'pinCommission', coalesce((
        select jsonb_agg(to_jsonb(rows) order by rows.created_at desc)
        from (
          select l.id,l.campaign_id,l.owner_id,l.entry_type,l.amount_minor::text as amount_minor,l.currency,l.created_at,
            case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end as account,
            case when c.id is null then null else jsonb_build_object('id',c.id,'campaign_type',c.campaign_type,'goal',c.goal,'pin_tier',c.pin_tier,'status',c.status) end as campaign
          from public.sponsored_pin_commission_ledger l
          left join public.profiles p on p.id=l.owner_id
          left join public.promotion_campaigns c on c.legacy_campaign_id=l.campaign_id
          order by l.created_at desc limit 250
        ) rows
      ), '[]'::jsonb),
      'promoterRewards', coalesce((
        select jsonb_agg(to_jsonb(rows) order by rows.created_at desc)
        from (
          select l.id,l.campaign_id,l.promoter_id,l.entry_type,l.amount_minor::text as amount_minor,l.currency,l.created_at,
            case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end as account,
            case when c.id is null then null else jsonb_build_object('id',c.id,'campaign_type',c.campaign_type,'goal',c.goal,'pin_tier',c.pin_tier,'status',c.status) end as campaign
          from public.promoter_reward_liability_ledger l
          left join public.profiles p on p.id=l.promoter_id
          left join public.promotion_campaigns c on c.legacy_campaign_id=l.campaign_id
          order by l.created_at desc limit 250
        ) rows
      ), '[]'::jsonb)
    ),
    'wallets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',w.user_id,
        'promotional_balance_minor',w.promotional_balance_minor::text,
        'withdrawable_earnings_minor',w.withdrawable_earnings_minor::text,
        'updated_at',w.updated_at,
        'account',case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end
      ) order by w.updated_at desc)
      from (select * from public.promotion_wallet_accounts order by updated_at desc limit 250) w
      left join public.profiles p on p.id=w.user_id
    ), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',c.id,'owner_id',c.owner_id,'campaign_type',c.campaign_type,'goal',c.goal,
        'pin_tier',c.pin_tier,'total_budget_minor',c.total_budget_minor::text,
        'status',c.status,'starts_at',c.starts_at,'ends_at',c.ends_at,'settlement_ends_at',c.settlement_ends_at,
        'legacy_campaign_id',c.legacy_campaign_id,'created_at',c.created_at,
        'commission_minor',rp.commission_minor::text,
        'reward_pool_minor',rp.reward_pool_minor::text,
        'remaining_pool_minor',rp.remaining_pool_minor::text,
        'pool_status',rp.status,
        'owner',case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end,
        'risk_signal_count',(select count(*) from public.sponsored_pin_click_risk_review r where r.campaign_id=c.id)
      ) order by c.created_at desc)
      from (select * from public.promotion_campaigns order by created_at desc limit 250) c
      left join public.profiles p on p.id=c.owner_id
      left join public.sponsored_pin_reward_pools rp on rp.campaign_id=c.id
    ), '[]'::jsonb),
    'riskSignals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'campaign_id',r.campaign_id,'signal_type',r.signal_type,
        'distinct_accounts',r.distinct_accounts,'click_rows',r.click_rows,
        'first_seen_at',r.first_seen_at,'last_seen_at',r.last_seen_at,
        'campaign',case when c.id is null then null else jsonb_build_object('id',c.id,'campaign_type',c.campaign_type,'goal',c.goal,'status',c.status) end
      ) order by r.last_seen_at desc)
      from (select * from public.sponsored_pin_click_risk_review order by last_seen_at desc limit 250) r
      left join public.promotion_campaigns c on c.id=r.campaign_id
    ), '[]'::jsonb),
    'riskReviews', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'campaign_id',r.campaign_id,'reviewer_id',r.reviewer_id,
        'decision',r.decision,'notes',r.notes,'created_at',r.created_at
      ) order by r.created_at desc)
      from (select * from public.sponsored_pin_risk_reviews order by created_at desc limit 250) r
    ), '[]'::jsonb),
    'withdrawals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',w.id,'user_id',w.user_id,'method',w.method,
        'destination_snapshot',w.destination_snapshot,
        'requested_amount_minor',w.requested_amount_minor::text,
        'fee_amount_minor',w.fee_amount_minor::text,
        'payout_amount_minor',w.payout_amount_minor::text,
        'status',w.status,'hold_reason',w.hold_reason,
        'provider_reference',w.provider_reference,'failure_reason',w.failure_reason,
        'requested_at',w.requested_at,'updated_at',w.updated_at,
        'account',case when p.id is null then null else jsonb_build_object('id',p.id,'display_name',(to_jsonb(p)->>'display_name'),'handle',(to_jsonb(p)->>'handle')) end
      ) order by w.requested_at desc)
      from (select * from public.promotion_withdrawal_requests order by requested_at desc limit 250) w
      left join public.profiles p on p.id=w.user_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
revoke all on function public.get_promotion_finance_admin_snapshot() from public, anon, authenticated;
grant execute on function public.get_promotion_finance_admin_snapshot() to service_role;
