# Nexora Promotion and Sponsored Pin System Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current promotion commission foundation with a wallet-first, auditable promotion and Sponsored Pin system across the Nexora Super-App and Admin-App, implementing the approved PRD without activating unverified production payouts.

**Architecture:** Supabase/Postgres is the financial and campaign source of truth. Server-only functions perform payment verification, ledger postings, attribution validation, settlement, fee calculation and payout orchestration; clients display server-calculated states and amounts. The Super-App owns campaign and promoter experiences, while the separate Next.js Admin-App consumes narrowly scoped server APIs for finance, risk, configuration and payout operations.

**Tech Stack:** Nexora Super-App: React 19, TanStack Start/Router, Vite, TypeScript, Supabase JS, Postgres SQL migrations, Vitest. Nexora Admin-App: Next.js 15, React 19, TypeScript, Supabase SSR/JS. Payment provider: Paystack, sandbox-first. Package scripts observed: Super-App `bun run test`, `bun run build`; Admin-App `npm run build`.

## Global Constraints

- Regular Promotions retain 100% of their approved promotion budget as Nexora revenue; do not add the Sponsored Pin 10% commission.
- Sponsored Pins allocate 10% of the total campaign budget to Nexora and reserve 90% for promoter rewards.
- Maintain three separate accounting ledgers: regular promotion revenue, Sponsored Pin commission, and promoter reward liabilities. Keep these distinct from the two customer wallet buckets: non-withdrawable Promotional Balance and Withdrawable Earnings.
- Minimum campaign budgets: regular KES 200; Sponsored Pin Top 6 KES 1,000, Top 10 KES 5,000, Top 20 KES 10,000.
- Reward weights: Top 6 = 30/22/16/12/11/9; Top 10 = 20/15/12/10/9/8/7/7/6/6; Top 20 = 18/12/8/7/6/5/5/4/4/4/4/3/3/3/3/3/2/2/2/2. Each tier totals 100%.
- If fewer promoters qualify, normalize the original rank weights over the qualifying positions and distribute the entire pool. If nobody qualifies, return the promoter pool to the owner's Promotional Balance.
- Eligibility requires at least one verified result and a final score greater than zero. Ranking weights: verified results 40%, genuine views 35%, engagement 25%. Ties use the earliest server timestamp at which the final tied score was achieved.
- Last-click attribution window is 24 hours. A conversion is counted once, must be within the campaign window, and must occur no later than the server-authoritative campaign cutoff.
- Sponsored Pin durations: 24 hours minimum, 14 days maximum; presets 24 hours, 3, 7 and 14 days; default 7 days. Regular Promotion durations: 24 hours minimum, 30 days maximum; presets 24 hours, 3, 7, 14 and 30 days. Custom values must remain within bounds.
- Campaign timers start only after confirmed payment (or a supported scheduled start after payment). At exact end, Sponsored Pin participation and attribution close and status becomes Ended (Settling). Default settlement is two hours, configurable from one to six hours.
- Sponsored Pin cancellation is permitted only before the first promoter joins. Regular Promotions may pause/cancel and refund eligible unspent budget to Promotional Balance.
- Promotional Balance cannot be withdrawn or converted back from earnings. Approved Withdrawable Earnings can be withdrawn or converted one-way into Promotional Balance.
- Minimum withdrawal KES 500. Eligible withdrawals below KES 50,000 may be automatically processed after checks; KES 50,000 and above, and all flagged requests, require Security Hold. Full ID/passport verification is required at KES 100,000 cumulative withdrawals or earlier when risk/provider rules require it.
- Payout destinations are unique across active promoter accounts and require OTP verification on setup/change. Use database uniqueness constraints and secure ownership verification, not UI-only checks.
- Calculate and show the exact fee and net payout before confirmation. Kenya fee bands supplied in the PRD are configuration inputs and must be verified against Nexora's actual Paystack merchant pricing before production. Keep M-Pesa wallet, Paybill/Till and bank transfer products separate.
- Do not treat pending T+2 settlement funds as available transfer float. Queue eligible payouts safely when float is insufficient; reserve user funds once and do not mark Paid until provider confirmation.
- Prohibited content must be screened and moderated. Policy removal follows the approved forfeiture and honest-promoter settlement rules, subject to law/provider requirements.
- Use exact money arithmetic (integer minor units or exact DECIMAL), atomic database transactions, row-level locking, idempotency keys, immutable ledger postings/compensating entries and complete audit records.
- Account-owner closure must not strand an active Sponsored Pin reward pool. Confirmed promoter fraud can void pending fraudulent rewards and trigger recalculation during settlement; do not silently rewrite completed payouts.
- V1 is wallet-first. No instant Paystack split-payment checkout, automated tax withholding/KRA certificates, FX hedging, or unsupported international payouts.
- Existing PR #193 currently describes a conflicting model (10% added on top for regular and pin campaigns) and existing Admin PR #9 depends on that commission ledger. Neither PR may be merged unchanged. Reconcile their useful idempotency/refund/security work against this PRD first.
- No production migration, live payout, PR merge or deployment until sandbox tests, reconciliation and explicit release approval pass.

