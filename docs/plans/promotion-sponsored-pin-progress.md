# Progress ledger

Plan: `docs/plans/2026-11-30-promotion-sponsored-pin-implementation.md`

Task 1: complete. Read-only repository audit and architecture map committed at `docs/specs/2026-11-30-promotion-sponsored-pin-data-map.md`. GitHub Actions CI was added and verified on the audit branch; local execution remains unavailable in this GitHub-only workspace.

Task 2: implementation in progress; database primitives and isolated integration checks are in place.
- Deterministic Sponsored Pin split and rank allocation helpers: `src/lib/promotion-finance.ts`.
- Unit tests: `src/lib/promotion-finance.test.ts`; previous confirmed CI run #6 passed tests and production build.
- Financial foundation migration: `supabase/migrations/20261130123000_promotion_financial_foundation.sql` creates the two wallet buckets, three separate ledgers, global idempotency registry, append-only triggers and service-role-only table access.
- Atomic wallet RPC: `supabase/migrations/20261130140000_atomic_promotion_wallet_posting.sql`. It locks balances through conditional atomic updates, blocks overdrafts, rejects mismatched idempotency replays, and returns the original transaction for an identical retry.
- Reconciliation view: `supabase/migrations/20261130143000_promotion_wallet_reconciliation.sql` compares each cached wallet balance against immutable wallet postings.
- Applied the three schema migrations to isolated Supabase project `nexora-promotion-commission-test` only.
- Isolated wallet integration check: KES-minor-unit test credit 10,000, reserve debit 3,000, duplicate credit retry, rejected 8,000 overdraft, and promoter reward credit 2,500. Resulting Promotional Balance = 7,000 and Withdrawable Earnings = 2,500. Reconciliation view reported both deltas = 0 and `is_reconciled = true`.
- Reconciliation view SELECT is denied to authenticated and granted to service_role.
- Test project has no pre-existing auth users; one synthetic test user was inserted in the isolated test project only.
- No production schema was changed. No production migration, merge, deployment, payment, refund, or payout was executed.

Remaining Task 2 work: run CI on the latest SQL migration revisions, add further database-level edge-case coverage, and review migration ordering / production schema drift before marking complete. Existing legacy RLS warnings on the isolated test project's profiles, user_media_posts, wallet_txns, and boost_campaigns tables are pre-existing and were not changed by this task.
