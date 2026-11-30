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

## Task 3 progress — campaign model and creation flow
- Added additive schema migration `20261130170000_promotion_campaign_model.sql`: distinct `promotion_campaigns` records with campaign type, goal, tier, total KES minor-unit budget, duration minutes, payment status/reference, authoritative start/end timestamps, targeting and legacy delivery link. Legacy `boost_campaigns` rows are retained and linked; no existing records were rewritten.
- Added `sponsored_pin_reward_pools` to escrow the 90% promoter pool separately from the 10% commission ledger. Owner and post deletion safety: campaign owner FK is RESTRICT; selected post FK is SET NULL and a full JSON post snapshot is retained. Legacy campaign/ledger foreign keys preserve existing financial evidence.
- Added server-authoritative `create_promotion_campaign` and service-role-only `activate_promotion_campaign` RPCs. Wallet path reserves the Promotional Balance atomically and activates; Paystack path remains Pending Payment until server verification matches the exact KES minor-unit amount, owner, campaign and reference. Only then is the delivery row created and the campaign clock started.
- Added `get_my_promotion_wallet` and owner-only RLS SELECT policy; wallet balances are now read via SECURITY INVOKER rather than exposing wallet-account table writes.
- Added server actions `createPromotionCampaign` and `verifyPromotionCampaignPayment`, and updated `/promote-content` to use total budgets, Regular Promotion / Sponsored Pin modes, Top 6/10/20 tier choices, correct minimum budgets and duration presets. The campaign dashboard reads the new campaign records and links spend stats to legacy delivery rows.
- Isolated DB migration applied successfully to `xzrxpegiptlqiwrnlvej`; no production migration applied.
- Isolated SQL tests passed:
  - Regular KES 200 wallet campaign reserves 20,000 minor units, activates for exact duration and records 20,000 minor as Regular Promotion revenue.
  - Top 6 KES 1,000 Sponsored Pin creates 10,000 minor commission and 90,000 minor reward pool; commission ledger records 10,000.
  - Paystack Sponsored Pin remains Pending Payment with null starts/ends until simulated verified payment; exact amount then activates and starts a 24-hour clock.
  - Wrong verified amount is rejected and leaves campaign pending. Correct payment retry is idempotent; one legacy delivery row and one revenue ledger posting only.
  - Deleting a post before payment leaves a retained JSON snapshot and sets post_id null; verified payment cannot activate and the campaign remains in refund_pending review.
  - Policy-removed campaign retains its original start/end timing evidence.
  - Legacy delivery campaign has a bidirectional link to the new promotion campaign record.
- Supabase security inspection: new campaign and reward-pool tables both have RLS enabled. Authenticated users have SELECT only on their own promotion campaigns and wallet accounts; no INSERT access to either table. Reward pool has no authenticated table access. Existing unrelated test-project RLS warnings remain on legacy `profiles`, `user_media_posts`, `wallet_txns` and `boost_campaigns`; not changed as part of this task.
- Important pending work before Task 3 completion: inspect latest CI after the route/server-action changes; test full authenticated client/server integration and Paystack sandbox callback; wire regular/pin delivery ranking and lifecycle actions to new campaign records; implement campaign refund/pause/cancel paths and handle checkout initialization failures safely. No live Paystack charge was made.
- No production schema changes, PR merge, deployment, refund or payout.

- Final UI refinement: added custom total-budget and custom duration inputs (Regular 1–30 days; Sponsored Pin 1–14 days), defaults to Paystack checkout until a Promotional Balance is available, and fixed the payment option identifier to the supported `paystack` value.
- Wallet balance read is now SECURITY INVOKER with a strict owner-only SELECT RLS policy; campaign dashboard reads via the owner-scoped `get_my_promotion_campaigns()` RPC, avoiding reliance on automatic Data API table exposure. Supabase's current changelog notes new public tables are no longer automatically exposed through Data API, so the RPC path is intentional.
- Final code CI run #46443645925 passed dependency installation, all tests and the production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46443645925
- Task 3 remains in progress pending Paystack sandbox callback verification, webhook integration, wallet top-up funding into Promotional Balance, and full campaign pause/cancel/refund lifecycle actions. No real Paystack payment was initiated.


