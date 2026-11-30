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
- Atomic ledger posting migration: `supabase/migrations/20261130160000_atomic_promotion_ledger_posting.sql`. The service-role-only RPC validates campaign ownership, ledger-specific entry types/signs, uses the global idempotency registry, and writes one of the three ledgers atomically.
- Reward settlement now releases the matching liability and credits the promoter's Withdrawable Earnings in the same database transaction; it serializes campaign postings and rejects release amounts above the promoter's outstanding accrued liability.
- Isolated test DB integration checks: one regular revenue entry (10,000 minor units), one Sponsored Pin commission entry (1,000), one reward accrual (9,000), and one reward settlement (-5,000) produced exactly 5,000 minor units in the promoter's Withdrawable Earnings. Replaying the settlement did not duplicate the ledger row or wallet credit. An over-release attempt was rejected and left no idempotency operation row. Authenticated cannot execute the ledger posting RPC; service_role can.
- CI run #46437141026 completed successfully (tests + production build). Latest CI for the updated ledger function is running: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46438671127.
- Still outstanding: concurrency/rollback stress tests; populated reconciliation-view checks; read-only compatibility review against production schema drift; Admin-App paths/PR #9 inspection before its work.
- No production schema was changed. No production migration, merge, deployment, payment, refund, or payout was executed.

Existing legacy RLS warnings on the isolated test project's profiles, user_media_posts, wallet_txns, and boost_campaigns tables are pre-existing and were not changed by this task.

- Fresh verification on 2026-11-30: CI run #46438809493 completed successfully; dependency install, test suite, and production build all passed. Earlier run #46438671127 was cancelled and is not counted as passing.
- Test DB schema reconciliation: the three-ledger foundation migration was safely reapplied to isolated project `xzrxpegiptlqiwrnlvej` (idempotent `IF NOT EXISTS` DDL) after inspection found the Sponsored Pin commission and promoter liability tables missing. The campaign reconciliation view now returns populated totals from the seeded campaign: regular revenue 10,000 minor, pin commission 1,000 minor, reward liability 4,000 minor.
- Verified RLS is enabled on all six financial tables; authenticated has no SELECT/INSERT privileges; service_role has SELECT/INSERT. Both posting RPCs are executable by service_role and not authenticated.
- Concurrency test on isolated DB: two parallel distinct reward settlements of 1,500 minor each both serialized and posted; resulting promoter reward liability remained non-negative (9,000 accrued, 8,000 settled, 1,000 outstanding). Duplicate replay returned the original ledger id without a second wallet credit. Attempted 1,500 over-release was rejected.
- Atomic rollback test: deliberately forced the wallet posting step to hit an existing conflicting idempotency operation. The reward-ledger insert and its operation-registry row both rolled back (0 rows remain); only the deliberately seeded conflicting test fixture remains.
- Wallet reconciliation after concurrent settlement: promoter Withdrawable Earnings 8,000 minor; ledger total 8,000; delta 0; `is_reconciled=true`.
- Read-only production compatibility inspection: `boost_campaigns` currently constrains goals to views/profile/messages/pin, statuses to pending_payment/active/paused/completed/cancelled/payment_failed, daily_budget >= KES 100, and duration 1–30 days. Owner and post foreign keys both use ON DELETE CASCADE. This is incompatible with the approved Sponsored Pin lifecycle and escrow-retention rule; a deliberate new-table/soft-delete or FK redesign is required before campaign lifecycle migrations.
- Additional correctness gaps found in `post_promotion_ledger_entry` before Task 2 can be closed: it does not yet verify that regular-revenue postings target non-pin campaigns and pin-commission postings target pin campaigns; `reward_returned_to_owner` currently releases reward liability without crediting the owner's Promotional Balance. Add a new versioned migration and regression tests before closing Task 2.
- Admin-App PR #9 changed-file list and implementation paths re-inspected. Existing endpoint reads the legacy `promotion_commission_ledger`, pages through the full ledger, and aggregates money using JavaScript Number; UI still describes one 10% commission. Redesign remains required to display the three separate ledgers, reward liability, wallet buckets, payout queues, KYC holds, and liquidity.
- No production schema was changed. No production migration, merge, deployment, payment, refund, or payout was executed.
