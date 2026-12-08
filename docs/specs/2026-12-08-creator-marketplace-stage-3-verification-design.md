# Creator Marketplace Stage 3 — Automated verification and trust design

**Date:** 2026-12-08  
**Status:** Design baseline for implementation  
**Scope:** Provider-backed identity and business verification, automatic low-risk decisions, and exception-only Nexora Admin review. This document extends Stage 2; it does not enable the Marketplace feature flag or authorize payments.

## 1. Decisions

- Support legitimate business structures, not only incorporated companies.
- Use **Smile ID as the Kenya-first provider** for identity and applicable business checks, subject to commercial onboarding, exact product availability, and written confirmation of supported checks.
- Use **Sumsub as the international provider/fallback**, subject to account configuration, pricing, country/document coverage, and contract approval.
- Keep providers behind a Nexora-owned adapter contract so vendors can be added, replaced, or routed by country and check type without changing marketplace business logic.
- Keep Nexora Admin as the policy owner and exception-review surface. Routine low-risk provider PASS results are processed automatically; uncertain, incomplete, conflicting, unavailable, appealed, or high-risk cases are routed to review.
- Keep `creator_marketplace_enabled` OFF until verification, payment/escrow, dispute, payout, privacy, and operational safeguards have passed release checks.

## 2. Verification decisions are separate

Never collapse the following into one generic verified boolean:

1. **Person identity:** the named person is genuine and matches the submitted identity evidence.
2. **Age assurance:** the person meets the required age threshold (18+ for paid Marketplace participation and payouts).
3. **Business identity:** the declared business exists or the individual is a genuine trading/entrepreneurial operator under the applicable route.
4. **Representative authority:** the person is authorized to act for the business where the business is a separate legal entity.
5. **Marketplace eligibility:** the account meets Nexora's product, standing, contact, creator/brand, and campaign rules.
6. **Marketplace approval:** Nexora's policy engine has made an auditable decision to grant marketplace capabilities.
7. **Payment/payout readiness:** required identity, age, verified contact, payout destination, sanctions/risk, and account-standing checks are complete for the relevant money movement.

Passing one check must never imply that the others passed. A business approval must not automatically clear a creator's personal payout KYC.

## 3. Business-type routes

The onboarding flow asks for the business structure and country, then requests only evidence appropriate to that route.

| Business route | Evidence and checks | Decision notes |
| --- | --- | --- |
| Registered company / incorporated entity | Registry lookup or official registration evidence; legal name and registration number; status where available; representative identity and authority; ownership/control checks where required | Auto-approve only when registry and representative checks are conclusive and risk policy passes. |
| Sole proprietor / registered trade name | Owner identity; business/trade-name registration or relevant tax/trading evidence where available; name/ownership linkage | Do not require incorporation documents that this structure does not have. |
| Individual entrepreneur / freelancer | Owner identity and age; verified contact; business activity evidence appropriate to the declared service; public business presence, invoices/contracts or other permitted evidence when needed | A formal company registration is not mandatory. Weak or inconsistent evidence goes to review rather than automatic rejection. |
| Partnership / cooperative / other lawful structure | Applicable registration or governing evidence; authorized representative identity and authority; additional partner/beneficial-owner evidence only where required by policy/law | Route by jurisdiction and entity form. |
| Nonprofit / association | Applicable registration or recognition evidence; authorized representative and purpose | Separate policy profile; do not classify it as a company by default. |

**Important:** Evidence availability differs by jurisdiction. Do not treat an unavailable government database as a negative result. Use an approved alternative evidence route or send the case to review.

## 4. Provider routing

### Kenya-first: Smile ID

Use Smile ID for supported Kenyan identity and business checks where the contracted product and data source cover the exact requested check. Its published Kenya materials describe access to IPRS, eCitizen and BRS authorities, multiple Kenyan ID/document types and ID-number checks, biometric options, AML screening, and API/SDK integration. The exact enabled authority, document, product, and response fields must be verified during vendor onboarding; do not assume every check is available under every plan.

### International and fallback: Sumsub

