# Progress ledger

Plan: `docs/plans/2026-11-30-promotion-sponsored-pin-implementation.md`

Task 1: complete. Read-only repository audit and architecture map committed at `docs/specs/2026-11-30-promotion-sponsored-pin-data-map.md`. GitHub Actions CI was added and verified on the audit branch; local execution remains unavailable in this GitHub-only workspace.

Task 2: in progress.
- Added deterministic Sponsored Pin split and rank allocation helpers in `src/lib/promotion-finance.ts`.
- Added unit tests in `src/lib/promotion-finance.test.ts`; latest confirmed CI run #6 passed both the test suite and production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46432958174
- Added `supabase/migrations/20261130123000_promotion_financial_foundation.sql` with separate Promotional Balance and Withdrawable Earnings buckets, three distinct financial ledgers, a global idempotency registry, append-only transaction history, integer minor-unit amounts, and server-role-only access.
- Executed the schema on the isolated Supabase test project only and verified all six new tables have RLS enabled, authenticated SELECT/INSERT denied, and service_role INSERT permitted.
- The latest CI run for the current migration revision is pending: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46433989636
- No production schema was changed. No production migration, merge, deployment, payment, refund, or payout was executed.

Remaining Task 2 work: finish CI verification, add schema-level automated tests/reconciliation checks, review the migration against production schema drift, and then mark the task complete. Existing legacy RLS warnings on the isolated test project's profiles, user_media_posts, wallet_txns, and boost_campaigns tables are pre-existing and were not changed by this task.
