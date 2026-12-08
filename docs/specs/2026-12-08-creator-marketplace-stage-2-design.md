# Creator Marketplace — Stage 2 Design

**Date:** 2026-12-08  
**Status:** Design for review  
**Scope:** Brand discovery, campaign briefs, invitations, creator applications, and a unified creator inbox.

## 1. Goals and non-goals

Stage 2 connects approved brands with eligible creators through two complementary workflows:

1. Brands browse eligible creators and send private campaign invitations.
2. Brands publish public campaign briefs that eligible creators can discover and apply to.
3. Creators use one inbox to manage invitations and track applications.

This stage does not move money, create escrow, approve deliverables for payment, or settle creator earnings. Those capabilities belong to Stage 3. The `creator_marketplace_enabled` feature flag remains OFF throughout Stage 2 until the later admin and payment safeguards are complete.

## 2. Existing project constraints

- Build on the Stage 1 `creator_marketplace_profiles` and `nexora_feature_flags` foundation.
- Keep the existing Creator Marketplace setup route and Wallet entry point.
- Replace the existing placeholder Brand Marketplace behavior; a toast-only “Save brief” action is not persistence.
- Do not reuse the Boost campaign engine as creator-campaign escrow or payment infrastructure.
- Integrate with the repository's existing business-verification and admin approval mechanisms. A Business account type alone is not proof of marketplace approval. If the existing verification state cannot be safely queried, fail closed and document the required admin integration rather than inventing an approval status.

## 3. Data model

Create four marketplace-specific tables through additive Supabase migrations:

### `creator_marketplace_brands`
One marketplace profile per business account. Store the owning business/user reference, public brand name and profile details, approval state, reviewer metadata, and timestamps. Approval state is controlled by trusted admin/server operations, never by the business owner.

### `creator_marketplace_campaigns`
Stores campaign briefs owned by a marketplace brand. Include title, description, objectives, deliverables, content platforms/formats, target audience or topic tags, budget range and currency, application deadline, campaign dates, visibility (`public` or `invitation_only`), requirements, and lifecycle status. Public discovery returns only published public briefs and safe public fields.

### `creator_marketplace_invitations`
Stores private campaign offers addressed to an individual creator. Include campaign and brand references, recipient creator/user reference, offer details, message, expiry, status, and timestamps. Invitations must never be readable by other creators or unrelated brands.

### `creator_marketplace_applications`
Stores a creator's application to a public campaign, including proposal/message, proposed rates where applicable, status, brand response metadata, and timestamps. A creator can read and manage only their own applications; the owning approved brand can review applications to its campaigns.

Use foreign keys, appropriate uniqueness constraints (including preventing duplicate active applications/invitations where appropriate), indexes for discovery and inbox queries, timestamps, and explicit status constraints. Preserve existing Stage 1 data; do not recreate or destructively alter its tables.

## 4. Roles and workflows

### Brand workflow
- A business owner completes the marketplace brand profile.
- Only a business whose identity/verification is approved through the trusted existing admin process can publish briefs, browse eligible creators, or send invitations.
- The brand creates and saves a draft campaign, then publishes it as public or invitation-only.
- Public campaigns appear in creator discovery. Invitation-only campaigns are not publicly discoverable.
- The brand can browse creators who meet the Stage 1 audience and profile criteria, inspect permitted public media-kit information, and send a private invitation.
- The brand can review applications for its own public campaigns and update campaign/application/invitation statuses through allowed transitions.

### Creator workflow
- The creator completes Stage 1 setup and meets eligibility requirements.
- The creator can discover published public campaigns and submit an application before the deadline.
- The creator receives private invitations and can accept or decline them.
- A unified inbox displays invitations and applications with clear status, campaign/brand context, and next actions.
- Creators can access only their own invitations and applications. They cannot alter brand approval, campaign ownership, or reviewer-only status fields.