---

## Repository observations and proposed file ownership

**Observed Super-App paths:** `package.json`, `src/routes/promote-content.tsx`, `supabase/migrations/20261129100000_paid_boost_campaign_engine.sql`, and the promotion-related migration files on branch `feature/promotion-commission-10-percent`: `20261129120000_promotion_commission_owner_ledger.sql`, `20261129190000_promotion_refund_lifecycle.sql`, and `20261129191000_harden_paystack_promotion_cancellation.sql`. Existing campaign table stores KES numeric values, has 1–30 day duration, and currently supports views/profile/messages/pin goals. Existing promotion route currently displays a 10% fee on top of the budget.

**Observed Admin-App paths:** `package.json` and `README.md`. It is a Next.js 15 application with Supabase SSR/JS. PR #9 describes a Super Admin-only commission dashboard protected by `requireSuperAdminApi()`; exact route/component paths must be confirmed from that PR's file list before implementation. Proposed paths below are new responsibility-based locations, subject to preserving repository conventions.

## Task 1: Baseline audit and legacy behavior map

**Files:**
- Read: `samwelnyabari0-cmd/nexora-super-app/src/routes/promote-content.tsx`
- Read: `samwelnyabari0-cmd/nexora-super-app/supabase/migrations/20261129100000_paid_boost_campaign_engine.sql`
- Read: `samwelnyabari0-cmd/nexora-super-app/supabase/migrations/20261129120000_promotion_commission_owner_ledger.sql` on the feature branch
- Read: `samwelnyabari0-cmd/nexora-super-app/supabase/migrations/20261129190000_promotion_refund_lifecycle.sql` on the feature branch
- Read: `samwelnyabari0-cmd/nexora-super-app/supabase/migrations/20261129191000_harden_paystack_promotion_cancellation.sql` on the feature branch
- Read: Admin-App PR #9 changed-file list and current commission dashboard/API files
- Create: `docs/specs/2026-11-30-promotion-sponsored-pin-data-map.md` in the Super-App repository

**Interfaces:**
- Produces a table-to-feature map, RPC/API inventory, RLS map, environment-variable map, and explicit migration/reuse/replacement decision for PR #193 and Admin PR #9.

- [ ] **Step 1: Add an audit checklist** covering campaign creation, wallet debit/refund, Paystack verification, commission postings, delivery spend, cancellation, Admin authorization, and webhook handling.
- [ ] **Step 2: Run baseline checks** using `bun run test`, `bun run build` in Super-App and `npm run build` in Admin-App; record existing failures separately from introduced failures.
- [ ] **Step 3: Inspect current SQL and both PR diffs**. Identify all existing constraints, RLS policies, RPC grants, ledger columns, webhook idempotency rules and UI assumptions.
- [ ] **Step 4: Produce the data map**. Mark PR #193 as incompatible where it charges regular promotions an extra 10%; preserve only independently valid protections after review.
- [ ] **Step 5: Verify the audit artifact** against every Global Constraint.
- [ ] **Step 6: Commit the audit document** as `docs: map existing promotion and payout architecture`.

## Task 2: Financial schema, ledgers and wallet buckets

**Files:**
- Create: `supabase/migrations/20261130120000_promotion_financial_foundation.sql` (proposed migration name; use the next unused timestamp after checking the migration directory)
- Create: `src/lib/promotion-finance.types.ts` (proposed)
- Create: `src/lib/promotion-finance.ts` (proposed pure money/weight helpers)
- Test: `src/lib/promotion-finance.test.ts` (proposed)

