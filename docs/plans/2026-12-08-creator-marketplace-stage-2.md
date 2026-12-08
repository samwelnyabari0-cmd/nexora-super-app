# Creator Marketplace Stage 2 Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a secure, persistent two-sided Creator Marketplace where approved businesses publish briefs and invite eligible creators, and eligible creators apply and manage opportunities in one inbox.

**Architecture:** Extend the Stage 1 Supabase foundation with marketplace-specific brand, campaign, invitation, and application records protected by RLS and authenticated server functions. Keep the existing Creator Marketplace setup route, replace the toast-only Brand Marketplace placeholder, and add creator discovery/inbox experiences. All eligibility, ownership, business approval, feature-flag, deadline, and state-transition checks are enforced server-side; the feature flag remains OFF.

**Tech Stack:** React 19, TypeScript, TanStack Start/Router, Supabase Postgres and RLS, Supabase JS, Zod, Vitest, GitHub Actions, Vercel.

## Global Constraints

- Preserve the confirmed minimum of **1,000 genuine followers**; do not add an early-access threshold.
- Creator eligibility requires Creator or Business account type with a profile category, account age of at least 30 days, at least 10 public posts, at least 3 public posts in the last 30 days, and a public/discoverable profile.
- Recheck eligibility server-side for discovery, applying, invitation acceptance, and later paid participation. Do not trust client-calculated eligibility.
- A Business account type or Paystack merchant onboarding is not proof of marketplace business approval. Only a trusted admin verification/approval source may authorize brand publishing, creator discovery, or invitations. If the source cannot be confirmed, fail closed; do not invent an approval field or trust a client-supplied status.
- Keep the `creator_marketplace_enabled` feature flag OFF. UI gating is supplementary; server-side operations must reject requests while it is OFF.
- Use the existing `creator_marketplace_profiles` and `nexora_feature_flags` Stage 1 tables without destructive changes.
- Replace the toast-only `BrandMarketplace` placeholder with persisted workflows; never display a success toast before the database operation succeeds.
- Do not reuse Boost campaign payment/escrow logic.
- Stage 2 does not create payment collection, escrow, funded campaign states, deliverable-payment approvals, payout, or wallet settlement. Those belong to Stage 3.
- KYC, age 18+, verified phone/email, and account-standing checks remain required before paid campaign participation or payout in Stage 3. Stage 2 must not represent profile completion as payment clearance.
- Do not merge, deploy, or enable the feature flag without explicit user direction.

---

### Task 1: Establish trusted authorization, database model, and RLS

**Files:**
- Create (migration via Supabase CLI; generated timestamp/path): `supabase/migrations/<generated>_creator_marketplace_campaign_workflows.sql`
- Create (proposed): `src/features/creator-marketplace/authorization.ts`
- Create (proposed): `src/features/creator-marketplace/authorization.test.ts`
- Modify (generated): `src/integrations/supabase/types.ts` through the repository's Supabase type-generation workflow.
- Inspect integration contract in the separate `samwelnyabari0-cmd/nexora-admin` repository before wiring business approval; no verified business-marketplace approval table or endpoint was located in the app paths inspected.

**Interfaces:**
- Consumes: existing `requireSupabaseAuth` middleware from `src/integrations/supabase/auth-middleware.ts`, request context `{ supabase, userId, claims }`, Stage 1 `creator_marketplace_profiles`, `profiles`, `posts`, and `nexora_feature_flags`.
- Produces (proposed): `getCreatorMarketplaceEligibility(userId, supabase)` returning a structured eligibility result with each criterion and a final boolean; `assertMarketplaceEnabled(supabase)`; `assertApprovedMarketplaceBrand(userId, supabase)`; database tables `creator_marketplace_brands`, `creator_marketplace_campaigns`, `creator_marketplace_invitations`, and `creator_marketplace_applications`.

- [ ] **Step 1: Add focused failing authorization tests**

Test:
- Each creator criterion independently fails when missing: creator/business account plus category, 1,000 followers, 30-day account age, 10 public posts, 3 recent public posts, public profile, and discoverability.
- A user with all criteria passes.
- Missing feature-flag row, flag OFF, and flag-query error all deny marketplace operations.
- A normal Business account and a Paystack merchant record without trusted marketplace approval are denied.
- A suspended account is denied by the existing auth middleware before the marketplace handler runs.

- [ ] **Step 2: Verify the relevant failure**

