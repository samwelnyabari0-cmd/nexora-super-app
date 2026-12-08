# Creator Marketplace Stage 3 — Implementation plan

> Execute task-by-task. Keep the Marketplace feature flag OFF. Do not collect real identity documents or call production verification APIs until vendor credentials, contracts, consent, and privacy review are approved.

**Goal:** Deliver provider-backed identity and business verification with automatic low-risk decisions and an exception-only Nexora Admin review workflow, then implement the separate paid-campaign safeguards.

**Architecture:** Provider-neutral verification domain service; Smile ID Kenya-first adapter; Sumsub international/fallback adapter; signed asynchronous webhooks; idempotent event inbox and decision audit; capability-specific approval records; Nexora Admin exception queue. Preserve the existing private R2 KYC flow until its schema and lifecycle are audited.

## Global constraints

- Support registered companies, sole proprietors/trade names, individual entrepreneurs/freelancers, partnerships/cooperatives, nonprofits/associations, and other legitimate local structures.
- Do not require incorporation documents from structures that do not have them.
- Do not interpret unavailable registry coverage or provider outage as FAIL.
- Separate person identity, age assurance, business identity, representative authority, marketplace eligibility, marketplace approval, and payout readiness.
- Never treat Business account type, Paystack merchant verification, or one successful identity check as complete marketplace/payment approval.
- Use server-only credentials. No provider secret in VITE/client code, repository, logs, or chat.
- Keep raw identity data out of ordinary app tables and client-facing Admin surfaces.
- Keep `creator_marketplace_enabled` OFF until all Stage 3 release gates pass.
- Do not reuse Boost payment/escrow code.

---

### Task 1 — Audit existing KYC and Admin approval contracts

**Files to inspect:**
- `src/lib/kyc-r2.functions.ts`
- `src/features/creator-marketplace/authorization.ts`
- `src/lib/creator-marketplace.functions.ts`
- migrations defining `kyc_verifications` and `creator_marketplace_brand_approvals`
- `nexora-admin` pages/actions that read and write `creator_marketplace_brand_approvals`
- existing account age, verified email/phone, age assurance, account-standing, payout-destination, and R2 deletion/retention logic.

- [ ] Inspect the exact table definitions, indexes, constraints, grants, RLS policies, triggers, and Admin service-role call paths.
- [ ] Confirm whether Admin has one authoritative approval row per business, how revocation is represented, and whether the UI currently supports appeals/review notes.
- [ ] Map existing identity verification states and identify fields that can safely be reused versus fields that need a new normalized case model.
- [ ] Verify private R2 object deletion, signed-read access, retention, and whether any current KYC upload UX promises human review.
- [ ] Write a data-flow diagram and a migration map. Stop if any table ownership or RLS boundary is unclear; do not add a parallel approval table.

**Acceptance:** A documented, source-backed map of current KYC and Admin contracts with no schema changes.

### Task 2 — Add the provider-neutral verification domain model

**Proposed files:**
- `src/features/verification/types.ts`
- `src/features/verification/policy.ts`
- `src/features/verification/policy.test.ts`
- `src/features/verification/provider.ts`
- additive Supabase migration for verification cases, checks, provider events, consent records, decision audit, and exception queue metadata.

- [ ] Define typed subject, country, business structure, check type, normalized result, capability, and safe reason-code enums.
- [ ] Define a provider adapter interface for create-case, start-check, fetch-authoritative-result, cancel/reopen, and webhook verification/normalization.
- [ ] Define deterministic policy evaluation for PASS, FAIL, REVIEW, PENDING, and PROVIDER_ERROR.
- [ ] Make policy version explicit and persist the version with every decision.
- [ ] Store minimal provider references and normalized results; avoid full document numbers, biometrics, raw webhook bodies, and ID images.
- [ ] Add database constraints, indexes, unique idempotency keys, RLS, grants, and append-only audit behavior.
- [ ] Keep provider payloads in a separately restricted, short-retention store only if contractually necessary.

**Tests:** all supported business routes; missing/unavailable registry; mismatched representative; duplicate identity signal; low confidence; sanctions/PEP alert; provider outage; duplicate event; out-of-order event; appeal; revocation; expired check; feature flag OFF.

### Task 3 — Implement Smile ID adapter (Kenya)

- [ ] Confirm production/sandbox access, supported products, BRS/IPRS/eCitizen authority coverage, ID types, business verification, webhook signing, pricing, and DPA with Smile ID.
- [ ] Implement server-side adapter using official current Smile ID API/SDK documentation only.
- [ ] Use provider-hosted or approved SDK capture where possible; do not route identity images through the existing R2 bucket unless the provider contract requires it and privacy/security review approves it.
- [ ] Map only documented provider outcomes to normalized states; unknown statuses become REVIEW or PROVIDER_ERROR, never PASS.
- [ ] Add contract tests with redacted fixtures and sandbox tests.
- [ ] Store credentials in server-side Vercel/Supabase secrets and verify no secret appears in client bundles or logs.