Use Sumsub for countries, document types, or verification steps not covered by the active Smile ID configuration, and as an approved fallback during a Smile ID outage only when the same assurance level can be achieved. Sumsub documents identity verification across 220+ countries and territories and offers document, biometric, database-validation and screening methods; individual availability depends on configured verification levels and the contracted plan.

### Routing rules

- Route by subject country, business country, business structure, required assurance level, provider product availability, and current provider health.
- Do not silently downgrade assurance during fallback.
- A provider outage produces `pending_provider` / retry state, never an automatic PASS or FAIL.
- Persist the provider and product used for each check, with an immutable provider reference and policy version.
- Do not run the same check against two vendors unless a defined fallback or corroboration rule requires it.
- Provider selection, fallback, and recheck must be idempotent.

## 5. Nexora decision engine

Normalize provider responses into a small vendor-neutral result set:

- `verified`: conclusive positive result meeting the configured assurance threshold.
- `rejected`: conclusive negative result with an actionable, non-sensitive reason code.
- `review_required`: ambiguous, conflicting, low-confidence, or high-risk result.
- `pending`: provider has not completed the check.
- `provider_error`: timeout, outage, invalid response, or integration failure.

Decision policy:

| Normalized outcome | Nexora action |
| --- | --- |
| PASS + all required checks complete + low risk | Auto-approve the applicable capability and write a full audit event. |
| Definite FAIL | Deny the applicable capability; provide a safe reason and appeal/retry path. |
| Inconclusive, conflicting, low confidence, possible duplicate, or elevated risk | Queue for trained reviewer; do not grant capability meanwhile. |
| Pending/provider error | Retry with bounded backoff; preserve pending state and do not create duplicate applicants/jobs. |
| Appeal or provider reversal | Reopen the decision, preserve prior history, and apply revocation/hold rules if risk requires it. |

Thresholds are configurable and versioned. Do not hardcode vendor-specific confidence scores into product code. A score is meaningful only with provider documentation, calibration, and a documented decision threshold.

## 6. Architecture and data boundaries

Build a provider-neutral server-side verification service with these responsibilities:

1. Create a verification case from authenticated server context; derive the Nexora user/business identity from trusted records, not browser-supplied owner IDs.
2. Collect explicit, purpose-specific consent before transmitting personal data to a provider.
3. Create a provider applicant/check and store only the provider reference and minimal required metadata.
4. Receive provider webhooks on a server endpoint; verify signature against the raw body, enforce timestamp/replay checks, deduplicate by provider event ID, and acknowledge quickly.
5. Enqueue processing and normalize the provider result asynchronously.
6. Re-read authoritative provider/case state before making a decision; webhook payloads are event triggers, not the source of truth.
7. Apply policy and update capability-specific decisions in one transaction or through a transactional outbox.
8. Notify the applicant and update Nexora Admin's exception queue only when required.
9. Support retry, provider fallback, manual override, revocation, expiry, periodic re-screening, and appeal.

Use an event inbox / idempotency table with a unique key on provider + event ID. Track attempts and terminal failures; never rely on webhook ordering. Keep secrets in server-side Vercel/Supabase secrets only.

### Existing Nexora integration points to inspect and reuse

- Existing private KYC upload flow: `src/lib/kyc-r2.functions.ts`.
- Existing KYC record table: `kyc_verifications`.
- Existing Admin-owned brand approval record: `creator_marketplace_brand_approvals`.
- Existing authorization gate: `src/features/creator-marketplace/authorization.ts`.
- Existing marketplace server operations: `src/lib/creator-marketplace.functions.ts`.

The current KYC upload flow stores private R2 object keys and inserts a pending `kyc_verifications` record. Stage 3 must inspect its exact schema, RLS, Admin workflow, retention and deletion behavior before altering it. Do not send existing stored identity images to a provider automatically or re-purpose them without fresh, explicit consent and provider-specific secure upload requirements.

Keep `creator_marketplace_brand_approvals` as the authoritative marketplace capability decision unless an audited migration establishes a safer replacement. Extend its trusted server/Admin write path rather than creating a parallel client-writable approval flag. The Admin UI must show provider decision evidence as minimal reason codes and references, not raw identity documents by default.

