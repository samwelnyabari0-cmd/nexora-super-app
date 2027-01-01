# NEXORA Creator Ecosystem — Integrated Next Stage

**Status:** implementation specification  
**Branch:** `docs/creator-ecosystem-next-stage`  
**Scope:** creator identity, Stories, collaborations, audience relationships, Academy, and attribution.

## Product outcome

Make Nexora a creator business system, not a collection of disconnected creator screens. A creator should be able to present a clear identity, publish and learn from content, collaborate with other creators, build voluntary audience relationships, and understand how activity contributes to sustainable earnings.

This specification builds on existing Creator Growth Lab, Story Performance Center, Creator Studio, Creator Academy, Brand Marketplace, co-authoring, and creator analytics. It does not claim those systems are complete.

## Existing capabilities to preserve

- Creator Growth Lab with account-scoped local learning progress.
- Story performance view for recent Stories, views, and active poll/question/quiz response aggregates.
- Creator dashboard with follower trends, aggregate audience metrics, traffic-source reporting, content performance, retention aggregates, and CSV export.
- Creator Academy course delivery, instructor content management, and educator discovery.
- Existing post co-authoring and brand campaign invitation workflows.
- Existing seven-item mobile navigation and Aurora Glass visual language.
- Existing plan entitlements, verified payment ledgers, and privacy boundaries.

## Workstream A — Creator identity and profile

### Experience
1. Creator profile setup checklist with clear completion states and previews.
2. Structured creator positioning: category, topics, audience promise, and professional bio.
3. Portfolio/featured-work presentation using existing published content references.
4. Pinned content and Story Highlight management with explicit audience controls.
5. Contact, booking, storefront, membership, and external-link actions shown only when configured and permitted.
6. Profile preview at mobile dimensions before saving.
7. Profile-quality guidance that never claims verification, reach, or earnings are guaranteed.

### Data and safety
- Inventory the actual `profiles`, highlights, pinned-content, link, and media schemas before changing storage.
- Reuse existing profile fields where semantically correct; do not add duplicate profile tables.
- Respect private-profile and discoverability settings in every public surface.
- Validate ownership server-side for all profile mutations and media references.
- Do not expose private contact data through public profile APIs.

### Acceptance criteria
- A creator can configure and preview their public identity without leaving the profile workflow.
- Changes persist across devices and reloads.
- Private/non-discoverable profiles remain private.
- Empty, partial, and fully configured profiles render correctly.
- No fabricated profile completeness, verification, or audience metrics.

## Workstream B — Stories as a relationship channel

### Experience
1. Story archive and reusable Highlight collections.
2. Per-Story views, reach where supported, sticker participation, replies, and exits only where real events are recorded.
3. Story sequence insights to compare frames within a sequence without exposing viewer identities.
4. Audience feedback follow-up prompts and a clear path from Story response to voluntary conversation.
5. Creator controls for Story audience, replies, resharing, and expiration.

### Data and safety
- Audit current Story event tables, retention policies, and RLS before adding queries.
- Prefer server-side aggregate RPCs for high-volume analytics; do not download raw viewer rows to the client to calculate dashboard totals.
- Keep poll/quiz aggregates separate from private free-text question answers.
- Enforce Story audience restrictions consistently in media delivery and analytics.
- State when metrics are unavailable or only measured from rollout; do not backfill invented history.

### Acceptance criteria
- Story analytics are owner-only and aggregate-first.
- Story audience restrictions apply equally to playback, archive, Highlights, and insights.
- Expired Stories follow the configured archive/retention policy.
- Every displayed metric has a documented definition and measurement window.

## Workstream C — Collaboration discovery and workflow

### Experience
1. Discoverable creator cards with creator-selected topics, public portfolio, and collaboration intent.
2. Filters for topic, format, language, and collaboration type where the data exists.
3. Invitation workflow with concept, deliverables, roles, due dates, credit, usage rights, and approval checkpoints.
4. Shared drafts and co-author attribution that require explicit acceptance by every participant.
5. Clear pending, accepted, declined, cancelled, and completed states.
6. Report/block controls and rate limits against invitation spam.

### Data and safety
- Reuse existing co-author and Brand Marketplace invitation models where their semantics match.
- Keep organic creator collaboration distinct from paid brand campaigns and escrow.
- Do not expose private account metrics or contact details in discovery.
- Require explicit consent before adding a collaborator to a published post.
- Any paid deal must use its own verified campaign, contract, deliverable, and settlement lifecycle; no client-side payment state.

### Acceptance criteria
- No collaborator appears on a post without accepting.
- All invitation transitions are authorized and auditable.
- Discovery excludes private and non-discoverable profiles.
- Campaign escrow and payouts remain disabled unless all independent release gates pass.

## Workstream D — Audience relationships and ownership