**Acceptance:** Sandbox tests prove create, submit, signed callback, result retrieval, duplicate delivery, timeout, and retry behavior for each enabled Kenya route.

### Task 4 — Implement Sumsub adapter and safe fallback

- [ ] Confirm contracted countries, supported Kenya documents, company verification, Non-Doc availability, verification levels, biometric/AML options, webhook signature, pricing, and DPA.
- [ ] Implement Sumsub adapter against official current API documentation.
- [ ] Add routing that selects Sumsub only where Smile ID lacks the required supported product or an approved fallback policy explicitly applies.
- [ ] Preserve equivalent assurance level; no silent downgrade.
- [ ] Add fallback tests for provider outage, country coverage gaps, unsupported business type, and inconsistent provider decisions.
- [ ] Ensure a second provider is not called repeatedly for the same case without a persisted routing decision.

**Acceptance:** Sandbox tests prove full lifecycle, webhook authenticity, retries, routing, and fallback with no duplicate approval.

### Task 5 — Webhook inbox, asynchronous processing, and policy decisions

- [ ] Add public server webhook endpoints with raw-body signature verification, timestamp tolerance, replay protection, and strict payload-size limits.
- [ ] Persist provider + event ID under a unique constraint before acknowledging; duplicates return success without repeating side effects.
- [ ] Enqueue asynchronous work and respond quickly; never perform a long provider workflow in the webhook request.
- [ ] Re-fetch authoritative provider status before final decision.
- [ ] Apply decisions transactionally or with an outbox; audit every state transition.
- [ ] Add bounded exponential retry with jitter, dead-letter handling, manual replay, and periodic provider reconciliation.
- [ ] Add provider circuit breakers, per-country routing, rate-limit handling, and queue backpressure.
- [ ] Auto-approve only conclusive low-risk PASS cases where all required checks pass; send uncertainty, conflicts, possible duplicates, high-risk alerts, appeals, and provider errors to review/pending.
- [ ] Ensure a provider outage cannot approve or reject an applicant.

**Acceptance:** integration tests prove at-least-once webhook delivery is safe, event ordering does not corrupt state, and no capability is granted on pending/error/review states.

### Task 6 — Business structure onboarding and applicant experience

- [ ] Add country and business-structure selection with localized evidence requirements.
- [ ] Add registered entity, sole proprietor/trade name, individual entrepreneur, partnership/cooperative, nonprofit/association, and other-structure routes.
- [ ] Ask only for evidence appropriate to the selected structure.
- [ ] Show why a check is required, what data is shared, provider name, purpose, retention summary, and consent before submission.
- [ ] Provide clear pending, verified, needs-more-information, rejected, retry, and appeal states.
- [ ] Do not show internal risk scores or sensitive provider details.
- [ ] Support data correction, consent withdrawal where applicable, and deletion/retention requests.
- [ ] Keep personal identity and brand/entity checks as separate linked cases.

**Acceptance:** users can complete each business route without incorporation-only assumptions, and no client can forge status or ownership.

### Task 7 — Nexora Admin exception queue

**Repository:** `samwelnyabari0-cmd/nexora-admin`

- [ ] Extend existing approval UI and authoritative write path; do not introduce a second client-writable source of truth.
- [ ] Show queue reason, business route, country, completed checks, provider references, timestamps, and safe reason codes.
- [ ] Restrict evidence access to authorized reviewers with audit logging.
- [ ] Add request-evidence, approve, reject, suspend, revoke, reopen, appeal, and escalate actions.
- [ ] Require reason for manual decisions; append reviewer identity, timestamp, policy version, and before/after state.
- [ ] Add separation of duties for sensitive overrides and policy changes.
- [ ] Keep ordinary provider PASS cases out of the manual queue.
- [ ] Add queue SLA, aging, volume, and exception-rate monitoring.

**Acceptance:** one provider PASS completes the eligible automatic path; only exception cases require a human; every override/revocation is traceable.

### Task 8 — Paid Marketplace safeguards (separate from business approval)

- [ ] Enforce 18+ age assurance, verified email and phone, completed individual identity verification, account standing, and verified payout destination before paid participation/payout.
- [ ] Implement campaign budget authorization and funds holding/escrow with explicit states and reconciliation; do not reuse Boost escrow.
- [ ] Implement deliverable submission, brand acceptance/rejection, revision limits, and timeouts.
- [ ] Implement disputes, evidence, deadlines, reviewer actions, refunds, chargebacks, and payout holds.
- [ ] Calculate ecosystem fees using existing tiers: Starter 15%, Catalyst 12%, Pro 8%, VIP 5%; persist the tier/rate snapshot at transaction time.
- [ ] Settle creator earnings to Nexora Wallet only after the campaign release conditions pass.
- [ ] Make every payment and payout operation idempotent and reconciled with Paystack; never trust client payment state.

