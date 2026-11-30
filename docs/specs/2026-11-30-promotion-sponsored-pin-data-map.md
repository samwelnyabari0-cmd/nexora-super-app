# Promotion and Sponsored Pin Architecture Audit

**Date:** 2026-11-30  
**Plan:** `docs/plans/2026-11-30-promotion-sponsored-pin-implementation.md`  
**Audit branch:** `audit/promotion-sponsored-pin-task-1`  
**Scope:** Read-only review of current Super-App promotion code, the promotion migrations on the PR #193 branch, and Admin-App PR #9.

## 1. Executive summary

The current implementation is an earlier paid-boost system with a 10% platform fee added on top of every campaign budget. It is not yet the approved two-product model. The campaign UI, SQL constraints, Paystack verification, wallet debit and Admin earnings dashboard all encode that earlier model.

**Do not merge Super-App PR #193 or Admin-App PR #9 unchanged.** Reuse selected protections only after adapting them to the approved accounting and lifecycle rules.

No production database changes, migrations, merges or deployments were performed as part of this audit.

## 2. Repository and runtime map

### Super-App

Repository: `samwelnyabari0-cmd/nexora-super-app`

- Stack observed in `package.json`: React 19, TanStack Start/Router, Vite, TypeScript, Supabase JS, Vitest.
- Commands: `bun run test` (Vitest), `bun run build` (Vite/Nitro Vercel build), `bun run lint`.
- Main promotion UI: `src/routes/promote-content.tsx`.
- Existing campaign engine migration: `supabase/migrations/20261129100000_paid_boost_campaign_engine.sql`.
- Commission/idempotency migration: `supabase/migrations/20261129120000_promotion_commission_owner_ledger.sql` on PR #193 branch.
- Refund lifecycle migration: `supabase/migrations/20261129190000_promotion_refund_lifecycle.sql` on PR #193 branch.
- Paystack cancellation hardening: `supabase/migrations/20261129191000_harden_paystack_promotion_cancellation.sql` on PR #193 branch.
- Payment/server actions referenced by UI: `src/lib/paystack.functions.ts`.

### Admin-App

Repository: `samwelnyabari0-cmd/nexora-admin`

- Stack observed in `package.json`: Next.js 15, React 19, TypeScript, Supabase SSR/JS.
- Commands: `npm run build`, `npm run lint` (the current package does not define a test script).
- README currently contains only the repository heading; project-specific architecture/testing documentation is not present there.
- Existing Admin PR #9 introduces:
  - `app/api/admin/promotion-earnings/route.ts`
  - `app/dashboard/promotion-earnings/page.tsx`
  - `app/dashboard/promotion-earnings/promotion-earnings.tsx`
  - A navigation link in `app/dashboard/page.tsx`.

## 3. Existing campaign schema and behavior

The existing `boost_campaigns` table currently includes:

- `owner_id` referencing `auth.users` with `ON DELETE CASCADE`.
- `post_id` referencing `user_media_posts` with `ON DELETE CASCADE`.
- Goals: `views`, `profile`, `messages`, `pin`.
- `daily_budget`, `total_budget`, `spent_amount`, `platform_fee`.
- KES-only currency.
- `duration_days` constrained to 1–30.
- Payment method: `wallet` or `paystack`.
- Campaign statuses: `pending_payment`, `active`, `paused`, `completed`, `cancelled`, `payment_failed`.

Existing delivery impressions are keyed by campaign, viewer and UTC date. They include action values for view, profile visit, follow, message and click. These records are not yet the approved promoter-attribution event model.

### Confirmed conflicts with the approved PRD

1. **Regular promotion revenue:** current SQL calculates a 10% fee on top of the total budget. The approved rule is 100% of Regular Promotion budget as Nexora revenue, with no additional 10% charge.
2. **Sponsored Pin model:** the existing `pin` goal is a boost goal, not a distinct competition with a 10%/90% split, tiered ranked rewards and promoter liabilities.
3. **Campaign budgets:** existing campaign creation treats `daily_budget × duration_days` as the total budget. The approved PRD describes campaign-owner total budgets and separate competition minimums.
4. **Budget minimums:** current SQL allows daily budget from KES 100 to KES 5,000. The approved model requires regular promotion minimum KES 200 and Sponsored Pin minimum total budgets of KES 1,000 / 5,000 / 10,000 by tier.
5. **Timing:** wallet campaign creation sets `starts_at=now()` and `ends_at=now()+duration` immediately. Approved timing requires a payment-confirmed start and explicit Settling state at Sponsored Pin cutoff.
6. **Duration presets:** current UI offers 1, 3, 7 and 14 days. Approved Sponsored Pin minimum is 24 hours with 24h, 3d, 7d, 14d presets; Regular Promotion adds 30 days and custom bounded durations.
7. **Cancellation:** current logic permits cancellation of active/paused campaigns. Sponsored Pin cancellation must be blocked after the first promoter joins. Regular Promotion refund logic must be based on eligible unspent budget and the new Promotional Balance.
8. **Wallet model:** current UI reads `wallet_txns` and computes a displayed balance from transaction rows. The PRD requires two distinct wallet buckets and three independent financial ledgers.
9. **Deletion behavior:** campaign owner and post foreign keys use cascading deletion in the base campaign schema. This can conflict with preserving an active Sponsored Pin escrow and promoter settlement after account closure or content deletion. This requires a deliberate retention/soft-delete design before implementing the new escrow model.
10. **Statuses:** existing status constraints do not include `ended_settling`, `policy_removed`, or a distinct completed settlement state.