**Interfaces:**
- `MoneyMinor = number` for bounded integer KES minor units, with runtime safe-integer checks; persist integer minor units or exact numeric columns consistently.
- `calculateSponsoredPinSplit(totalMinor): { commissionMinor, rewardPoolMinor }`.
- `allocateRankRewards(poolMinor, tier, qualifyingPromoters): allocations`.
- Ledger posting RPCs accept a unique idempotency key and return the existing posting on replay.

- [ ] **Step 1: Add failing unit tests** for 10/90 split, all three weight arrays, weight totals, under-subscribed normalization, zero qualifiers, integer remainder allocation, KES 0.01 precision and safe-integer rejection.
- [ ] **Step 2: Run** `bun run test -- src/lib/promotion-finance.test.ts`. Expected: tests fail because the new pure finance module does not exist.
- [ ] **Step 3: Implement** exact arithmetic and deterministic remainder assignment. Add database structures for regular revenue, pin commission, promoter reward liability, Promotional Balance and Withdrawable Earnings; use append-only entries, references and unique idempotency constraints. Add transactional posting functions and RLS/service-role-only access for internal ledgers.
- [ ] **Step 4: Run** `bun run test -- src/lib/promotion-finance.test.ts`. Expected: all financial helper tests pass.
- [ ] **Step 5: Run isolated SQL tests** for balanced postings, duplicate idempotency keys, insufficient funds, concurrent wallet reservations, reversal entries and ledger reconciliation.
- [ ] **Step 6: Commit** as `feat: add separated promotion accounting ledgers`.

## Task 3: Campaign creation, budget rules and payment activation

**Files:**
- Modify: `src/routes/promote-content.tsx`
- Create: `supabase/migrations/20261130130000_promotion_campaign_rules.sql` (proposed; use next unused timestamp)
- Create: `src/lib/promotion-campaign.functions.ts` (proposed server-only campaign actions)
- Test: `src/lib/promotion-campaign.functions.test.ts` (proposed)

**Interfaces:**
- `createRegularPromotion(input)` validates KES 200 minimum, objective, duration and budget.
- `createSponsoredPin(input)` validates tier minimum, duration, content eligibility and 10/90 split.
- `activateCampaignAfterVerifiedPayment(campaignId, providerReference, verifiedAmount)` is service-role-only and idempotent.

- [ ] **Step 1: Add failing tests** for regular KES 200 minimum/no extra commission; Top 6/10/20 minimums; correct commission/pool; invalid tier/duration; unpaid drafts; duplicate request IDs; owner-only public content.
- [ ] **Step 2: Run** `bun run test -- src/lib/promotion-campaign.functions.test.ts`. Expected: campaign rule tests fail before implementation.
- [ ] **Step 3: Implement** distinct Regular Promotion and Sponsored Pin campaign types; store selected tier, duration, start/end timestamps and payment state. Payment confirmation must be verified server-side for matching owner, campaign, KES amount, currency and provider reference before activation and clock start. Remove the extra 10% from regular promotions.
- [ ] **Step 4: Run** the focused Vitest suite. Expected: all validation and activation cases pass.
- [ ] **Step 5: Run** SQL integration tests for concurrent campaign creation, exact wallet debit, pending Paystack payment, duplicate webhook and payment amount mismatch.
- [ ] **Step 6: Commit** as `feat: separate regular promotions and sponsored pin campaigns`.

## Task 4: Campaign timing, state machine and refunds

**Files:**
- Modify: `supabase/migrations/20261130130000_promotion_campaign_rules.sql` only if still part of the same uncommitted task; otherwise add a forward migration
- Create: `src/lib/campaign-lifecycle.ts` (proposed)
- Test: `src/lib/campaign-lifecycle.test.ts` (proposed)
- Modify: `src/routes/promote-content.tsx`

**Interfaces:**
- `resolveCampaignTransition(currentState, action, campaignFacts)`.
- `closeSponsoredPinAtCutoff(campaignId, cutoffAt)`.
- `prepareRegularPromotionRefund(campaignId)`.

