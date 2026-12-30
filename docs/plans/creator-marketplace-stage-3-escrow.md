# Creator Marketplace Stage 3 — escrow and deliverables blueprint

Status: design and implementation contract only. No production schema, feature flag, payment provider, payout, or customer data changes are authorized by this document.

## 1. Current verified baseline

- The Marketplace feature flag is OFF.
- Stage 2 campaign, application, invitation, and brand-approval foundations exist.
- The legacy `campaign_deliverables` table is nullable/legacy-shaped and has only a simple submission status. Its existence does not constitute a complete paid-campaign workflow.
- Generic creator payout jobs and provider-event infrastructure exist. They are not an escrow ledger and must not be used to represent held campaign funds.
- The current Admin brand-approval endpoint writes its approval row and platform audit event in separate operations. A failure in the second operation can leave a saved decision without its corresponding audit record.
- Production migration history currently reports 258 versions. The repository has 238 migration files but only 227 unique 14-digit filename prefixes (9 prefixes are duplicated). A read-only name comparison matched 194 remote migration names to local files: only 50 had the exact same version and name, while 144 had the same name under a different timestamp. A further 64 remote migration names had no matching local filename. These counts identify a real ledger/file-history divergence; they do not prove which SQL was actually applied. This is a reconciliation blocker, not permission to run migration repair.

## 2. Non-negotiable financial invariants

1. **No client-authored funding.** A browser redirect, client callback, uploaded receipt, or UI status must never mark a campaign funded.
2. **Verified provider evidence only.** Funding is posted only after server-side verification of the provider event/signature and the provider's canonical transaction status, amount, currency, recipient/account, and reference.
3. **Idempotent ingestion.** A provider event/reference can be applied once. Replays return the original result; mismatched replays are quarantined for review.
4. **Append-only accounting.** Posted journal entries and their lines are immutable. Corrections use compensating entries; never update or delete posted amounts.
5. **Balanced journals.** Every posted journal balances debits and credits within one currency. Never net KES against USD.
6. **No negative held balance.** Release/refund operations lock the campaign-funds aggregate and prove sufficient available held funds in the same transaction that posts the journal and state transition.
7. **No double settlement.** Every release/refund has a stable idempotency key and unique source reference. A payout job is created only from a committed release instruction.
8. **No implicit release.** Submission is not approval. Approval, dispute resolution, refund, and release are separate explicit transitions.
9. **Separate products, separate ledgers.** Creator Marketplace campaign escrow must not reuse or merge with Sponsored Pins promotion-wallet accounting.
10. **Marketplace stays OFF** until security, provider, operational, legal, and isolated end-to-end gates are all signed off.

## 3. Proposed bounded data model

Keep financial tables and privileged routines in a non-exposed schema (for example, `marketplace_private`). Do not expose ledger tables through the public Data API.

### Campaign contract

A paid engagement contract is created only after a brand accepts a creator application or invitation. It snapshots immutable commercial terms:

- campaign, brand, creator, accepted application/invitation references;
- agreed gross amount and ISO currency (KES or USD);
- Nexora fee amount/rate and creator net amount, calculated and stored server-side;
- deliverable specification, due date, allowed revision count, response/dispute deadlines;
- acceptance criteria and a versioned terms digest;
- created/accepted/funded timestamps and actor references.

Enforce `gross = platform_fee + creator_net` in one currency using integer minor units (not floating point). Terms that affect money become immutable after funding; amendments require an explicit, separately audited contract amendment and must not rewrite prior ledger entries.

### Journal and accounts

Use a dedicated double-entry journal with:

- one journal header per business event, currency, immutable event key, source type/reference, actor/system origin, and posting timestamp;
- journal lines with account, debit minor units, credit minor units, currency, and campaign/contract reference;
- account definitions for provider clearing, campaign funds held, platform fee earned, creator payable, refund payable/provider clearing, and any approved adjustment/suspense account;
- database-enforced nonnegative line amounts, exactly one of debit/credit per line, and balanced posted journal totals;
- unique constraints on provider event IDs, canonical provider transaction references, and business idempotency keys.