## 7. Data minimization and privacy

- Prefer provider-hosted capture/SDK flows so raw ID images and selfies go directly to the provider.
- If a provider requires Nexora-hosted upload, use private storage, short-lived signed URLs, strict size/type checks, encryption, access logging, and short retention.
- Store only: subject reference, business type/country, provider and provider case ID, check types, normalized status, safe reason codes, timestamps, policy version, consent record, expiry/recheck date, and audit metadata.
- Avoid storing full ID numbers, raw provider payloads, biometrics, selfies, or document images in ordinary application tables/logs.
- Restrict raw provider payload access to a tightly scoped operational role with audited access and retention limits.
- Never log secrets, full identity numbers, document URLs, selfies, or raw webhook payloads.
- Define data-subject access, correction, objection, deletion, and retention workflows before production.
- Complete a privacy impact assessment and obtain qualified Kenya data-protection/legal review before processing at scale or transferring data across borders. Provider certification does not itself establish Nexora's compliance.

## 8. Scale and operations

Target a queue-based, horizontally scalable design rather than synchronous provider calls inside page requests.

- Idempotent case creation and webhook processing.
- Bounded exponential retries with jitter and a dead-letter/reconciliation path.
- Provider rate-limit and circuit-breaker handling.
- Per-country/provider routing and operational health monitoring.
- Backpressure so a large signup burst cannot overwhelm provider quotas or Nexora Admin.
- Daily reconciliation for cases with missing/failed webhooks.
- Metrics: submission-to-decision time, auto-decision rate, review rate, false-positive/appeal rate, provider errors, duplicate events, queue age, and revocation rate.
- Capacity and vendor pricing review before launch at projected peak volumes; one million users is a scale target, not a claim that provider quotas or costs are already secured.

## 9. Nexora Admin experience

Admin should handle exceptions, not every applicant:

- Exception queue filters: reason, country, provider, age of case, business structure, and SLA.
- Review screen shows the declared business route, verified checks, provider references, safe reason codes, and evidence access only when authorized.
- Actions: approve capability, reject with safe reason, request more evidence, suspend, revoke, reopen, or escalate.
- Every manual action requires reviewer identity, timestamp, reason, and before/after decision snapshot.
- Dual control for high-risk overrides and sensitive policy changes.
- Appeals are reviewed by a different reviewer where practical.
- Admin cannot edit provider raw result history; overrides append a new auditable decision.

## 10. Release gates

Do not enable the Marketplace flag until all are true:

- Provider contracts, pricing, data-processing terms, country/document coverage, and production credentials are confirmed.
- Individual and business verification routes are tested in sandbox and approved for production.
- Webhook signatures, replay protection, idempotency, retries, outage fallback, and reconciliation are tested.
- RLS, service-role boundaries, audit access, data deletion, retention, and consent flows are verified.
- Automatic PASS/FAIL/REVIEW decisions are tested against policy fixtures, including false-positive and appeal cases.
- Admin exception queue and manual override/revocation work end-to-end.
- Paid participation enforces 18+, verified phone/email, account standing, identity verification, payout destination, and applicable risk checks.
- Stage 3 payment authorization/holding, deliverable approval, dispute handling, fees, refunds, and Wallet payout safeguards are separately implemented and tested.
- Production build, tests, security checks, preview deployment, and post-deploy smoke tests pass.

## 11. Open vendor onboarding items

These are configuration/procurement dependencies, not code assumptions:

- Smile ID production account, API key/partner credentials, webhook signing configuration, enabled Kenya products, BRS/IPRS/eCitizen data-source permissions, pricing and DPA.
- Sumsub production account, App Token/Secret Key, configured levels, Kenya and target-country coverage, company verification package, webhook secret, pricing and DPA.
- Written confirmation of which business-entity types and representative/beneficial-owner checks are included in each provider product.
- Approved data-processing locations, subprocessors, retention and cross-border transfer terms.