### Eligibility and trust
Keep the confirmed full launch threshold: **1,000 followers**. Do not introduce an early-access threshold. Retain Stage 1 criteria: eligible Creator/Business creator account and category, account age of at least 30 days, at least 10 public posts, at least 3 public posts in the last 30 days, and a public/discoverable profile. Recheck eligibility on the server for discovery, application, invitation acceptance, and any later paid participation. KYC, age 18+, verified phone/email, and account-standing checks must be enforced before paid campaign participation or payout in Stage 3; Stage 2 must not imply that completing a profile guarantees payment eligibility.

## 5. Security and privacy

- Enable RLS on every new table.
- Public users may read only safe fields from published public campaigns.
- Brand users may manage only their own brand profile and campaigns, subject to trusted approval gates.
- Creators may read/update only their own application and invitation records, with status changes restricted to valid creator actions.
- Brands may read invitations they issued and applications submitted to their own campaigns.
- Private invitation-only briefs and offer details must not leak through public discovery, creator directory queries, or client-side joins.
- Approval fields and reviewer metadata are writable only through trusted server/admin operations.
- Enforce eligibility, ownership, approval, deadlines, and valid state transitions server-side; do not rely on hidden UI controls.
- Add tests for cross-brand and cross-creator isolation and public-data leakage.

## 6. UI and interaction

Follow the approved compact Nexora style: flat rows, chevrons, subtle dividers, clear statuses, toggles where appropriate, and progressive disclosure rather than oversized cards.

Provide:
- Brand Marketplace entry points for brand profile setup, campaign drafts, published campaigns, creator discovery, invitations sent, and applications received.
- Public campaign discovery with useful filters and a clear application action.
- A creator inbox that combines invitations and application updates while distinguishing their types and statuses.
- Loading, empty, validation, permission-denied, and retry states.
- Real database persistence for all save, publish, invite, apply, accept, decline, and review actions. No toast-only placeholder actions.

## 7. Feature-flag behavior

All Stage 2 discovery and write actions must be gated by `creator_marketplace_enabled`. With the flag OFF, the marketplace remains unavailable to users and server-side operations reject marketplace actions. Do not turn the flag ON in this stage or as part of deployment.

## 8. Testing and acceptance criteria

- Approved brands can save drafts, publish public briefs, publish invitation-only briefs, browse eligible creators, and send private invitations.
- Unapproved or unverified businesses cannot publish campaigns, browse eligible creators, or send invitations.
- Eligible creators can discover public briefs, apply, receive invitations, accept/decline invitations, and track status changes.
- Ineligible creators cannot apply or accept paid opportunities; eligibility is rechecked server-side.
- Brand A cannot access Brand B's private campaigns or invitations.
- A creator cannot read another creator's invitations or applications.
- Public campaign queries expose no private campaign or offer details.
- Data persists after refresh; all visible actions have real persistence and error handling.
- With the feature flag OFF, discovery and write actions are blocked server-side and in the UI.
- Automated tests cover RLS/authorization, status transitions, validation, and the core workflows.
- No escrow, payment collection, payout, or wallet settlement is introduced.

## 9. Delivery sequence

1. Inspect and map the current business verification/admin approval source and existing UI conventions.
2. Add the four-table migration, constraints, indexes, RLS policies, and server-side authorization/eligibility checks.
3. Implement brand profile and campaign draft/publish management.
4. Implement approved-brand creator discovery and private invitations.
5. Implement public campaign discovery, creator applications, and the unified inbox.
6. Add authorization, workflow, and persistence tests; verify feature flag remains OFF.
7. Open a pull request for review. Do not merge, deploy, or enable the marketplace flag without explicit user direction.

## 10. Stage 3 boundary

Stage 3 will separately design and implement payment authorization, escrow/holding, deliverable submission and approval, dispute handling, fee calculation using the existing Ecosystem Fee Tiers (Starter 15%, Catalyst 12%, Pro 8%, VIP 5%), and settlement to Nexora Wallet. Stage 2 must not create payment states or imply that campaign budgets have been funded.