## Task 3 progress — Paystack webhook coverage
- Extended `src/src/routes/api/paystack/webhook.ts` to accept the `nx-promo-` reference family in addition to subscriptions.
- The new promotion branch re-verifies the transaction directly with Paystack and checks successful status, exact reference, KES currency, webhook amount agreement, Nexora app/kind metadata, valid owner/campaign UUIDs, and exact integer minor-unit amount before calling the service-role-only `activate_promotion_campaign` RPC.
- The webhook response acknowledges verified payments even when activation returns false because the SQL path has retained the paid campaign for refund review (for example, a deleted post); RPC failures return 500 so Paystack can retry.
- Activation uses the same idempotent RPC as the browser callback, so webhook/callback races cannot create duplicate delivery campaigns or ledger postings.
- Commit: `c2c555cb516f8463b4c901bfd9c1aebe4e697963`.
- This change has not yet been confirmed by CI or a Paystack sandbox event. No live charge or production deployment was performed.
- Next: add behavioral tests for webhook payment routing and exact metadata validation; implement a distinct Promotional Balance top-up action (do not silently redirect existing general wallet deposits); then add pause/cancel/refund lifecycle RPCs and UI.


## Task 3 progress — dedicated Promotional Balance top-ups
- Added `initPromotionalBalanceTopUp` and `verifyPromotionalBalanceTopUp` server actions. The new checkout uses its own `nx-promo-wallet-` reference namespace and explicit `nexora_promotional_balance_top_up` metadata; the existing general wallet top-up flow is unchanged.
- Verification checks successful Paystack status, exact reference, signed-in owner, KES currency, safe integer minor-unit amount and exact expected amount before crediting the new Promotional Balance.
- Credits use the service-role-only atomic `post_promotion_wallet_transaction` RPC with a reference-derived global idempotency key. A webhook and browser callback can race safely and cannot create duplicate wallet credits.
- Extended the signed Paystack webhook to verify and credit Promotional Balance payments even when the customer closes checkout before returning to Nexora. It requires the dedicated reference prefix and payment metadata; failures return a retryable 500 response.
- Added `getVerifiedPromotionalTopUpAmount` with nine positive/negative test cases in `src/lib/promotion-topup.test.ts`.
- Added a dedicated wallet UI component showing the separate Promotional Balance, Paystack funding control and non-withdrawable/use-only-for-promotions notice. It refreshes the displayed balance after verified credits. The existing creator/general wallet remains separate.
- Isolated Supabase verification on project `xzrxpegiptlqiwrnlvej`: posted a synthetic KES 125 top-up (12,500 minor units) twice with the same idempotency key. The final query confirmed exactly one matching wallet transaction for 12,500 minor units; the separate withdrawable earnings balance was unchanged by this posting.
- The application test/build workflow has not yet been confirmed for these latest commits; GitHub's available commit-status endpoint returned no status records. No Paystack sandbox transaction was initiated.
- No production migration, live payment, merge or deployment. No production database changes.


## Task 3 progress — campaign lifecycle controls and cutoff
- Added migration `20261130190000_promotion_campaign_lifecycle.sql`: owner-scoped, audited pause/resume/cancel RPC; pause duration extends the Regular Promotion end time on resume; regular cancellation refunds only unspent budget to Promotional Balance and reverses matching Nexora revenue; Sponsored Pin cancellation is blocked after any participant row exists and, before the first join, returns the gross budget and reverses the commission.
- Added the service-only `sponsored_pin_participants` table as the authoritative participation gate for pre-join Sponsored Pin cancellation. The later attribution/join implementation must use this table and insert participation atomically.
- Added campaign audit rows for owner pause, resume and cancellation. Pending-payment campaigns can be cancelled without starting their campaign clock.
- Added migration `20261130200000_promotion_campaign_expiry.sql`: Regular Promotions complete when their time expires or delivery budget is exhausted; at natural expiry only unspent funds are returned to Promotional Balance and the corresponding regular-revenue ledger is reversed. Sponsored Pins transition at their exact scheduled `ends_at` to `ended_settling`, and their reward pool transitions to `settling` with a two-hour settlement deadline.
- Updated `/promote-content` to call the new lifecycle RPC and expose Regular Promotion pause/resume/cancel controls plus the pre-join Sponsored Pin cancellation action. Removed the old `settle_my_expired_boost_campaigns` call because it refunds to the legacy wallet and would corrupt the new two-bucket accounting.
- Isolated SQL tests on `xzrxpegiptlqiwrnlvej`:
  - Regular Promotion pause → resume → cancel completed; legacy and new campaign both became cancelled; KES 200 unspent budget was credited to Promotional Balance exactly once; regular revenue received a matching -20,000 minor-unit reversal.
  - Sponsored Pin with no participants cancelled; the full budget was returned, reward pool moved to `returned`, remaining pool became zero, and 10% commission was reversed.
  - Sponsored Pin with a participant row rejected cancellation.
  - Natural Regular Promotion expiry completed the campaign, returned 20,000 minor units and reversed 20,000 minor units of revenue.
  - Sponsored Pin expiry transitioned to `ended_settling`, populated the two-hour settlement deadline and changed its reward pool to `settling`.
- The isolated DB contains synthetic test users/campaigns only. Production database remains untouched.
- CI for the latest combined top-up/lifecycle changes is not yet confirmed; the available GitHub commit-status endpoint returned no status records. No Paystack sandbox checkout, live payment, merge or deployment.