Run: `bun run test -- src/features/creator-marketplace/authorization.test.ts`

Expected: tests fail because the authorization module and its tested behavior do not yet exist.

- [ ] **Step 3: Confirm the admin approval contract and implement the minimum database model**

Before authoring brand approval policies, inspect the actual `nexora-admin` source and identify the authoritative business-verification record or server-to-server approval contract, its stable business/user identifier, and how revocation is represented. Document the confirmed contract in code comments and tests. If no authoritative source exists, stop this task at the approval integration boundary and report the missing admin contract rather than creating a parallel self-approval mechanism.

Create the migration using the documented repository workflow: run `supabase migration new creator_marketplace_campaign_workflows` and use the generated filename. Add:
- `creator_marketplace_brands`: one record per business owner, public brand profile fields, trusted approval state/reference, reviewer metadata, and timestamps. Owner-editable fields must be separated from reviewer-controlled fields.
- `creator_marketplace_campaigns`: brand owner reference, brief content, deliverables, platforms/formats, topic tags, budget range/currency, application deadline, campaign dates, visibility (`public` or `invitation_only`), requirements, and lifecycle status.
- `creator_marketplace_invitations`: campaign, brand, recipient creator, offer details/message, expiry, status, and timestamps.
- `creator_marketplace_applications`: campaign, creator, proposal, optional proposed rate, status, brand response metadata, and timestamps.

Add foreign keys, status checks, useful owner/recipient/status/deadline indexes, uniqueness constraints to prevent duplicate applications and duplicate active invitations where applicable, and update timestamps. Enable RLS on all four tables. Revoke broad defaults and grant only the operations needed by policies. Ensure creator/brand users cannot write reviewer-controlled approval fields or another user's ownership/recipient identifiers. Public read policies expose only published public briefs and safe fields; invitation-only briefs and offer details stay private. Add explicit policy coverage for brand-owned campaigns, creator-owned applications/invitations, and the owning brand's review access. Do not use a public SECURITY DEFINER function as a shortcut around RLS.

Implement authorization helpers using the authenticated Supabase context and trusted approval contract. Compute follower/post/profile eligibility from authoritative records on the server, not from values sent by the browser. Do not trust user-editable JWT metadata for authorization.

- [ ] **Step 4: Verify authorization and migration behavior**

Run: `bun run test -- src/features/creator-marketplace/authorization.test.ts`

Expected: all eligibility, feature-flag, suspension, and fail-closed business-approval tests pass. Apply the migration only in the approved development/test database workflow, then verify all four tables have RLS enabled and no public or authenticated policy grants cross-owner access.

- [ ] **Step 5: Run affected integration checks**

Run: `bun run lint`

Expected: no lint errors in the new authorization module or migration-adjacent TypeScript. Regenerate Supabase types and verify all four table types appear without hand-editing generated output.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add supabase/migrations src/features/creator-marketplace/authorization.ts src/features/creator-marketplace/authorization.test.ts src/integrations/supabase/types.ts
git commit -m "feat: add creator marketplace campaign data and authorization"
```

### Task 2: Implement approved-brand profile and campaign management

**Files:**
- Modify: `src/components/nexora/BrandMarketplace.tsx`
- Modify: `src/components/nexora/BusinessSuite.tsx` only for the Brand Marketplace integration/entry point.
- Create (proposed): `src/features/creator-marketplace/brandCampaigns.ts`
- Create (proposed): `src/features/creator-marketplace/brandCampaigns.test.ts`
- Create (proposed): `src/lib/creator-marketplace.functions.ts` for authenticated server operations, unless repository conventions require splitting server functions by workflow.

**Interfaces:**
- Consumes: Task 1 `assertMarketplaceEnabled`, `assertApprovedMarketplaceBrand`, existing `requireSupabaseAuth`, and the four marketplace tables.
- Produces (proposed server functions): `getMyMarketplaceBrand()`, `saveMarketplaceBrandProfile(input)`, `saveMarketplaceCampaignDraft(input)`, `publishMarketplaceCampaign(input)`, `listMyMarketplaceCampaigns()`. Each mutation derives owner identity from authenticated context; no client-supplied owner ID is accepted.

- [ ] **Step 1: Add failing brand workflow tests**

Test approved brand profile save/load, draft persistence after reload, publishing a public campaign, publishing an invitation-only campaign, listing only the current brand's campaigns, rejection for an unapproved brand, rejection while the feature flag is OFF, and validation/database failures that leave the campaign in its prior state.

- [ ] **Step 2: Verify the relevant failure**

Run: `bun run test -- src/features/creator-marketplace/brandCampaigns.test.ts`

Expected: tests fail because persistent brand/campaign operations are not implemented and the current placeholder only displays a toast.

- [ ] **Step 3: Implement brand profile and campaign operations**

Add Zod input schemas for the fields the UI submits. Server handlers must:
- Require the existing authenticated middleware and use `context.userId` as the owner.
- Check the feature flag and trusted brand approval on every discovery/write request.
- Save campaign drafts without making them publicly visible.
- Publish only the current approved brand's campaign; enforce the selected visibility and deadline fields.
- Return a typed success/error result; never convert a failed database operation into a success toast.
- Prevent a brand from reading or editing another brand's profile or campaign.

Replace the current escrow-focused placeholder copy. Stage 2 must not say that a brief needs escrow funding to accept applications or imply funds are protected. Add compact progressive-disclosure UI for brand profile, create/edit draft, public/invitation-only visibility, published campaign list, and campaign status. Show explicit approval-pending/denied and feature-disabled states.

- [ ] **Step 4: Verify the focused pass**

Run: `bun run test -- src/features/creator-marketplace/brandCampaigns.test.ts`

Expected: brand workflow tests pass, including persistence and denied access.

- [ ] **Step 5: Run the affected integration check**

Run: `bun run build`

Expected: TanStack route/component type checks and the Vercel production build complete successfully.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/components/nexora/BrandMarketplace.tsx src/components/nexora/BusinessSuite.tsx src/features/creator-marketplace/brandCampaigns.ts src/features/creator-marketplace/brandCampaigns.test.ts src/lib/creator-marketplace.functions.ts
git commit -m "feat: add brand marketplace campaign management"
```