A posted journal is never edited. A failed or reversed business event is represented by a compensating journal linked to the original.

### Deliverables and review

Use one deliverable record per contracted deliverable, with immutable contract linkage, revision counter, current submission pointer, due date, and state. Store submission evidence as private object paths plus content hashes and timestamps; do not copy public media URLs into the ledger.

Keep a separate append-only transition/audit history containing actor, prior state, next state, reason code, reviewer note, evidence references, request/idempotency key, and timestamp.

## 4. State machine

Allowed states:

- `awaiting_funding`
- `funded`
- `in_progress`
- `submitted`
- `revision_requested`
- `approved`
- `disputed`
- `refund_pending`
- `refunded`
- `release_pending`
- `released`
- `settled`
- `cancelled`

Allowed transition contract:

| From | To | Required authority/evidence |
|---|---|---|
| awaiting_funding | funded | Verified, amount/currency-matched provider event; one atomic journal post |
| funded | in_progress | Contract start or creator acknowledgement |
| in_progress | submitted | Creator/authorized collaborator; private evidence and timestamp |
| submitted | revision_requested | Brand reviewer; reason and revision count below contract limit |
| submitted | approved | Brand reviewer; explicit acceptance record |
| revision_requested | submitted | Creator; new immutable submission version |
| submitted / revision_requested | disputed | Either party before the applicable deadline; reason and evidence |
| awaiting_funding | cancelled | Brand/creator cancellation under the pre-funding contract rules; no funds were received |
| funded / in_progress / approved | refund_pending | Contract cancellation or approved refund decision; calculate refundable amount and post the refund instruction atomically |
| disputed | approved / refund_pending / release_pending | Authorized Admin case decision with evidence and atomic audit; a refund must pass through the provider refund workflow |
| approved | release_pending | Server proves held funds and fee/net split; atomic journal and payout instruction |
| release_pending | released | Verified provider payout success, or explicitly defined manual settlement evidence |
| released | settled | Reconciliation confirms final provider settlement and ledger totals |
| refund_pending | refunded | Verified provider refund result and compensating/settlement journal |

Reject all other transitions. A timeout must not silently convert a disputed or unreviewed submission into approval. A contract is not marked refunded until the verified provider refund outcome is recorded. Any automatic acceptance rule must be explicit in the signed contract and separately reviewed before implementation.

## 5. Transaction boundaries and server APIs

Implement narrow transactional database routines, not multi-request client orchestration:

- `record_verified_campaign_funding`: accepts only trusted server/provider-event identity; locks contract; validates amount/currency/reference; records idempotency; posts balanced journal; transitions to funded.
- `submit_campaign_deliverable`: validates participant, active contract, deadline, and private evidence metadata; appends submission and transition.
- `review_campaign_deliverable`: validates brand authority, state, reason/note, revision ceiling; atomically appends decision and audit event.
- `open_campaign_dispute`: validates party, deadline, evidence and state; freezes release eligibility.
- `resolve_campaign_dispute`: Super Admin-only case decision; atomically records case resolution, state transition, journal instruction, and platform audit event.
- `request_campaign_release` / `request_campaign_refund`: lock and reconcile held funds; post one idempotent journal; create a durable outbox instruction. These routines do not call a payment provider inside a database transaction.
- `confirm_campaign_provider_outcome`: server-only verified provider event handler; idempotently finalizes release/refund and links provider references.

The provider worker consumes a transactional outbox after commit. It must use provider idempotency where supported, retain immutable provider references, retry safely, and route ambiguous outcomes to manual reconciliation rather than issuing a second transfer.

For any privileged routine, use a non-exposed schema, the narrowest possible execute grants, explicit caller/role checks, a fixed search path, and security review. Do not create a broadly executable `SECURITY DEFINER` function in `public`.

## 6. Admin case handling

Nexora Admin needs a dedicated Marketplace case queue with:

- campaign/contract and party context, amount/currency, current held/released/refunded totals;
- immutable submission versions and evidence metadata;
- complete transition and provider-event history;
- dispute reason, deadlines, reviewer notes, and resolution reason codes;
- explicit approve/release, partial release, refund, partial refund, or request-more-evidence decisions only where contract and law permit;
- a high-impact Aurora Glass confirmation dialog for financial decisions;
- server-side Super Admin authorization and a transaction that commits decision + state transition + audit event together.

Never allow the UI to write ledger rows or directly mark a provider payment as successful.

## 7. Payout integration boundary

Only after a committed release instruction may the existing generic creator payout queue be considered. Before enqueueing, verify:

- the creator's payout destination is approved and still valid;
- the campaign held balance covers the exact creator net amount;
- the platform fee and any adjustments reconcile to the original funded gross amount;
- the release instruction is unique and idempotent;
- no open dispute, refund, or prior release exists.

The payout queue's retry/locking mechanics are useful infrastructure, but do not make it an escrow system. Keep campaign journal references linked to payout jobs and provider events for reconciliation.

## 8. Required tests before enabling Marketplace

### Accounting and idempotency
- balanced journal accepted; unbalanced journal rejected;
- zero/negative/mixed-currency lines rejected;
- duplicate webhook and duplicate release/refund requests do not post twice;
- same idempotency key with changed amount/currency/reference is rejected and alerted;
- concurrent release/refund attempts cannot overdraw held funds;
- reversal is compensating and preserves original journal.

### Authorization and privacy
- creator cannot review own submission as brand;
- brand cannot access another brand's contract or evidence;
- non-participant cannot read submissions or disputes;
- ordinary authenticated users cannot read or mutate ledger, provider inbox, or outbox;
- only server/provider role can confirm funding/payout/refund outcomes;
- only authorized Admin can resolve disputes or approve manual exceptions;
- storage paths remain private and signed URLs are short-lived.

### Workflow
- every allowed state transition succeeds with required evidence;
- every disallowed transition fails without partial writes;
- revision ceilings and due dates are enforced server-side;
- disputed contracts cannot release funds;
- audit failure rolls back the underlying business decision;
- provider timeout/ambiguous outcome does not create duplicate transfer.

### Operational reconciliation
- provider clearing, held funds, platform fee, creator payable, refunds and payout jobs reconcile per currency;
- aged pending funding/release/refund items alert operators;
- daily reconciliation report identifies unmatched provider events and ledger/outbox divergence;
- manual adjustments require dual control, reason code, evidence, and compensating journal.

## 9. Migration-history reconciliation gate

Before creating any Stage 3 migration:

1. Export the full remote migration history and the complete local migration directory.
2. For every remote version, map it to the exact local SQL that produced the applied schema; compare normalized SQL or recorded checksums, not filenames alone.
3. Identify remote-only versions, local-only versions, duplicate local timestamp prefixes, renamed files, and migrations applied outside the tracked directory.
4. Inspect the original deployment/CI records and migration application evidence for each discrepancy.
5. Prepare a reviewed reconciliation plan that preserves the remote ledger and does not re-run already-applied DDL.
6. Only after an explicit, reviewed mapping is complete, create the new migration using the supported Supabase CLI workflow and validate against an isolated preview database.

Do not run `migration repair`, `db reset`, `apply_migration`, production DDL, or any ledger/financial write as a shortcut to clear the drift.

## 10. Release gates

Marketplace remains disabled until all of the following are complete:

- migration history reconciled and preview migration succeeds;
- isolated end-to-end tests pass for funding, submission, review, revision, dispute, refund, release, payout, and reconciliation;
- independent security review covers RLS, grants, storage, webhook verification, privileged routines, and Admin authorization;
- payment/payout provider readiness and idempotency are verified in sandbox with no real-money transfer;
- legal/operational review approves contract terms, dispute/refund policy, retention, and manual exception controls;
- finance signs off opening balances, fee calculation, and reconciliation reports;
- production activation is a separate explicit approval.

**Current outcome:** design contract prepared; implementation is intentionally gated by migration-history reconciliation. No production schema, feature flag, payment, refund, payout, or customer financial record was changed.