- Additional lifecycle guard: owner cancellation is now rejected for campaigns in `refund_pending`. A Paystack payment received but not activated remains in the refund-review workflow and cannot be silently cancelled from the owner UI. Verified against the isolated DB using a synthetic refund-pending campaign; the expected guard exception was raised.


- CI run #46447515169 for commit `2f0042e0b16c1c771d4a05d7b16f1f69d75dc3c0` completed successfully: dependency installation, full test suite and production build all passed. https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46447515169


## Sponsored Pin discovery, joining and attribution foundation
- Added `get_open_sponsored_pin_campaigns` as a narrowly scoped public discovery RPC. It returns only active, paid Sponsored Pins with a limited post preview, tier, gross budget, promoter pool, participant count, category and end time. It supports Highest Pool, Ending Soon and Least Competition ordering and category filtering.
- Added `join_sponsored_pin_campaign`: authenticated users can join an active campaign and receive a SHA-256-hashed unique attribution token. Owners cannot join their own campaigns. Join retries reuse the participant row while allowing a fresh token; campaign row locking serializes joins against owner cancellation.
- Added `sponsored_pin_attribution_tokens`, `sponsored_pin_attribution_clicks` and `sponsored_pin_attribution_events`. Raw share tokens are generated server-side and never stored in the database.
- Added `/earn` with open campaign cards, promoter pool, estimated first-place share at full tier capacity, participants, countdown/end time, category and sorting filters. Added Earn navigation from `/promote-content`.
- Added `/sponsored-pin/$token` referral landing route. Signed-in visitors are recorded and redirected to the exact public creator post. A click is unique per campaign, promoter and visitor account; repeat clicks refresh that visitor's last-click timestamp.
- Added server actions in `src/lib/promotion.functions.ts` to create high-entropy share tokens and record clicks. Device and IP/network fingerprints are HMAC-SHA256 hashed using `NEXORA_ATTRIBUTION_HASH_SECRET`; the raw IP, device ID and raw token are not stored. This secret must be configured in Vercel Preview and Production (minimum 32 characters) before referral links can track visits.
- Added a deterministic client-side last-click selector and tests: 24-hour attribution window, future/expired click rejection, self-click/self-conversion exclusion and stable timestamp tie-breaks. The test-only first run exposed a fixture field-name mismatch; the fixture was corrected and the later full test/build run passed.
- Added service-role-only `record_sponsored_pin_attributed_event` with 24-hour last-click resolution and idempotent event references. The referral action records one verified profile visit per visitor/campaign after a successful click.
- Added a social event capture migration with conditional triggers for `follows`, `post_interactions` (likes/shares), `post_comments`, `user_media_post_views` (genuine views) and `direct_messages` (enquiries). The isolated test project lacks those legacy social tables, so these triggers were not installed there; production table/column metadata was inspected read-only to confirm the expected table names and fields. No production migration was applied.
- Added a service-role-only risk-review view for repeated device/network fingerprints. Multiple accounts sharing a device/network hash are flagged for review, not automatically disqualified. Accounts younger than 24 hours are excluded from verified event attribution. Synthetic isolated DB tests confirmed account-age exclusion, repeated device/IP review flags, a successful attributed follow, idempotent event references, owner-join rejection and promoter self-click rejection.
- Isolated test project: `xzrxpegiptlqiwrnlvej`. Synthetic campaign and users only. No production DB changes.
- CI run #46451084759 for commit `b0ee9d4dacd4762f7573b2ab290ead0d12e271b1` passed the test suite and production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46451084759
- CI run #46451992059 for the profile-visit event action also passed: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46451992059
- CI run for social event capture migration is currently pending at the time of this update.
- Not yet implemented: reward scoring normalization/leaderboard ranking, full admin review UI, and actual social trigger execution tests in a schema-equivalent isolated database. Scoring normalization remains an explicit product decision; do not settle rewards using an unapproved formula.
- Attribution currently uses authenticated Nexora account IDs. Visitors who are not signed in can reach the sign-in prompt but their visit is not credited; guest attribution is not enabled in this version.


- Additional isolated DB verification after adding the social capture migration: created temporary schema-equivalent social tables only inside `xzrxpegiptlqiwrnlvej`, installed the migration's triggers, and inserted synthetic follow, like, share, comment, view and direct-message events. The attribution events table recorded each expected event type against the joined promoter. Temporary social tables/triggers were dropped after the test; only the feature's campaign/attribution tables and synthetic records remain in the isolated project.
- Risk review view verification returned device and network signals for two synthetic accounts sharing the same hashed device/network identifiers. Both click rows were flagged for review; neither account was automatically disqualified.
- New-account check returned `attributed: false, reason: account_too_new` for a synthetic account less than 24 hours old. A synthetic account older than 24 hours with repeated device/network signals remained attributable but review-flagged.
- Privilege verification: all four participation/token/click/event tables have RLS enabled; authenticated direct SELECT is denied; service-role SELECT is allowed. Public campaign discovery is executable by anon, joining is authenticated-only, and attributed event writes are service-role-only.
- CI run #46452403427 for commit `8f3ac501511a8c148792f5250b8512b70f36eebb` completed successfully (tests and production build): https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46452403427