**Acceptance:** financial invariants and adversarial tests pass before enabling paid campaign flows.

### Task 9 — Privacy, security, and release verification

- [ ] Complete a Kenya Data Protection Act / ODPC-oriented privacy impact assessment with qualified counsel, including provider DPA, subprocessor, retention, data location, cross-border transfer, data-subject rights, and breach response.
- [ ] Verify RLS, service-role boundaries, webhook signature/replay protections, secrets, logs, evidence access, deletion, and retention.
- [ ] Run unit, integration, RLS, webhook, provider sandbox, payment reconciliation, and failure-injection tests.
- [ ] Run lint, typecheck, production build, CI, preview deployment, and post-deploy smoke tests.
- [ ] Verify marketplace flag remains OFF.
- [ ] Document vendor quotas, rate limits, pricing, support escalation, and projected capacity for one-million-user scale.
- [ ] Enable the flag only after explicit release approval and all gates are satisfied.

---

## Provider documentation references

- Smile ID Kenya: https://smile.id/countries/kenya
- Smile ID developer documentation: https://docs.usesmileid.com/
- Sumsub identity verification: https://docs.sumsub.com/docs/identity-verification
- Sumsub supported countries/documents: https://docs.sumsub.com/docs/supported-documents-and-countries
- Sumsub verification flow: https://docs.sumsub.com/docs/how-id-verification-works

Provider marketing coverage is not a substitute for written confirmation of the exact contracted product, country, document, business structure, and data-source availability.


---

## Task 1 audit findings — 2026-12-08

**Status: partially complete; no database or production changes made.**

### Confirmed production database contracts

- `kyc_verifications` currently contains only `id`, `user_id`, `document_type`, `category`, `front_path`, `back_path`, `status`, and `created_at`. It has no provider, provider-case, consent, policy-version, normalized decision, expiry, or audit-event fields.
- The existing `src/lib/kyc-r2.functions.ts` uploads front/back images to private Cloudflare R2 paths and inserts a `pending` row after server-side object metadata checks.
- KYC RLS currently allows a user to insert/select their own rows, with a restrictive suspended-account policy. Provider decisions must therefore be written only by a trusted server path; clients must not be allowed to set provider outcomes.
- `creator_marketplace_brand_approvals` is a single authoritative row per `business_id`, with `pending/approved/rejected/revoked` status, private review note, reviewer identity/timestamp, approval identity/timestamp, revocation timestamp, and update timestamp.
- The brand approval table has RLS enabled, no client-facing policies, and table grants for `service_role` only. Preserve this boundary.
- Production `creator_marketplace_enabled` is currently `false`; leave it OFF.

### Confirmed Nexora Admin behavior

- `GET /api/admin/marketplace-brand-approvals` currently fetches up to 500 Business profiles, then joins approval and merchant context.
- The current Admin queue displays all Business profiles, including not-submitted and already-approved accounts; it is not yet an exception-only queue.
- `POST /api/admin/marketplace-brand-approvals` requires Super Admin auth, validates the business profile, and writes the approval row using the Admin service-role client. Current decisions are manual approve/reject/revoke.
- Merchant verification is displayed as context only and is explicitly not treated as marketplace approval.
- This is a sound trusted write boundary to extend, but the 500-profile fetch and all-business queue must be replaced with indexed, cursor-paginated exception queries before large-scale rollout.

### Remaining Task 1 checks

- [ ] Inspect the complete R2 signed-read/delete lifecycle, object retention, and data-subject deletion path.
- [ ] Inspect current age assurance, verified phone/email, account-standing, payout-destination and individual KYC review flows.
- [ ] Confirm the Admin audit-log mechanism and whether marketplace decision changes are already written to it.
- [ ] Map the production schema migration history to the repository migration files before adding any schema migration; avoid timestamp/version drift.

**No identity documents were read or downloaded during this audit. No personal identity values were queried.**


### Migration-history caution

The live Supabase migration history reports Marketplace migrations at `20261208102326` (setup foundation), `20261208105833` (brand approvals), `20261208110503` (campaign workflows), and `20261208111958` (creator discovery). The repository copy inspected for campaign workflows is named `20261208150000_creator_marketplace_campaign_workflows.sql`. This timestamp/name mismatch must be reconciled against the full repository migration directory and deployed migration ledger before any Stage 3 DDL is authored or applied. Do not re-run or rename already-applied production migrations.