- [ ] **Step 1: Add failing tests** for all preset/custom duration boundaries, payment-confirmed start, exact cutoff, no post-cutoff joins/activity, Top Pin cancellation before first join, blocked cancellation after first join, Regular Promotion pause/resume/cancel, exhausted budget and expired unspent refund.
- [ ] **Step 2: Run** `bun run test -- src/lib/campaign-lifecycle.test.ts`. Expected: missing lifecycle behavior fails.
- [ ] **Step 3: Implement** server-authoritative transitions and a retryable scheduled worker that closes campaigns at cutoff. Use database time for cutoff decisions. Sponsored Pins transition to Ended (Settling); regular campaigns end on duration expiry or budget exhaustion. Preserve reserved pools and make refund posting idempotent.
- [ ] **Step 4: Run** focused lifecycle tests. Expected: all allowed and rejected transitions pass.
- [ ] **Step 5: Run** database tests for concurrent cutoff and attribution events, duplicate refund attempts and pause/resume boundaries.
- [ ] **Step 6: Commit** as `feat: enforce promotion campaign lifecycle and timing`.

## Task 5: Attribution, ranking, reward settlement and fraud review

**Files:**
- Create: `supabase/migrations/20261130140000_sponsored_pin_attribution_rewards.sql` (proposed; use next unused timestamp)
- Create: `src/lib/sponsored-pin-attribution.ts` (proposed server-only)
- Create: `src/lib/sponsored-pin-scoring.ts` (proposed pure scoring module)
- Test: `src/lib/sponsored-pin-scoring.test.ts` (proposed)
- Test: `src/lib/sponsored-pin-attribution.test.ts` (proposed)

**Interfaces:**
- `recordEligibleAttributionClick(campaignId, promoterId, token, actorContext, occurredAt)`.
- `attributeConversion(actorId, conversionType, occurredAt)` applies 24-hour last-click.
- `calculatePromoterScore(normalizedVerifiedResults, normalizedViews, normalizedEngagement)`.
- `settleSponsoredPin(campaignId)` posts pending/approved/held/voided reward entries exactly once.

- [ ] **Step 1: Add failing tests** for last-click replacement, 24-hour expiry, one conversion/one promoter, self-click/self-engagement exclusion, cutoff rejection, score weights, score > 0, earliest timestamp tie-break, tier allocation, under-subscription, zero qualifiers and deterministic rounding.
- [ ] **Step 2: Run** `bun run test -- src/lib/sponsored-pin-scoring.test.ts src/lib/sponsored-pin-attribution.test.ts`. Expected: tests fail before implementation.
- [ ] **Step 3: Implement** unique unguessable attribution tokens, server-side event recording, normalized scoring, audit trails, fraud signals and settlement. Risk signals (shared IP, emulator, young account, repeated device) must support risk review and not independently convict users. Keep the two-hour pending period and configurable one-to-six-hour range.
- [ ] **Step 4: Run** focused suites. Expected: attribution, score and reward allocation tests pass.
- [ ] **Step 5: Run** SQL integration tests for race conditions at cutoff, duplicate conversion events, simultaneous settlement workers, promoter fraud voiding and honest-promoter recalculation. Recalculation must only alter unsettled rewards.
- [ ] **Step 6: Commit** as `feat: add sponsored pin attribution and reward settlement`.

## Task 6: Moderation and account-closure protections

**Files:**
- Create: `supabase/migrations/20261130150000_promotion_moderation_controls.sql` (proposed; use next unused timestamp)
- Create: `src/lib/promotion-moderation.ts` (proposed server-only)
- Test: `src/lib/promotion-moderation.test.ts` (proposed)

**Interfaces:**
- `screenPromotionContent(content, destination)`.
- `removeCampaignForPolicyViolation(campaignId, moderatorId, reason)`.
- `preserveEscrowOnOwnerClosure(campaignId)`.

- [ ] **Step 1: Add failing tests** for prohibited categories, campaign suspension/removal, no advertiser refund after confirmed violation, honest promoter activity before takedown, owner deletion during active competition and confirmed fraud during settlement.
- [ ] **Step 2: Run** `bun run test -- src/lib/promotion-moderation.test.ts`. Expected: policy cases fail before implementation.
- [ ] **Step 3: Implement** moderation decision records, appeal/review metadata, escrow-preserving owner closure behavior and reward eligibility reconciliation. Provider/legal holds must be represented explicitly.
- [ ] **Step 4: Run** focused moderation tests. Expected: all policy and escrow cases pass.
- [ ] **Step 5: Run** SQL/RLS tests proving only authorized moderators can remove campaigns or override financial states.
- [ ] **Step 6: Commit** as `feat: add promotion moderation and escrow safeguards`.