## Approved Sponsored Pin scoring and leaderboard
- Product owner approved the campaign-relative scoring formula on 2026-11-30:
  - Verified results (profile visits, follows, enquiries): 40%.
  - Genuine views: 35%.
  - Engagement (likes, comments, shares): 25%.
  - Each component is normalized to the highest eligible promoter's count within that campaign; a component with a campaign maximum of zero contributes zero.
  - Final score is rounded to six decimal places on a 0–100 scale.
  - Eligibility requires a non-zero score and at least one verified result.
  - Equal final scores are ordered by the earliest timestamp at which that exact score was first achieved; stable joined-at and participant-ID ordering is only a final deterministic fallback when timestamps are identical.
- Added `sponsored_pin_participant_scores` for current metrics/components/scores and append-only `sponsored_pin_score_history` to preserve the first-achieved timestamp for every distinct score a promoter attains.
- Attribution event inserts automatically refresh all campaign scores under a campaign-row lock. A service-role-only refresh RPC is also available for reconciliation/backfill.
- Added public read-only `get_sponsored_pin_leaderboard` RPC; it only returns eligible active participants and never exposes internal risk flags.
- Added live leaderboard UI in `/earn`, including rank, score, verified results, genuine views and engagement. Current user is highlighted.
- Added pure TypeScript score normalization and tests for 40/35/25 math, zero denominators, non-zero verified-result eligibility, exact-score tie-break, deterministic fallback, invalid counts and duplicate promoter IDs.
- Applied migration `20261130220000_sponsored_pin_scoring_leaderboard.sql` to isolated project `xzrxpegiptlqiwrnlvej` only. Verified a synthetic two-promoter campaign: metrics (4 verified, 1 view, 3 engagement) scored 82.500000; (2 verified, 2 views, 1 engagement) scored 63.333333; leaderboard returned correct ranks and values.
- SQL scoring test uses synthetic users and events only. No production database migration or real reward settlement.
- CI for the latest scoring-helper test commit is pending at time of this tracker update. Earlier migration and UI code passed their respective CI runs, but the latest combined commit still requires a completed test and production-build run.
- Reward settlement remains disabled until the post-campaign settlement/fraud-review workflow is implemented and verified. Do not infer payout eligibility from the live leaderboard.


- Scoring regression test correction: the initial zero-view/zero-engagement test expected 100/40, but the approved formula correctly produces 40/20 because only the verified-results component contributes (40% × 100 and 40% × 50). The test expectation was corrected; implementation unchanged.
- Added follow-up migration `20261130221000_sponsored_pin_scoring_settlement_states.sql` so score refresh and public leaderboard remain available while campaign status is `ended_settling` and after `completed`. This matches the existing campaign expiry lifecycle.
- Additional isolated SQL verification confirmed a promoter with engagement only and zero verified results does not appear on the leaderboard.
- Latest CI run #46455011951 for commit `9e7cd806dc560cca245c7e54142b8fb0f7d2fc8a` passed all 360 tests and the production build: https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46455011951
- Scoring and leaderboard work is complete on the feature branch. The isolated Supabase project has both scoring migrations applied; production remains untouched.


