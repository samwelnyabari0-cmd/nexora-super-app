-- Read-only reconciliation between wallet account balances and immutable postings.
-- A healthy row has zero delta for both buckets.
create or replace view public.promotion_wallet_reconciliation
with (security_invoker = true)
as
with posted as (
  select
    user_id,
    coalesce(sum(case
      when bucket = 'promotional_balance' and direction = 'credit' then amount_minor
      when bucket = 'promotional_balance' and direction = 'debit' then -amount_minor
      else 0
    end), 0)::bigint as promotional_ledger_minor,
    coalesce(sum(case
      when bucket = 'withdrawable_earnings' and direction = 'credit' then amount_minor
      when bucket = 'withdrawable_earnings' and direction = 'debit' then -amount_minor
      else 0
    end), 0)::bigint as withdrawable_ledger_minor
  from public.promotion_wallet_transactions
  group by user_id
)
select
  a.user_id,
  a.promotional_balance_minor,
  coalesce(p.promotional_ledger_minor, 0)::bigint as promotional_ledger_minor,
  (a.promotional_balance_minor - coalesce(p.promotional_ledger_minor, 0))::bigint as promotional_delta_minor,
  a.withdrawable_earnings_minor,
  coalesce(p.withdrawable_ledger_minor, 0)::bigint as withdrawable_ledger_minor,
  (a.withdrawable_earnings_minor - coalesce(p.withdrawable_ledger_minor, 0))::bigint as withdrawable_delta_minor,
  (
    a.promotional_balance_minor = coalesce(p.promotional_ledger_minor, 0)
    and a.withdrawable_earnings_minor = coalesce(p.withdrawable_ledger_minor, 0)
  ) as is_reconciled,
  a.updated_at
from public.promotion_wallet_accounts a
left join posted p on p.user_id = a.user_id;

revoke all on public.promotion_wallet_reconciliation from public, anon, authenticated;
grant select on public.promotion_wallet_reconciliation to service_role;