## Task 7: Withdrawal destinations, KYC, fee quote and payout queue

**Files:**
- Create: `supabase/migrations/20261130160000_promoter_withdrawals.sql` (proposed; use next unused timestamp)
- Create: `src/lib/payout-fees.ts` (proposed pure fee lookup)
- Create: `src/lib/payout-fees.test.ts` (proposed)
- Create: `src/lib/withdrawal.functions.ts` (proposed server-only actions)
- Test: `src/lib/withdrawal.functions.test.ts` (proposed)

**Interfaces:**
- `quoteWithdrawal(userId, destinationId, amountMinor)` returns fee, net amount, currency and quote expiry.
- `requestWithdrawal(userId, quoteId, otpProof, idempotencyKey)` reserves Withdrawable Earnings atomically.
- `processQueuedPayout(withdrawalId)` transfers only when provider balance is available and request remains valid.

- [ ] **Step 1: Add failing tests** for KES 500 minimum, each provided M-Pesa and bank fee band and exact boundaries, fresh confirmation on changed fee, destination uniqueness, OTP-required changes, KES 50,000 hold, KES 100,000 cumulative KYC, failed payout restoration, duplicate webhook and insufficient float queue.
- [ ] **Step 2: Run** `bun run test -- src/lib/payout-fees.test.ts src/lib/withdrawal.functions.test.ts`. Expected: missing fee and withdrawal logic fails.
- [ ] **Step 3: Implement** exact fee configuration by transfer product, country and amount band; one-active-account destination constraints; OTP verification; KYC threshold checks; atomic balance reservation; provider-balance reconciliation; Queued — Processing Shortly status; idempotent provider transfers and webhook handling. Do not assume T+2 deposits are immediately transferable.
- [ ] **Step 4: Run** focused tests. Expected: fee, verification, queue and payout-state cases pass.
- [ ] **Step 5: Run** concurrency tests with two simultaneous withdrawals against one balance, provider timeout/retry tests, duplicate webhook tests and sandbox transfer tests. Verify provider merchant-specific fee schedule before enabling production.
- [ ] **Step 6: Commit** as `feat: add secure promoter withdrawals and payout queue`.

## Task 8: Super-App campaign and wallet experience

**Files:**
- Modify: `src/routes/promote-content.tsx`
- Create: `src/components/nexora/OpenCampaignsHub.tsx` (proposed)
- Create: `src/components/nexora/SponsoredPinLeaderboard.tsx` (proposed)
- Create: `src/components/nexora/PromoterWallet.tsx` (proposed)
- Create: `src/components/nexora/WithdrawalConfirmation.tsx` (proposed)
- Test: focused component tests beside each component

**Interfaces:**
- UI consumes typed server responses from campaign, leaderboard and wallet APIs; it never calculates authoritative commission, reward or payout fee values locally.

- [ ] **Step 1: Add failing component tests** for duration presets/custom limits, tier minimums and pool breakdown, in-feed badge, campaign filters, join action, leaderboard privacy, pending/available/held wallet states and fee/net confirmation.
- [ ] **Step 2: Run** the focused Vitest component tests. Expected: missing screens and states fail.
- [ ] **Step 3: Implement** campaign creation, in-feed Sponsored Pin badge, Open Campaigns hub, filters (Highest Pool, Ending Soon, Least Competition and category), opt-in alerts, unique attribution link, leaderboard, two-balance wallet and withdrawal confirmation.
- [ ] **Step 4: Run** focused tests. Expected: all UI states and user-visible amount assertions pass.
- [ ] **Step 5: Run** `bun run test` and `bun run build`. Expected: all Super-App tests pass and Vite/Nitro production build succeeds.
- [ ] **Step 6: Commit** as `feat: build nexora promotion and promoter experiences`.

## Task 9: Admin-App finance, risk and liquidity controls

