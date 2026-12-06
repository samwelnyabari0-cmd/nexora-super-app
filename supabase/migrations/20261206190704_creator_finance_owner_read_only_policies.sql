-- Keep creator finance reads scoped to the signed-in owner.
-- No browser-side financial writes are permitted by these grants.

begin;

revoke all on table
  public.creator_wallets,
  public.creator_earnings_ledger,
  public.creator_payouts,
  public.creator_payout_jobs,
  public.creator_payout_destinations,
  public.creator_payout_provider_events
from anon, authenticated;

grant select (creator_id, available_balance, pending_balance, currency, updated_at)
  on public.creator_wallets to authenticated;

grant select (id, payment_id, creator_id, gross_amount_kes, platform_fee_kes, creator_amount_kes, created_at)
  on public.creator_earnings_ledger to authenticated;

grant select (id, creator_id, amount, fee, currency, payout_channel, destination_last4, status, created_at, completed_at)
  on public.creator_payouts to authenticated;

grant select (payout_id, status)
  on public.creator_payout_jobs to authenticated;

-- Never expose encrypted_account or encryption_key_version to browser clients.
grant select (creator_id, provider, destination_last4, is_verified, is_default, provider_validation_status)
  on public.creator_payout_destinations to authenticated;

-- Provider callback payloads remain service-role only.

drop policy if exists creator_wallets_owner_read on public.creator_wallets;
create policy creator_wallets_owner_read
  on public.creator_wallets
  for select to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = creator_id);

drop policy if exists creator_earnings_ledger_owner_read on public.creator_earnings_ledger;
create policy creator_earnings_ledger_owner_read
  on public.creator_earnings_ledger
  for select to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = creator_id);

drop policy if exists creator_payouts_owner_read on public.creator_payouts;
create policy creator_payouts_owner_read
  on public.creator_payouts
  for select to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = creator_id);

drop policy if exists creator_payout_jobs_owner_read on public.creator_payout_jobs;
create policy creator_payout_jobs_owner_read
  on public.creator_payout_jobs
  for select to authenticated
  using (
    (select auth.uid()) is not null
    and exists (
      select 1
      from public.creator_payouts p
      where p.id = creator_payout_jobs.payout_id
        and p.creator_id = (select auth.uid())
    )
  );

drop policy if exists creator_payout_destinations_owner_read on public.creator_payout_destinations;
create policy creator_payout_destinations_owner_read
  on public.creator_payout_destinations
  for select to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = creator_id);

commit;