## 4. PR #193 review — Super-App

PR: https://github.com/samwelnyabari0-cmd/nexora-super-app/pull/193  
Title: Add 10% promotion commission and private earnings ledger foundation  
Branch: `feature/promotion-commission-10-percent`

Changed files:
- `src/lib/paystack.functions.ts`
- `src/lib/promotion-refunds.functions.ts`
- `src/routes/promote-content.tsx`
- `src/src/routes/api/paystack/webhook.ts`
- `supabase/migrations/20261129120000_promotion_commission_owner_ledger.sql`
- `supabase/migrations/20261129190000_promotion_refund_lifecycle.sql`
- `supabase/migrations/20261129191000_harden_paystack_promotion_cancellation.sql`

Useful protections to preserve after review:
- Campaign request IDs and unique owner/request constraint.
- Advisory locking around repeated/concurrent campaign creation.
- Row locking during cancellation/refund preparation.
- Service-role-only refund preparation.
- Signed webhook reconciliation and duplicate-event handling (verify implementation against current provider contract).
- Commission reversal only after a processed Paystack refund.
- Explicit test-mode and production-release cautions.

Conflicting behavior to replace:
- 10% commission added to both Regular Promotions and pin/boost goals.
- Checkout amount is budget plus commission for all campaign types.
- One commission ledger is used as the primary Nexora promotion earnings representation.
- Campaign launch and refund semantics are tied to first delivery spend, rather than the new payment-confirmed campaign lifecycle and Sponsored Pin competition lifecycle.

**Disposition:** retain PR #193 as an unmerged reference branch. Cherry-pick or reimplement only independently valid safeguards after the new schema and test cases are agreed. Do not merge it unchanged.

## 5. PR #9 review — Admin-App

PR: https://github.com/samwelnyabari0-cmd/nexora-admin/pull/9  
Title: Add private promotion commission earnings dashboard

Useful:
- Dashboard page checks verified admin and Super Admin status.
- API uses `requireSuperAdminApi()`.
- Service-role Supabase client is server-side.
- API uses `Cache-Control: no-store`.
- The dashboard is clearly separated from advertiser-facing app screens.

Conflicts and improvements required:
- The page copy and dashboard are built around a single 10% commission ledger.
- It cannot distinguish Regular Promotion Revenue, Sponsored Pin Commission and Promoter Reward Liabilities.
- It does not show the two wallet buckets, reserved escrow, pending settlement, payout float, queued payouts, KYC holds or payout fee configuration.
- Lifetime totals are accumulated in JavaScript using `Number`, which is not suitable as the authoritative financial calculation. Use exact numeric aggregation or integer minor units on the server/database.
- The endpoint pages through the entire commission ledger on every request; use server-side aggregates and paginated detail queries for scale.
- The UI shows only the newest 500 rows while summary totals use all rows; retain this distinction only if clearly labelled and provide filters/pagination for audit use.

**Disposition:** preserve Super Admin authorization patterns and no-store handling. Redesign the dashboard around the approved separated accounting model before merging.

## 6. Security, RLS and data integrity observations

- Existing commission ledger is RLS-enabled, revoked from public/anon/authenticated and granted to service_role. Preserve this least-privilege model for all internal financial ledgers.
- Campaign table owner-select access is RLS-scoped; clients must not receive write access to financial states or authoritative reward values.
- Existing wallet RPC uses profile row/advisory locking and request IDs, but it computes balance from `wallet_txns` and adds a commission. Replace the financial model while retaining concurrency protection.
- Campaign activation is service-role-only and validates the amount against budget plus commission. New activation must validate the correct campaign-specific amount and payment reference.
- Existing refund status reconciliation checks KES and amount equality and protects processed refunds from repeat processing. Reuse the idempotency principles, but add explicit ledger postings and the new policy/campaign rules.
- Existing campaign and impression cascade behavior needs redesign so legal/audit retention and escrow survival are not defeated by account/post deletion.
- Review every SECURITY DEFINER function's search_path, execution grants, authorization checks and atomicity in the implementation tasks.

