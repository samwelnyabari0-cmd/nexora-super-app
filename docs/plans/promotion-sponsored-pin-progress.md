# Progress ledger

Plan: `docs/plans/2026-11-30-promotion-sponsored-pin-implementation.md`

Task 1: complete. Read-only repository audit and architecture map committed at `docs/specs/2026-11-30-promotion-sponsored-pin-data-map.md`. GitHub Actions CI was added and verified on the audit branch.

Task 2: in progress.
- Deterministic Sponsored Pin split and rank allocation helpers: `src/lib/promotion-finance.ts`; unit tests: `src/lib/promotion-finance.test.ts`.
- Confirmed CI run #46436514734 passed test suite and production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46436514734
- Financial foundation migration: `supabase/migrations/20261130123000_promotion_financial_foundation.sql` creates Promotional Balance and Withdrawable Earnings, three distinct ledgers, global idempotency registry, append-only triggers and service-role-only table access.
- Atomic wallet RPC: `supabase/migrations/20261130140000_atomic_promotion_wallet_posting.sql` prevents overdrafts, rejects mismatched idempotency replays and returns the original transaction for identical retries.
- Wallet reconciliation view: `supabase/migrations/20261130143000_promotion_wallet_reconciliation.sql`.
- Campaign-level financial reconciliation view: `supabase/migrations/20261130150000_promotion_campaign_financial_reconciliation.sql`; keeps regular revenue, Sponsored Pin commission and promoter reward liability as distinct totals.
- Applied all four SQL migrations to isolated Supabase project `nexora-promotion-commission-test` only.
- Wallet integration test in isolated project: test credit 10,000 minor units; reserve debit 3,000; identical duplicate credit retry; rejected 8,000 overdraft; promoter reward credit 2,500. Final Promotional Balance = 7,000 and Withdrawable Earnings = 2,500. Wallet reconciliation reported both deltas = 0 and `is_reconciled = true`.
- Verified mismatched idempotency replay is rejected and authenticated role cannot execute the wallet posting RPC.
- Verified campaign reconciliation view is not readable by authenticated and is granted to service_role. Test project currently has zero campaign rows, so only view creation and access controls—not populated campaign aggregation—have been verified.
- Latest CI run for campaign reconciliation migration is pending: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46437141026
- Still outstanding: atomic posting APIs for the three separate ledgers and corresponding reward settlement/commission/revenue integration tests; verify migration compatibility against production schema; expand concurrency/rollback tests.
- No production schema was changed. No production migration, merge, deployment, payment, refund, or payout was executed.

Existing legacy RLS warnings on the isolated test project's profiles, user_media_posts, wallet_txns, and boost_campaigns tables are pre-existing and were not changed by this task.