### Task 3: Implement creator discovery, invitations, applications, and unified inbox

**Files:**
- Modify: `src/routes/creator-marketplace.tsx` to add clear navigation from the existing setup/media-kit experience.
- Create (proposed): `src/routes/creator-marketplace.campaigns.tsx`
- Create (proposed): `src/routes/creator-marketplace.inbox.tsx`
- Create (proposed): `src/features/creator-marketplace/creatorOpportunities.ts`
- Create (proposed): `src/features/creator-marketplace/creatorOpportunities.test.ts`
- Modify: `src/lib/creator-marketplace.functions.ts` with creator and brand opportunity operations.

**Interfaces:**
- Consumes: Task 1 `getCreatorMarketplaceEligibility` and `assertMarketplaceEnabled`; Task 2 approved-brand and campaign operations.
- Produces (proposed server functions): `listPublicMarketplaceCampaigns(filters)`, `applyToMarketplaceCampaign(input)`, `listEligibleMarketplaceCreators(filters)`, `sendMarketplaceInvitation(input)`, `listMyMarketplaceInbox()`, `respondToMarketplaceInvitation(input)`, `reviewMarketplaceApplication(input)`. The server derives the acting user and enforces valid state transitions.

- [ ] **Step 1: Add failing creator opportunity tests**

Test public published campaign discovery; exclusion of drafts and invitation-only briefs; ineligible creator denial; duplicate application denial; deadline-expired application denial; invitation privacy across creators and brands; invitation accept/decline transitions; brand review restricted to applications on its own campaigns; and inbox results limited to the signed-in creator.

- [ ] **Step 2: Verify the relevant failure**

Run: `bun run test -- src/features/creator-marketplace/creatorOpportunities.test.ts`

Expected: tests fail because campaign discovery, applications, invitations, and inbox operations are not implemented.

- [ ] **Step 3: Implement server operations and UI**

Public campaign discovery returns only safe fields for published public campaigns. Apply and invitation acceptance recheck creator eligibility server-side and enforce deadline/status rules. Brand creator discovery returns only eligible, discoverable creators and permitted media-kit fields; never return email, phone, private settings, or private content. Invitation-only campaigns are accessible only to the invited creator and owning brand. A creator may accept or decline only their own pending invitation. A brand may review only applications to campaigns it owns.

Use explicit status transitions and return current persisted status to the UI. Build a compact campaign discovery page with filters, campaign detail, and application proposal flow. Build one creator inbox that separates invitation items from application updates, with clear status, brand/campaign context, and actions for pending invitations. Include loading, empty, validation, retry, permission-denied, expired, and feature-disabled states. Do not add paid/funded status or payment actions.

