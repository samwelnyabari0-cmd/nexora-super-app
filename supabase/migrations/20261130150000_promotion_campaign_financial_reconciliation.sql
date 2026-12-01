-- Read-only campaign-level financial reconciliation.
-- Ledger totals are intentionally reported separately; they are never netted
-- into a single "revenue" figure because promoter rewards are a liability.

create or replace view public.promotion_campaign_financial_reconciliation
with (security_invoker = true)
as
with regular_revenue as (
  select campaign_id, sum(amount_minor)::bigint as regular_revenue_minor
  from public.regular_promotion_revenue_ledger
  group by campaign_id
),
pin_commission as (
  select campaign_id, sum(amount_minor)::bigint as pin_commission_minor
  from public.sponsored_pin_commission_ledger
  group by campaign_id
),
reward_liability as (
  select campaign_id, sum(amount_minor)::bigint as promoter_reward_liability_minor
  from public.promoter_reward_liability_ledger
  group by campaign_id
)
select
  c.id as campaign_id,
  c.owner_id,
  c.goal,
  c.currency,
  coalesce(r.regular_revenue_minor, 0)::bigint as regular_revenue_minor,
  coalesce(pc.pin_commission_minor, 0)::bigint as pin_commission_minor,
  coalesce(rl.promoter_reward_liability_minor, 0)::bigint as promoter_reward_liability_minor,
  c.status,
  c.created_at
from public.boost_campaigns c
left join regular_revenue r on r.campaign_id = c.id
left join pin_commission pc on pc.campaign_id = c.id
left join reward_liability rl on rl.campaign_id = c.id;

revoke all on public.promotion_campaign_financial_reconciliation from public, anon, authenticated;
grant select on public.promotion_campaign_financial_reconciliation to service_role;