## 7. API and UI behavior map

Current `src/routes/promote-content.tsx`:
- Uses `launchWalletBoost`, `initBoostPaystackCheckout`, and `verifyBoostPaystackPayment`.
- Queries `user_media_posts` for the owner's public content.
- Reads `boost_campaigns`, `wallet_txns`, and campaign stats RPCs.
- Calls `settle_my_expired_boost_campaigns` from the client refresh path.
- Calls `set_boost_campaign_status` for pause/resume/cancel.
- UI budget presets currently include 100, 250, 500, 1,500 and 5,000; duration presets are 1, 3, 7 and 14 days.
- The current screen combines Boost Post, Sponsored Pin and Campaigns tabs, but the pin tab still routes through the boost campaign model.

New server APIs should replace direct client authority over campaign settlement and financial status. Client queries should be read-only, scoped and display server-computed amounts.

## 8. Baseline verification status

Repository package manifests establish the commands:
- Super-App: `bun run test`, `bun run build`, `bun run lint`.
- Admin-App: `npm run build`, `npm run lint`; no test script is currently defined.

**Execution limitation:** this audit was performed through the connected GitHub repository interface, which can read and write repository files but does not provide a checked-out local workspace or command runner for the repository. Therefore, baseline test/build commands were not run in this audit. This is not a claim that tests pass. Run them in the isolated code workspace before implementation and record any pre-existing failures separately.

## 9. Data ownership and target architecture map

| Domain | Authoritative owner | Client access |
|---|---|---|
| Campaign configuration/state | Super-App Supabase campaign tables + server functions | Owner-scoped read; server-only state transitions |
| Regular Promotion spend/revenue | Regular Promotion revenue ledger | No direct ledger writes |
| Sponsored Pin commission | Sponsored Pin commission ledger | No direct ledger writes |
| Promoter reward obligations | Reward ledger + settlement functions | Own reward summaries; public leaderboard projections |
| Promotional Balance | Wallet subledger | Own balance/read; server-only mutations |
| Withdrawable Earnings | Wallet subledger | Own balance/read; server-only mutations |
| Attribution and scoring events | Server-validated event tables/functions | No client-authored verified events |
| Payout destinations/KYC | Restricted server-side records | Masked owner view; OTP/KYC flows |
| Payout execution/float | Server payout orchestration + provider reconciliation | User status view; Admin operational view |
| Configuration and audit | Admin-only config/audit tables | Super Admin-only APIs |

## 10. Implementation blockers and decisions to resolve in later tasks

These are explicit design/technical decisions, not assumptions to silently make:

1. Choose a canonical campaign total-budget model for Regular Promotions and remove the current daily-budget × duration interpretation unless the product deliberately adds a daily pacing limit as a separate control.
2. Decide whether the existing `boost_campaigns` table is safely evolvable or whether a new campaign table should be introduced and legacy rows retained read-only.
3. Design non-cascading escrow/reward retention for account closure and policy removal; decide how post deletion is represented without deleting financial evidence.
4. Define exact scoring normalization/caps for the 40/35/25 formula before ranking implementation.
5. Verify provider fee bands, transfer products, webhook event contract, available transfer-balance semantics and settlement timing against Nexora's actual merchant account before live payout enablement.
6. Decide the withdrawal fee responsibility and exact gross/net display contract before payout UI implementation.
7. Add a real test runner and test setup to Admin-App or document the chosen external test strategy.

## 11. Task 1 outcome

- [x] Repository stack and package scripts mapped.
- [x] Existing campaign schema and promotion UI mapped.
- [x] PR #193 changed files and key SQL behavior reviewed.
- [x] Admin-App PR #9 changed files and dashboard/API behavior reviewed.
- [x] Incompatibilities with approved PRD documented.
- [x] Reusable safeguards and security concerns documented.
- [ ] Local baseline test/build commands executed (not available through the current GitHub-only workspace).
- [ ] Audit document reviewed in an actual local development workspace before coding begins.

**Recommendation:** proceed to Task 2 only after the implementation workspace is available and the Task 1 audit's data-retention and campaign-budget decisions are reviewed. Do not start migrations on production.