- [ ] **Step 4: Verify the focused pass**

Run: `bun run test -- src/features/creator-marketplace/creatorOpportunities.test.ts`

Expected: discovery, application, invitation, privacy, and state-transition tests pass.

- [ ] **Step 5: Run the affected integration check**

Run: `bun run build`

Expected: new TanStack file routes are registered by the project's route generation, all components type-check, and the production build succeeds.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/routes/creator-marketplace.tsx src/routes/creator-marketplace.campaigns.tsx src/routes/creator-marketplace.inbox.tsx src/features/creator-marketplace/creatorOpportunities.ts src/features/creator-marketplace/creatorOpportunities.test.ts src/lib/creator-marketplace.functions.ts
git commit -m "feat: add creator campaign discovery and inbox"
```

### Task 4: Security regression, end-to-end workflow verification, and safe rollout state

**Files:**
- Create (proposed): `src/features/creator-marketplace/creatorMarketplace.security.test.ts`
- Create (proposed): `src/features/creator-marketplace/creatorMarketplace.workflow.test.ts`
- Modify only if required: focused marketplace modules, migration policies, and route tests from Tasks 1–3.
- Verify: `supabase/migrations/20261208110000_creator_marketplace_setup_foundation.sql` remains unchanged and the feature flag row remains disabled.

**Interfaces:**
- Consumes: all Task 1–3 server functions, RLS policies, status constraints, and the existing feature-flag row.
- Produces: verified test evidence for cross-tenant isolation, feature-flag enforcement, workflow persistence, and no Stage 3 payment side effects.

- [ ] **Step 1: Add failing cross-tenant and end-to-end regression tests**

Test Brand A cannot read Brand B's campaign drafts or invitations; Creator A cannot read Creator B's invitations/applications; public queries never reveal invitation-only briefs or private offer data; unapproved businesses cannot publish or browse creators; feature flag OFF blocks all marketplace discovery and mutations even when a client calls server functions directly; a creator cannot apply twice or accept another creator's invitation; status transitions reject stale or terminal records; refresh preserves drafts, applications, invitations, and status updates. Assert no escrow, Paystack checkout, wallet debit, or payout row is created by any Stage 2 operation.

- [ ] **Step 2: Verify the relevant failure**

Run: `bun run test -- src/features/creator-marketplace/creatorMarketplace.security.test.ts src/features/creator-marketplace/creatorMarketplace.workflow.test.ts`

Expected: new regression tests fail until all authorization and persistence paths are connected.

- [ ] **Step 3: Close verified gaps**

Correct only failures demonstrated by tests. Keep server authorization authoritative and RLS as the database boundary. Ensure the feature flag is checked for reads and writes, not just the rendered navigation. Keep private offer details out of public list queries and avoid service-role use for ordinary user actions.

- [ ] **Step 4: Verify focused and full test suites**

Run: `bun run test -- src/features/creator-marketplace`

Expected: all marketplace unit, security, and workflow tests pass.

Run: `bun run test`

Expected: the full repository Vitest suite passes.

- [ ] **Step 5: Run lint and production build**

Run: `bun run lint`

Expected: no ESLint errors.

Run: `bun run build`

Expected: Vercel production build succeeds.

Run the project's configured Supabase security advisor workflow against the development database after migrations and RLS changes; resolve marketplace-related security findings before requesting review.

- [ ] **Step 6: Commit the passing hardening deliverable**

```bash
git add src/features/creator-marketplace src/routes/creator-marketplace.tsx src/routes/creator-marketplace.campaigns.tsx src/routes/creator-marketplace.inbox.tsx src/lib/creator-marketplace.functions.ts supabase/migrations
git commit -m "test: harden creator marketplace workflows"
```

## Unresolved integration decision

The inspected Nexora app repository does not expose a confirmed business-marketplace approval contract, and the separate `nexora-admin` repository was not available for code inspection through the current repository view. Before implementing brand approval checks, the implementer must inspect that admin repository and confirm the authoritative approval record/API, identity mapping, and revocation behavior. If that source is absent or cannot be accessed, stop at that boundary and request the admin integration contract; do not add owner-controlled approval fields or assume Business account type means approved.

## Execution handoff

Implement Tasks 1–4 in order, with a review gate after each independently passing deliverable. Keep all work on a feature branch and open a pull request for review. Do not merge, deploy, or change `creator_marketplace_enabled` from OFF without the user's explicit instruction.