### Experience
1. Voluntary community and membership entry points from profiles and content.
2. Subscriber/member lifecycle with clear benefits, pricing, renewal, cancellation, and access status.
3. Creator announcements to opted-in audiences with frequency controls.
4. Audience segments based on first-party, consented relationship state—not inferred sensitive traits.
5. Member support and moderation tools with transparent rules.

### Data and safety
- A follower is not a portable contact record. Never scrape, export, or reveal viewer identities.
- Use explicit opt-in and revocation for announcements and off-platform contact.
- Keep membership entitlement checks server-side and time-bound.
- Show exact payment state from verified provider callbacks only.
- Preserve separate creator commissions, merchant fees, payment processing costs, and payout accounting.

### Acceptance criteria
- Every audience communication has a clear opt-in and opt-out path.
- Expired or cancelled memberships lose gated access according to the published terms.
- No audience export contains private identities or contact details.
- No simulated wallet balance, payment success, or payout status.

## Workstream E — Creator Academy and education

### Experience
1. Structured learning paths for identity, content craft, Story strategy, collaboration, analytics, community, and monetisation.
2. Course progress and assignments saved across devices.
3. Instructor profiles and course discovery tied to explicitly classified education accounts.
4. Course feedback and learner support.
5. Completion records with honest distinctions between course completion and independently accredited certification.

### Data and safety
- Reuse existing Academy course, lesson, resource, and educator models.
- Protect paid resources with server-authorized access and short-lived signed URLs.
- Keep learner progress private to the learner and authorized instructors where required.
- Do not claim accreditation or issue verified certificates without an approved issuer and verification process.

### Acceptance criteria
- Learners resume progress across devices.
- Private course resources cannot be fetched by unauthorised users.
- Educator discovery respects discoverability and privacy.
- Course completion claims match recorded completion rules.

## Workstream F — Unified attribution and decision support

### Experience
1. One creator analytics model across posts, Reels, videos, Stories, collaborations, and profile actions.
2. Clear funnel: impressions → reach → meaningful engagement → follows → opted-in relationships → verified earnings.
3. Content-level and campaign-level source attribution.
4. Period comparisons with sample-size warnings and metric definitions.
5. Exportable aggregate reports and actionable experiments.

### Measurement rules
- Distinguish impressions from unique reach, views, viewer-days, watch time, completion, and replay.
- Distinguish attributed from unattributed activity.
- Record the source surface at the event boundary; do not infer it later.
- Keep attribution windows explicit and versioned.
- Never present correlations as causal lift or promise future reach.
- Use server-side aggregates for dashboard reads and avoid exposing event-level viewer IDs.

### Acceptance criteria
- Each funnel stage has an explicit event definition and time window.
- Dashboard totals reconcile to the underlying aggregate RPCs.
- Missing history is labelled as unavailable, not zero or reconstructed.
- CSV exports are aggregate-only and protected against spreadsheet formula injection.

## Cross-product quality gates

- Preserve the fixed mobile dock order: Home, Explore, Reels, +, Videos, Messages, Profile.
- Preserve offline drafts and durable queued actions; never claim queued actions are server-synced until confirmed.
- Use shared Aurora Glass components and accessible focus, contrast, keyboard, and screen-reader states.
- Enforce authorization in database/RPC/server boundaries, not only in React.
- Add tests for RLS, ownership, privacy, idempotency, expiry, and failure states.
- Do not add placeholder buttons, fake counts, demo transactions, or success toasts without a completed action.
- Keep performance budgets appropriate for low-bandwidth mobile networks and compact screens.

## Release sequence and hard blockers

1. **Schema and policy inventory:** inspect current production schema, RLS, migrations, RPCs, storage policies, and existing UI before implementation.
2. **Non-destructive UI foundation:** profile preview, shared analytics definitions, and workflow states using only verified existing fields.
3. **Backend contracts:** add narrowly scoped migrations/RPCs only after migration-history reconciliation is authoritative.
4. **Privacy and security verification:** test owner isolation, private profiles, opt-in/out, collaborator consent, and resource authorization.
5. **Staging verification:** run focused tests, full CI, migration checks, and end-to-end workflows on isolated preview infrastructure.
6. **Production release:** merge only after required checks pass; deploy and verify the actual production build and critical journeys.

**Marketplace/payment hold:** This specification does not authorize enabling Creator Marketplace, applying unverified production migrations, changing payment flags, initiating charges/refunds, or issuing payouts. Migration-history reconciliation and all independent financial release gates remain mandatory.

## Definition of done

The Creator Ecosystem is done only when creators can move through identity → publish → understand performance → collaborate → build voluntary audience relationships → learn → earn, with consistent privacy, verified data, clear user controls, resilient mobile UX, and end-to-end tests. A collection of linked screens alone does not satisfy this definition.
