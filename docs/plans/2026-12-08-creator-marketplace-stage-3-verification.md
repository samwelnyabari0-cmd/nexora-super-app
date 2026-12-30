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


## Task 1 audit update — 2026-12-08 (second pass)

### KYC storage and lifecycle findings

- The current R2 helper exposes only upload-URL creation and upload completion. The inspected src/lib/kyc-r2.functions.ts contains no signed-read, object-delete, retention, or data-subject deletion operation. The full application-wide deletion lifecycle still needs a repository-wide trace before any claim that KYC objects are purged.
- Production kyc_verifications remains a minimal metadata table. Its RLS policies allow users to insert and select their own rows, plus the suspended-account restriction. Do not let clients write normalized provider decisions or review outcomes when adding provider-backed checks.
- Production Storage also has a kyc-documents bucket with own-folder INSERT and SELECT policies; the inspected policy set has no corresponding user DELETE policy. This is distinct from the Cloudflare R2 path used by the current helper and must not be assumed to be the same storage lifecycle.
- No identity objects or document contents were accessed. The next audit must map every front_path/back_path reference, bucket usage, account deletion handler, R2 lifecycle rule, and any administrative evidence reader before changing retention or deletion behavior.

### Age, contact, standing, and payout checks

- The current account-health model explicitly treats age assurance as a separate age_safety area and reports it as not_verified until a dedicated age-assurance process exists. The evaluate_account_health function does not verify a person's age.
- The account-health contact signal is true when either email or phone is confirmed. That is suitable only as a general contact signal; it does not satisfy the paid Marketplace rule requiring both verified email and verified phone.
- The creator Marketplace page presents email verification, phone verification, KYC, payout method/Wallet, age 18+, and account-standing as separate prerequisites. Preserve the separate server-side checks; do not infer them from the UI.
- creator_payout_destinations stores encrypted account data, a masked last-four value, is_verified, verification timestamps, and provider-validation metadata. A separate creator_payout_destination_reviews table records reviewer, decision, note, and ownership confirmation. Payout readiness must consume the authoritative verified destination state and must not be inferred from a submitted destination alone.
- The inspected Paystack creator monetization initializer checks the creator application status and the existence of a kyc_verifications row with status='verified'. It does not, in that inspected path, enforce the full Stage 3 combination of age 18+, both contact confirmations, current account standing, business/representative checks, verified payout destination, and Marketplace approval. This existing monetization flow is not a substitute for the new Marketplace policy gate.

### Admin audit and approval findings

- Nexora Admin has a central audit-log reader that reads platform_admin_audit_logs and moderation_audit_logs and merges up to 500 rows from each source. The endpoint itself is bounded but currently uses fixed limits rather than cursor pagination.
- The inspected POST /api/admin/marketplace-brand-approvals writes the authoritative approval row through the service-role client and records reviewer fields on that row. It does not insert a corresponding platform_admin_audit_logs event in the inspected handler. Marketplace approve/reject/revoke actions therefore need an explicit append-only audit event as part of the future Admin write transaction or a database-side audited function/trigger.
- The Admin queue still requests up to 500 Business profiles and displays all statuses. It must become a server-paginated exception queue before scale; do not simply raise the 500-row limit.

### Migration-history reconciliation status

- The production migration ledger and repository filenames have matching Marketplace migration names, but their numeric timestamp prefixes differ: production ledger versions are 20261208102326, 20261208105833, 20261208110503, and 20261208111958; repository files use 20261208110000, 20261208120000, 20261208150000, and 20261208160000 respectively.
- This is a verified timestamp/version drift, not a reason to re-run the migrations. Before authoring Stage 3 DDL, establish which exact SQL content was applied for each ledger entry (compare deployed schema/function definitions and repository migration content), then record a safe forward-only migration naming convention. Never rename or replay applied production migrations.

### Task 1 status after second pass