## Sponsored Pin settlement and reward allocation implementation
- Added service-role-only `settle_sponsored_pin_campaign(campaign_id, risk_review_complete, reviewed_by)`.
- Settlement is allowed only after the campaign is in `ended_settling` and its server-side `settlement_ends_at` has elapsed. It locks the campaign and reward-pool rows before any financial posting.
- Risk signals in `sponsored_pin_click_risk_review` block settlement unless an explicit risk-review-complete decision is supplied. Risk flags are not automatically treated as fraud or used to disqualify a promoter.
- Uses the approved Top 6 / Top 10 / Top 20 rank weights and integer-minor-unit largest-remainder allocation. If fewer promoters qualify, the pool is redistributed proportionally across the qualifying rank weights.
- Only participants with positive scores and at least one verified result can receive a reward. The pool must reconcile exactly to the allocated total.
- Each winner receives a reward-accrual ledger posting followed by a reward-settlement posting, atomically crediting Withdrawable Earnings through the existing idempotent wallet ledger RPC. Unique idempotency keys are scoped by campaign and participant.
- Added immutable `sponsored_pin_reward_settlements` records containing final rank, score and KES minor-unit award. Pool and campaign state transition to settled/completed in the same transaction.
- If nobody qualifies, the full remaining pool is returned to the advertiser's Promotional Balance, with an explicit `reward_returned_to_owner` liability-ledger entry and pool status `returned`.
- Updated the ledger posting guard to permit the advertiser as beneficiary only for the explicit unused-pool return entry; promoter rewards still require a distinct promoter identity.
- Replays of already settled/returned campaigns return the original settlement summary without another wallet credit.
- Added TypeScript allocation helper/tests for Top 6, Top 10, Top 20 curves, under-subscribed proportional allocation, largest-remainder rank tie-break, no eligible candidates, invalid inputs and capacity limits.
- Applied settlement migrations only to isolated project `xzrxpegiptlqiwrnlvej`. Synthetic SQL test: two qualifying Top 6 promoters shared a 90,000-minor-unit pool as 51,923 and 38,077; exact total reconciled. A second test verified no-qualifier return of 90,000 minor units to the owner's Promotional Balance. Risk-signal gate rejected settlement without review; explicit review allowed the test settlement. Replaying both completed settlement paths returned idempotent summaries.
- All test campaigns, users and events above are synthetic records in the isolated test project. No production database changes, real payments or real payouts occurred.
- Current state: settlement SQL and helper tests are committed on the feature branch; CI for the latest allocation-helper/test changes must pass before marking this stage verified. No scheduled settlement worker or Admin-App review UI is connected yet, so these RPCs are not automatically running in production.


## Audited risk review and Admin-App finance controls
- Added append-only `sponsored_pin_risk_reviews` with reviewer identity, decision (`cleared` / `hold`), mandatory notes and timestamp. Updates/deletes are blocked.
- Added service-role-only `record_sponsored_pin_risk_review`; only Sponsored Pins in `ended_settling` can receive formal decisions. Each decision creates a campaign audit-log entry.
- Hardened `settle_sponsored_pin_campaign`: where risk signals exist, settlement now requires the latest audited review decision to be `cleared`, and the reviewer ID must match the settlement request. A caller cannot bypass risk review with a boolean flag alone.
- Added service-role-only `get_promotion_finance_admin_snapshot` RPC. It exposes the three ledgers, wallet liabilities, campaign queue, risk signals and review history without granting direct authenticated table access. Financial minor-unit values are serialized as exact strings.
- Applied these migrations to isolated project `xzrxpegiptlqiwrnlvej`; verified the Admin snapshot RPC returns its JSON payload and unresolved risk-signal count. Verified risk review creation in a rollback-only synthetic transaction.
- Updated Admin-App PR #9 branch `feature/promotion-earnings-dashboard`:
  - Promotion Earnings API now reads the snapshot RPC instead of the legacy `promotion_commission_ledger`.
  - Super Admin dashboard shows regular promotion revenue, Sponsored Pin commission, promoter reward liabilities, wallet buckets and risk signals.
  - Super Admin can record append-only risk review decisions with mandatory notes.
  - Super Admin can trigger settlement only after the server-side settlement cutoff and, when risk signals exist, only after the same reviewer records a cleared decision.
  - Added CI workflow for type-check and production build; previous Admin-App CI run passed before the latest risk-form conditional change. Latest run is pending.
- Admin-App PR #9 remains a draft and depends on the Super-App financial migrations/RPC being released first. Do not merge or deploy Admin-App independently.
- No production database migration, merge, deployment, or real payout occurred.

- Additional isolated SQL test after the audited-review hardening: a risk-flagged campaign was rejected when no audited clear decision existed; after an append-only `cleared` review by the identified reviewer, the settlement function passed the risk gate and reached the expected duplicate-settlement guard. The test transaction was rolled back.
- Admin finance snapshot RPC was exercised successfully after the final profile-schema compatibility and unresolved-hold changes. It returned campaign/ledger/wallet/risk JSON with exact minor-unit strings and correctly counted unresolved signals.
- Latest Super-App code changes already passed CI at commit `9903455`; the most recent documentation-only commit `4bb4161` has a CI run in progress.
- Admin-App type-check and production build passed for the latest functional UI/API code at commit `d0f7310`; the subsequent docs-only commit is awaiting CI.