**Files:**
- Inspect: exact paths changed by Admin-App PR #9 before editing.
- Modify: existing Super Admin commission dashboard/API from PR #9 after inspection.
- Create (proposed if no existing equivalent): `src/app/api/admin/promotion-finance/route.ts`
- Create (proposed if no existing equivalent): `src/app/admin/promotion-finance/page.tsx`
- Create (proposed if no existing equivalent): `src/app/api/admin/payout-operations/route.ts`
- Create (proposed if no existing equivalent): `src/app/admin/payout-operations/page.tsx`
- Create (proposed): `src/lib/server/promotion-admin.ts`
- Add tests using the Admin-App test runner selected after repository inspection.

**Interfaces:**
- Admin APIs require existing `requireSuperAdminApi()` or the repository's verified equivalent.
- Browser clients never receive service-role credentials or unrestricted ledger access.

- [ ] **Step 1: Add failing tests** for Super Admin-only access, role denial, three-ledger reporting, reward liabilities, float thresholds, queued payouts, fee/KYC/settlement configuration, destination dispute handling and immutable audit records.
- [ ] **Step 2: Run** the focused Admin-App test command selected from its verified test setup. Expected: authorization and dashboard tests fail before implementation.
- [ ] **Step 3: Implement** separated financial reports, campaign and fraud review, payout holds/release, available/pending/reserved provider float, low/critical alerts, configurable security thresholds, fee bands, countries and payout methods. Preserve the existing Admin-App auth conventions and reuse PR #9 only after reconciling its dependency on the obsolete commission model.
- [ ] **Step 4: Run** focused tests. Expected: access control and displayed totals pass.
- [ ] **Step 5: Run** `npm run build` and the Admin-App test suite. Expected: Next.js production build and all tests pass.
- [ ] **Step 6: Commit** as `feat: add promotion finance and payout operations to admin`.

## Task 10: End-to-end reconciliation, rollout and release gate

**Files:**
- Create: `docs/runbooks/promotion-payout-operations.md` (proposed)
- Create: `docs/runbooks/promotion-release-checklist.md` (proposed)
- Modify: both repositories' relevant test suites and environment documentation

**Interfaces:**
- Release evidence includes migration checksums, test outputs, provider sandbox references, ledger reconciliation reports and Admin authorization test results.

- [ ] **Step 1: Add end-to-end scenarios** for regular promotion payment/refund, Sponsored Pin split, all tier distributions, under-subscription, zero qualifiers, campaign cutoff, settlement, fraud recalculation, queued withdrawal, payout success/failure and account closure.
- [ ] **Step 2: Run** all Super-App tests, Admin-App tests, both production builds, SQL migration tests, RLS tests and concurrency tests. Expected: no failing test or unreviewed migration.
- [ ] **Step 3: Implement** only fixes proven by failing tests. Verify every ledger balances and every reserved liability has a terminal or explicitly held state.
- [ ] **Step 4: Run** full verification again. Expected: tests, builds, webhook idempotency, provider sandbox and reconciliation pass.
- [ ] **Step 5: Prepare** a sandbox-only rollout with production payouts disabled; document rollback steps and operational alerts.
- [ ] **Step 6: Commit** runbooks and release evidence as `docs: add promotion payout release runbooks`. Production migration, merge and deployment remain separate approval gates.

---

## Required engineering decisions before implementation

These are not permission to change the approved business rules; they define technical behavior that must be made explicit in the design review:

1. **Scoring normalization:** specify the exact normalization denominator/caps for verified results, views and engagement, so a score is reproducible and cannot be inflated by raw event volume.
2. **Attribution identity:** define whether 24-hour attribution is account-based, device/session-based or both, while preventing cross-account self-referral and respecting privacy.
3. **Fee responsibility:** confirm whether the provider fee is deducted from the requested Withdrawable Earnings amount (net payout shown) or added on top, and ensure it never causes a negative or under-minimum payout.
4. **Payout provider contract:** verify Paystack merchant transfer products, live fee schedule, transfer-balance behavior, settlement timing, webhook event types and retry semantics before enabling any real transfer.
5. **Policy forfeiture and escrow:** have legal/payment-provider review confirm when campaign funds may be forfeited and when honest promoter rewards must still be paid.
6. **International payouts:** enable only destinations and currencies explicitly supported by the contracted provider and required compliance checks.

## Execution Handoff

The plan is split into independently reviewable deliverables. Start with Task 1 and stop at each task's verification gate. Do not merge PR #193 or Admin PR #9 unchanged. Do not apply production migrations, enable live payouts or deploy until the user reviews the implementation evidence and separately approves release.