- [x] Confirmed current KYC table columns and user-facing RLS boundaries.
- [x] Inspected current R2 helper: upload only; read/delete/retention not implemented in that helper.
- [x] Inspected account-health age/contact semantics and payout destination data model.
- [x] Inspected Admin audit reader and Marketplace approval write handler; identified missing explicit Marketplace audit event.
- [x] Compared production Marketplace migration ledger names/versions with repository filenames; timestamp drift confirmed.
- [x] Complete repository-wide KYC object deletion/retention trace and identify the Admin evidence reader.
- [ ] Compare exact applied Marketplace SQL definitions with repository migration files before writing new DDL.

No production schema, storage policy, feature flag, provider configuration, or application code was changed in this second audit pass.


## Task 1 audit update — account deletion and age data trace

- The deployed delete-account Edge Function recursively lists and deletes the user's files from Supabase Storage buckets, including kyc-documents, before deleting the Auth user. It does not call the Cloudflare R2 API or enumerate/delete the R2 keys created by src/lib/kyc-r2.functions.ts. Those R2 keys are namespaced as user UUID / random UUID / front|back filename. Unless a separate verified R2 lifecycle/deletion mechanism exists outside the inspected repository, account deletion can leave KYC document objects in R2 after the database/Auth account is removed. This is a privacy and retention blocker that must be resolved before provider integration or Marketplace launch.
- The account-deletion function deletes the Supabase Storage kyc-documents bucket content, but the current R2 helper stores its objects in a separate Cloudflare bucket. Do not treat the Supabase Storage cleanup as R2 cleanup.
- A production schema query found no birth_date, date_of_birth, age, or DOB-like columns on profiles. The existing age_safety account-health status is therefore not an age check; Stage 3 needs a provider-backed or otherwise approved age-assurance result with explicit freshness/expiry and policy semantics, not a client-entered profile date.
- No age or identity values were read. The finding is based only on schema metadata and the account-deletion function source.

**Historical release blocker — superseded by the 2026-12-30 runtime verification below:** at the time of this audit, the deployed account-deletion function had not yet been confirmed to remove Cloudflare R2 objects. Do not use this historical statement as the current system status.


## Task 1 audit update — 2026-12-30 (deployed R2 lifecycle verification)

The earlier R2 deletion blocker is now superseded by the currently deployed Edge Function implementations. This verification was read-only; no identity documents or personal identity values were accessed.

### Account deletion

- The live `delete-account` Edge Function is ACTIVE at version 37.
- Its current source defines `deleteOwnedR2Objects(user.id)`, lists objects under the exact authenticated user's `<user-uuid>/` prefix with continuation-token pagination, deletes in bounded batches, and checks per-object deletion errors.
- It calls this R2 cleanup before deleting the Auth user. A cleanup failure aborts account deletion, preserving the account so the user can retry rather than silently orphaning private KYC documents.
- The same function separately removes user-owned Supabase Storage objects from the configured buckets.

### Scheduled document retention

- The `kyc-document-retention` Edge Function is ACTIVE at version 2.
- Active `pg_cron` job 13 invokes it hourly at minute 15 (`15 * * * *`).
- The worker selects due `kyc_verifications` rows, deletes their R2 front/back objects, clears stored object paths, records successful deletion timestamps, and retries failed rows on subsequent runs.
- The worker also reconciles unreferenced uploads matching the exact KYC object-key format after a 24-hour grace period.
- The Vault contains the scheduled-worker secret name and the cron job references it without exposing its value.
- The latest six observed HTTP responses for this worker returned HTTP 200 with `success: true`, zero deletion failures, and zero documents/orphan objects deleted. This proves the scheduled worker and its configured R2 access are responding successfully; it does **not** prove a real account-deletion request or a non-empty due-document deletion has been exercised.

### Remaining verification boundary

- [x] Confirm deployed account deletion includes user-prefix R2 cleanup before Auth deletion.
- [x] Confirm an active hourly retention job and successful worker HTTP responses.
- [x] Confirm retry metadata and orphan reconciliation are present in the deployed worker.
- [ ] Exercise account deletion and due-document retention end-to-end using synthetic KYC objects in an isolated staging project; do not use production identity documents for this test.
- [ ] Document and verify the user-facing retention/deletion SLA, including legal holds and any applicable record-retention exceptions.