## Promotional Balance funding and campaign lifecycle verification
- Confirmed the Wallet page mounts `PromotionalBalanceTopUp` as a separate funding control; it does not reuse the general `wallet_txns` credit path.
- Promotional top-up initialization uses a distinct `nx-promo-wallet-` reference and metadata kind `nexora_promotional_balance_top_up`. Browser verification and the signed Paystack webhook both validate exact KES minor units, owner identity and metadata, then call the same idempotent `post_promotion_wallet_transaction` credit operation.
- The general creator wallet top-up remains unchanged and continues to use its existing `wallet_txns` ledger.
- Live Paystack sandbox checkout/webhook verification remains pending. Do not enable real top-ups until a provider sandbox round-trip is completed.
- Confirmed the campaign UI calls `set_promotion_campaign_status` for pause/resume/cancel and the lifecycle migration implements server-authoritative state changes.
- Isolated SQL transaction tests passed for Regular Promotion pause, resume (end timestamp extends by paused duration), and unpaid pending-campaign cancellation without starting its clock.
- Isolated SQL transaction tests passed for Sponsored Pin cancellation before the first promoter joins (pool marked returned, full budget credited to Promotional Balance and commission reversed), and confirmed cancellation is rejected after a promoter joins. All synthetic campaign rows and wallet/ledger changes were rolled back.
- No production schema changes, live Paystack payments, merges or deployments.


