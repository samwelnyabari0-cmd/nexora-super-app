# Progress ledger

Plan: `docs/plans/2026-11-30-promotion-sponsored-pin-implementation.md`

## Task 1 — complete
- Read-only audit and architecture map: `docs/specs/2026-11-30-promotion-sponsored-pin-data-map.md`.
- Mapped Super-App legacy promotion flow, PR #193 conflicts, Admin-App PR #9 paths and security concerns.
- No production schema changes.

## Task 2 — complete
- Pure finance helpers: `src/lib/promotion-finance.ts`; unit tests: `src/lib/promotion-finance.test.ts`.
- Migrations:
  - `20261130123000_promotion_financial_foundation.sql`: two wallet buckets, three separate ledgers, global idempotency registry, append-only triggers, RLS and service-role-only access.
  - `20261130140000_atomic_promotion_wallet_posting.sql`: atomic wallet posting, no overdrafts, idempotent retries.
  - `20261130143000_promotion_wallet_reconciliation.sql`: wallet balance-to-ledger reconciliation.
  - `20261130150000_promotion_campaign_financial_reconciliation.sql`: campaign-level separate ledger totals.
  - `20261130160000_atomic_promotion_ledger_posting.sql`: atomic posting into regular revenue, pin commission and promoter reward liability; reward settlement credits Withdrawable Earnings.
- Hardening in `20261130160000_atomic_promotion_ledger_posting.sql`: reject regular-revenue entries on Sponsored Pin campaigns; reject pin commission/reward entries on non-pin campaigns; `reward_returned_to_owner` credits the owner's Promotional Balance atomically.
- Isolated Supabase project: `xzrxpegiptlqiwrnlvej` only. During verification, missing Sponsored Pin commission/reward tables were found and the idempotent foundation DDL was reapplied. All six financial tables now have RLS enabled; authenticated SELECT/INSERT denied; service_role SELECT/INSERT permitted. Posting RPCs are executable by service_role and not authenticated.
- Wallet tests: 10,000 minor credit, 3,000 reserve, duplicate replay, rejected 8,000 overdraft, 2,500 reward credit. Wallet reconciliation returned zero deltas.
- Ledger integration: regular revenue 10,000 minor; pin commission 1,000; promoter accrual 9,000; initial settlement 5,000.
- Concurrency: two simultaneous 1,500 minor reward settlements serialized successfully; 1,000 minor liability remained outstanding. Duplicate replay returned original ledger id without a second credit. A 1,500 over-release was rejected.
- Atomic rollback: forced wallet idempotency conflict during reward settlement; reward ledger and reward operation rows both rolled back (zero rows remained).
- TDD: wrong-campaign-goal and owner-return probes failed before the hardening patch, then passed after implementation. A returned 100 minor reward pool credited the owner's Promotional Balance exactly once; duplicate replay did not create a second wallet transaction.
- Final wallet reconciliation: owner Promotional Balance 7,100 minor vs ledger 7,100; Withdrawable Earnings 2,500 minor vs ledger 2,500; both deltas zero. Campaign reconciliation populated with regular revenue 10,000, pin commission 1,000, reward liability 1,000 minor.
- Production schema compatibility review was read-only. Production `boost_campaigns` currently allows goals views/profile/messages/pin and statuses pending_payment/active/paused/completed/cancelled/payment_failed; daily budget minimum KES 100; duration 1–30 days. Owner and post foreign keys use ON DELETE CASCADE. Task 3 must introduce an escrow-safe campaign model or explicit soft-delete/FK redesign; do not assume the legacy table is safe to evolve.
- CI run #46440648063 for the ledger hardening commit passed dependency installation, test suite and production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46440648063
- CI run #46440944636 for the subsequent documentation-only progress update was still running at last check.
- No production migration, merge, deployment, payment, refund or payout was executed.

## Task 3 — next
- Campaign creation, total-budget rules and payment-confirmed activation.
- Legacy `src/routes/promote-content.tsx` currently treats budget as daily spend multiplied by duration, uses the legacy `boost_campaigns` table, and routes Sponsored Pin through the old boost goal. Replace with distinct Regular Promotion and Sponsored Pin campaign types and enforce payment-confirmed start.
- Preserve the old campaign records for audit; design the new campaign schema so owner/post deletion cannot cascade away escrow or settlement evidence.

## Existing risks / later decisions
- Scoring normalization and attribution identity model still require explicit technical definitions.
- Paystack merchant-specific transfer products, fee schedule and available transfer float must be verified before production payout enablement.
- Policy forfeiture/escrow requires legal/provider review.
- Admin-App PR #9 remains incompatible as-is: it reads the old single `promotion_commission_ledger`, aggregates money using JavaScript `Number`, and describes a flat 10% commission. Redesign it for three ledgers, two wallet buckets, promoter liabilities, payout queue/float, KYC holds and audited overrides.
- Existing legacy RLS warnings on unrelated `profiles`, `user_media_posts`, `wallet_txns` and `boost_campaigns` test tables were not changed.

## Release boundary
Production database `pmtoinszybenhdbggctk` remains untouched. No production migrations, PR merges, deployment, live payment/refund/payout or withdrawal execution without separate explicit approval.

## Task 3 progress
- Added `src/lib/promotion-campaign-rules.ts` and `src/lib/promotion-campaign-rules.test.ts`.
- Red-green evidence: first CI run for the new tests reported 8 failing behavior cases (budget acceptance, tier split and maximum-duration rules); after implementing the pure validation module, all 20 focused campaign-rule tests passed.
- Verified rules: Regular Promotion minimum KES 200, entire budget as Nexora revenue and zero additional commission; Sponsored Pin minimums Top 6 KES 1,000 / Top 10 KES 5,000 / Top 20 KES 10,000; 10/90 split; duration 24 hours–30 days for Regular and 24 hours–14 days for Sponsored Pin; safe integer minor-unit amounts.
- CI run #46441619463 passed the full test suite and production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46441619463
- Next Task 3 work: persist campaign type, tier, total budget, payment-confirmed activation and timestamps; replace the legacy daily-budget UI and RPC flow. Keep legacy boost records for history and change campaign/post/owner deletion behavior so financial evidence and active escrow cannot cascade away.