No production schema, storage policy, provider configuration, Marketplace feature flag, or user account was changed during this audit.


## Task 1 audit correction — Admin brand approvals (2026-12-30)

A fresh read of the current `nexora-admin/main` source supersedes two older findings in the 2026-12-08 audit notes above:

- `GET /api/admin/marketplace-brand-approvals` now uses server-side pagination, defaults to 25 records, caps page size at 50, and supports separate exception and approved views. The old observation that this queue loaded up to 500 profiles is historical and is no longer the current implementation.
- `POST /api/admin/marketplace-brand-approvals` now appends a `platform_admin_audit_logs` event with actor, action, category, target, previous status, new status, and request ID. The earlier statement that the handler did not write a platform audit event is historical and is no longer current.

### Remaining audit-integrity concern

The current handler first upserts the approval row and then inserts the platform audit event as a separate request. If the audit insert fails, the business decision has already been saved and the API returns an error explaining that the audit event failed. This is visible to the operator but is not atomic. Before paid Marketplace activation, move the state transition and audit append into one database transaction (for example, a narrowly scoped audited RPC), with an idempotency/request key and regression tests. Do not add a new production migration until the existing migration-ledger timestamp drift is reconciled against the exact applied SQL.

The current Super Admin role gate and page-level pagination are present. The UI confirmation prompt is being replaced with an Aurora Glass confirmation dialog in the separate Nexora Admin repository.

No production data or schema was changed for this correction.


## Task 2 readiness snapshot — paid creator campaign escrow (2026-12-30)

A read-only inventory of the live production schema confirms that the Marketplace switch remains OFF (`nexora_feature_flags.creator_marketplace_enabled = false`). No rows or customer financial records were read.

### What exists

- Stage 2 `creator_marketplace_campaigns`, `creator_marketplace_applications`, and `creator_marketplace_invitations` tables are present.
- A legacy `campaign_deliverables` table exists with campaign/creator references, agreed amount, Nexora fee, creator payout, post reference, and a simple submission status.
- Generic creator payout infrastructure exists: `creator_payouts`, `creator_payout_jobs`, and `creator_payout_provider_events`. The payout job model has retry/locking/idempotency fields and provider conversation references.
- The payout tables have owner-read RLS policies. The deliverables table has RLS enabled but the current policy inventory returned no policies for it; do not assume authenticated access is intended.

### What is not yet verified as implemented for Marketplace

- No dedicated Creator Marketplace escrow/held-funds ledger table was found in the live schema inventory.
- No dedicated marketplace deliverable review/approval, revision cycle, dispute, refund, or escrow-release RPC was found in the public function inventory.
- The generic payout queue is not proof of escrow funding or campaign settlement. Do not attach it to a marketplace deliverable until the funding source, hold accounting, release rules, dispute handling, idempotency and audit trail are defined.
- `campaign_deliverables` is a legacy-shaped table with nullable campaign/creator/post references and only a basic submission status. Its existence alone is not a production-ready paid-campaign workflow.

### Safe next implementation order

1. Reconcile the production migration ledger timestamps against the exact SQL already applied. This is a hard prerequisite for new Stage 3 DDL.
2. Design an append-only double-entry campaign-funds ledger and transactional state machine for funded, submitted, revision-requested, approved, disputed, refunded, released and settled states. Keep the marketplace funds ledger separate from Sponsored Pins.
3. Add server-only funding confirmation from a verified payment callback; use idempotency keys and immutable provider references. Do not trigger real transfers in development or preview.
4. Add brand deliverable review, revision limits/deadlines, creator response, dispute escalation and admin case resolution with atomic audit events.
5. Connect approved releases to the existing payout queue only after destination verification, funds reconciliation, fee calculation and duplicate-settlement protections are proven.
6. Keep Marketplace disabled until isolated end-to-end tests, security review, provider readiness and legal/operational review pass.

No DDL, RLS changes, provider calls, payment operations, payouts, feature-flag changes, or production data writes were performed during this readiness check.