## Latest status correction (2026-11-30)
- The earlier statement that no Admin-App review UI was connected is superseded: Admin-App PR #9 now contains the Super Admin risk-review form and manual settlement action. Settlement is manually triggered by a Super Admin; no scheduled background settlement worker is connected yet.
- Latest Super-App branch commit `216a37ca58f5437de906b9936bc705c3cca75c4d` passed CI: [run #46460605784](https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46460605784).
- Latest Admin-App docs/feature branch commit `a374d2bc894ea79758acb4b3cdafd1c5b832dc47` passed CI: [run #46459575373](https://github.com/samwelnyabari0-cmd/nexora-admin/actions/runs/46459575373).
- User confirmed `NEXORA_ATTRIBUTION_HASH_SECRET` is configured in Vercel. The Sponsored Pin click server function reads it to create keyed device/IP fingerprints; it is never sent to the browser.
- Promotional Balance top-up UI, server verification and webhook are implemented, but a real Paystack sandbox round-trip is still pending.
- Withdrawal foundation migration `20261130240000_promotion_withdrawal_foundation.sql` exists on the branch and defines payout destination, withdrawal request, fee quote, reservation and failed-payout restoration tables/RPCs. User-facing destination verification/OTP, payout initiation/provider callbacks and withdrawal UI are not implemented yet. The current active-destination uniqueness rule is per user rather than global across users and must be corrected before enabling destination registration.
- Production schema, live payments/payouts, merge and deployment remain untouched.

- Added migration `20261130241000_global_promotion_payout_destination_uniqueness.sql` to prevent the same active M-Pesa/bank destination token being registered to multiple Nexora accounts. The existing one-active-destination-per-user rule remains. A rollback-only isolated SQL test confirmed a second owner cannot claim the same active destination.
- The migration deliberately does not assume a token format: the existing isolated payout destination token is an opaque 31-character provider token, so imposing a SHA-256-only check would break existing data. Raw destination details must still be kept out of the browser and stored only through a secure provider tokenization flow.


## Withdrawal foundation validation and payout-destination hardening
- Verified the withdrawal fee quote RPC against the approved Paystack fee bands:
  - M-Pesa KES 500 / 1,501 / 20,001 => fees KES 20 / 40 / 60.
  - Bank KES 10,000 / 10,001 / 50,001 => fees KES 80 / 120 / 140.
- Rollback-only isolated SQL test verified a KES 500 withdrawal reserves the exact requested amount, failed payout restores the exact amount, and retrying the same idempotency key does not reserve/debit again.
- Hardened active payout destination ownership:
  - One active M-Pesa destination and one active bank destination per promoter account.
  - The same active destination token cannot be registered to another Nexora account.
  - Separate SQL transaction tests verified the per-method and cross-account uniqueness rules.
- Migrations `20261130241000_global_promotion_payout_destination_uniqueness.sql` and `20261130242000_promotion_payout_destination_methods.sql` applied only to isolated test project.
- Withdrawal remains foundation-only: OTP delivery/verification, full identity verification checks, risk-based holds, provider payout initiation/webhooks, payout-float monitoring and user-facing withdrawal screens are still pending. No live payout is enabled.


- Added audited withdrawal state-transition RPC: Admin approval, liquidity-aware dispatch (queued when provider float is insufficient), completion with provider reference, and append-only audit entries. It is service-role-only and never triggers a provider transfer by itself.
- Added service-role-only get_promotion_withdrawal_admin_queue RPC. Verified it returns a restricted queue/count snapshot in the isolated test project.
- Isolated synthetic lifecycle test passed: pending withdrawal moved to queued with insufficient float, moved to processing when float covered the net payout, then paid after a synthetic provider reference; duplicate completion callback replayed without a second state transition.
- Corrected payout destination ownership enforcement to use the dedicated migration 20261130241000_global_promotion_payout_destination_uniqueness.sql (method + opaque provider token, one active owner across Nexora accounts). Removed the redundant duplicate-version migration file and its extra index.
- Admin-App PR #9 now includes a Super Admin-only GET API for the withdrawal queue and a read-only queue panel showing requested total, fee, net payout, destination suffix and status. Latest Admin-App commit: be5c8bfca85fa1fd73bcb752b4138731741e75c6; Vercel check pending at last inspection. No admin payout actions or provider transfers exposed.
- Still pending: secure destination enrollment and OTP delivery, full identity verification/KYC gate, configurable risk/withdrawal thresholds, payout provider integration and webhook reconciliation, payout-float source/alerts, and sandbox end-to-end tests. Do not enable real withdrawals.

- Extended the Admin finance snapshot with withdrawal queue records and summary counts for pending, held, queued, processing, paid and failed requests, plus reserved withdrawal funds and paid transfer fees. The Admin-App now shows masked payout destination, gross request, fee, net payout, status and hold/failure reason without initiating a transfer.
- The Admin snapshot calculates promoter outstanding liability separately from unused-pool returns; the latter is reported in its own metric rather than being subtracted from promoter rewards.

- Latest Super-App snapshot migration, including commission/reward pool balances, passed CI at commit `1448a95fa44b3cb0571d70679dd08677266ab072`: [run #46462655518](https://github.com/samwelnyabari0-cmd/nexora-super-app/actions/runs/46462655518).
- Admin-App PR #9 now also shows the Sponsored Pin commission, total reward pool, remaining pool and pool state on the campaign queue. The latest Admin-App type-check and production build passed at commit `1c376f0289f6b21d27c7ddda4b9dbc7580acbb52`: [run #46462737238](https://github.com/samwelnyabari0-cmd/nexora-admin/actions/runs/46462737238).


## Withdrawal UI, identity gate, and Admin review controls
- Added the Nexora Wallet withdrawal panel for Sponsored Pin Withdrawable Earnings. It reads only the signed-in user's own wallet balance and verified payout destinations, requests a server-side fee quote, and displays gross deduction, fee and net payout before confirmation.
- Added authenticated server action for withdrawal submission. A client-generated UUID idempotency key is retained across network retries and reset only when the user changes the amount/destination or a request succeeds.
- The UI does not create payout destinations yet. It deliberately lists only active destinations already verified in the new Nexora payout-destination table; existing legacy Creator Studio payout settings are not implicitly trusted.
- Added an identity verification review log with append-only decisions. Requests reaching cumulative KES 100,000 are marked identity_check_required; held withdrawals cannot be approved or dispatched until a verified identity review exists. Review RPC is service_role-only.
- Admin-App PR #9 now includes a Super Admin identity review endpoint and controls requiring notes and a secure case reference before marking an account verified. The dashboard explicitly instructs reviewers not to place ID numbers or document images in notes.
- Admin-App PR #9 also includes Super Admin approve/hold withdrawal actions. These actions do not initiate provider transfers or alter wallet balances. Dispatch remains unavailable until provider integration is tested.
- Paystack Kenya provider limits are enforced in the fee quote RPC: M-Pesa customer wallet transfers max KES 150,000 per transfer; bank transfers max KES 50,000,000 per transfer. The API validator permits up to the bank cap; the database enforces the selected destination method cap.
- Isolated KYC gate test: a synthetic promoter's cumulative requests crossed KES 100,000; the second request was marked identity_check_required and held. Admin approval before identity verification was rejected. A synthetic verified review then allowed approval. Both synthetic withdrawals were failed/restored for test cleanup; test wallet returned to its pre-test balance. No payout was sent.
- Verified new identity review table has RLS enabled and no client/anon execute permission on its review RPC. Migration `20261130244000_promotion_withdrawal_identity_gate.sql` applied only to isolated test project `xzrxpegiptlqiwrnlvej`.
- Migration `20261130245000_promotion_withdrawal_provider_limits.sql` applied only to isolated test project. Fee quotes at the provider limits returned expected values; an M-Pesa amount above KES 150,000 was rejected.
- Current official Paystack support documentation says Transfers are available only to registered businesses. Paystack Kenya documentation supports M-Pesa customer wallets and domestic bank recipients. Do not enable live transfers until Nexora's registered-business eligibility, transfer permission, and Paystack account pricing are confirmed.
- Latest Super-App commit: `4eee390f799e2c58f9e24d769892e756c88d104a`. Latest Admin-App commit: `a8669d1654bf6290c343ddf39ba1a103f551f8c3`. CI/build results were not yet available at last inspection.
- Still pending: OTP verification for payout destination enrollment, secure Paystack recipient creation/storage, Paystack transfer initiation/approval/status webhook handling, provider float monitoring, full KYC document intake/review workflow, and end-to-end sandbox transfer tests. No production migration, live payout, merge or deployment.


- Added a latest-decision KYC enforcement migration. A later pending/rejected review now revokes a prior verified state; approval and dispatch check only the newest identity review record. Synthetic test confirmed an earlier verified decision did not override a later rejection, then a new verified decision allowed approval. The test withdrawal was failed/restored afterwards.
- Added Paystack provider limit checks based on current Kenya documentation: M-Pesa customer wallet max KES 150,000 and bank max KES 50,000,000. The user-facing request validator now allows up to the bank cap; SQL applies the method-specific limit.
- Latest identity gate migration: `20261130246000_promotion_withdrawal_latest_kyc_decision.sql`, applied only to isolated test project.
- Latest Super-App commit before this progress update: `fe14a5a3b5a6a304adf01c68297441b319f87a87`. Latest Admin-App commit: `a8669d1654bf6290c343ddf39ba1a103f551f8c3`; Admin CI run `46466669464` passed type-check and production build. Vercel check was still pending.

- Wallet withdrawal UI now includes the user's last 10 withdrawal requests with gross deduction, fee, net payout, status and hold reason. It refreshes the Nexora withdrawal balance/history and clears stale account data on sign-out/account switch. The UI explicitly states that destination enrollment/OTP is still pending and does not present legacy Creator Studio destinations as verified for Sponsored Pin rewards.
- Latest Super-App source commit: `6ea9747975efab83ae63e4cb06eb2c8f93993e9c`. No Super-App CI/build result was available from the connected GitHub status endpoint at last check. Admin-App CI and Vercel check passed on commit `a8669d1654bf6290c343ddf39ba1a103f551f8c3`.


## Africa's Talking provider selection
- User selected Africa's Talking for Kenya-first payout destination SMS verification.
- Added `src/lib/africas-talking.ts`: server-side form-encoded SMS adapter, Kenyan MSISDN normalization, sandbox/production endpoint selection, server-only API key handling, and provider acceptance checks for response codes 100/101/102.
- Added `src/lib/africas-talking.test.ts` covering Kenyan phone normalization, sandbox request shape and provider-level rejection.
- Added `docs/specs/2026-11-30-africas-talking-otp-setup.md` with environment-variable and sandbox setup instructions.
- This is only the SMS transport foundation; it is not yet exposed to the Wallet UI. Secure OTP hashing/storage, expiry, rate limits, attempt limits, destination activation, audit logging and end-to-end tests remain required.
- Africa's Talking sandbox username must be `sandbox`; sandbox tests use the simulator rather than delivering to an ordinary handset. Production SMS remains disabled pending explicit release approval.
- Latest provider transport commit: `5d6976bd42c6659746f458fa03c5b02f40682af0`. GitHub's connected CI status endpoint did not return a workflow run for this commit at the time of inspection; do not claim tests/build passed.
- No SMS credentials were added, no SMS was sent, no database migration was applied, and no production settings were changed.


## Africa's Talking OTP enrollment foundation (in progress)
- Added OTP table, server-side hashed-code workflow actions, Kenyan phone normalization, 5-minute expiry, five-attempt cap, 60-second resend cooldown, and verified M-Pesa destination creation RPC.
- OTP schema/RPC applied only to isolated test project `xzrxpegiptlqiwrnlvej`.
- Bank payout destination enrollment remains separate and is not enabled by this SMS workflow.
- Wallet UI integration, concurrency-safe rate limiting, sandbox simulator/delivery testing and full CI verification remain outstanding. No production migrations or SMS dispatch.


## OTP hardening milestone (in progress)
- Added atomic SECURITY DEFINER RPCs for OTP issuance, SMS provider status audit, and verification/attempt counting; authenticated and anon roles cannot execute them, service_role only.
- Database rate limits are transaction-locked per user+phone: 60-second resend cooldown, maximum 5 per hour and 10 per 24 hours.
- OTP verification uses a keyed HMAC hash, five-minute expiry, atomic maximum-five attempt handling, and creates the verified M-Pesa destination in the same transaction. Duplicate active phone numbers are rejected across users; same-owner repeats return the existing destination.
- SMS provider message ID/status code and accepted/failed state are recorded; failed sends are not eligible for OTP verification.
- Applied migrations `20261130248000_atomic_promotion_destination_otp.sql` and `20261130249000_promotion_destination_otp_daily_limit.sql` only to isolated test project `xzrxpegiptlqiwrnlvej`.
- Verified by read-only DB introspection that OTP RPC execution is denied to `authenticated` and granted to `service_role`.
- Remaining: add `NEXORA_OTP_HASH_SECRET` to Vercel Preview (server-only, >=32 chars), run CI/build, and complete sandbox simulator test. No production DB changes, live SMS, payouts, merge or deploy.
