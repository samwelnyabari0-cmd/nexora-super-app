# NEXORA Creator Discovery — Privacy-Safe Contract

**Status:** design contract; implementation blocked on migration-history reconciliation and reviewed database changes.  
**Scope:** organic creator discovery and collaboration matching only. This does not authorize Marketplace, paid campaigns, escrow, or payouts.

## Why this contract exists

NEXORA already has a privacy-aware account directory used by collaboration invitations. The current directory returns only `id`, `display_name`, `handle`, and `avatar_url`; it filters to discoverable, non-private profiles, excludes the signed-in user, and excludes blocked pairs. The profile model also contains `profile_category` and `interests`, but the current directory response does not return those fields.

The next step is not to replace the working invitation flow or query the profiles table directly from the browser. It is to extend discovery through one reviewed server-side contract that exposes only creator-selected public identity fields.

## Existing facts and constraints

- `profiles.profile_category` and `profiles.interests` are already used by profile settings.
- The current directory is backed by the privacy-aware `search_directory` function and returns identity fields only.
- Profile settings distinguish `private_profile` from `discoverable`; both must be respected.
- Existing collaboration invitations already support explicit acceptance, decline, and a five-collaborator cap. Discovery must not bypass those transitions.
- The existing interests list includes broad interests such as music, dance, tech, food, travel, nature, city, and creators. These are not proof of professional skill, audience size, or collaboration availability.

## Proposed contract

Expose a versioned, authenticated RPC (proposed name: `search_creator_directory_v1`) rather than broadening direct client table access.

### Inputs

| Field | Meaning | Rule |
|---|---|---|
| `q` | Optional name/handle search | Trim; minimum 2 characters when supplied; bounded length |
| `category` | Optional exact creator category | Match only creator-selected `profile_category` |
| `interests` | Optional list of selected interests | Match only stored, creator-selected values |
| `limit` | Page size | Default 20; hard maximum 20 |
| `cursor` | Optional opaque continuation token | Server-validated; no client-built SQL fragments |

Do not add format, language, collaboration-intent, availability, or location filters until corresponding fields and their visibility/consent semantics are verified. Do not infer these attributes from posts, names, or engagement.

### Output

Return only the minimum fields needed to render a discovery card:

- `id` (opaque account identifier required for an invitation action)
- `display_name`
- `handle`
- `avatar_url`
- `profile_category` (creator-selected)
- `interests` (creator-selected public discovery interests)

Do not return email, phone, precise location, private biography fields, follower lists, viewer identities, audience demographics, private analytics, revenue, wallet state, account flags, moderation notes, or contact records.

### Eligibility and privacy predicates

Every query must enforce on the server:

1. Caller is authenticated.
2. Candidate is not the caller.
3. Candidate has explicitly enabled discoverability.
4. Candidate is not a private profile.
5. No block exists in either direction between caller and candidate.
6. Candidate account is eligible for public discovery under existing moderation and account-safety rules, where such a verified predicate exists.
7. Results are bounded and deterministically ordered.

A client-side filter is not a security boundary. The RPC must apply every predicate before returning rows. The invitation write path must independently re-check authorization and block state.

## Ranking and matching

Initial matching should be explainable and conservative:

1. Exact category match.
2. Overlap with selected interests.
3. Name/handle text relevance when a query is supplied.
4. Stable deterministic tie-breaker.

Do not rank by private follower counts, private engagement, revenue, contact graph, inferred sensitive traits, or undisclosed paid placement. Do not claim that a match is endorsed, verified, available, or likely to respond. If the product later introduces sponsored creator discovery, it must be visibly labelled and kept separate from organic ranking.

## UX requirements

- Keep the existing search-by-handle invitation flow working during rollout.
- Add category and interest filters only when the server confirms they are supported.
- Show a clear empty state when no discoverable creators match.
- Explain that filters reflect profile choices, not verified credentials.
- Show only the public portfolio/profile destination already permitted by profile visibility rules.
- Keep invitation selection, invitation submission, acceptance, and co-author attribution as separate states.
- Do not expose whether a hidden/private account exists when a search returns no result.

## Security and performance requirements

- Use a fixed, empty `search_path` for privileged SQL functions and schema-qualify references.
- Revoke execution from `PUBLIC` and `anon`; grant only to the authenticated role after review.
- Avoid dynamic SQL. Bind all user input as values.
- Escape wildcard characters in text search so user input cannot broaden matching unexpectedly.
- Enforce a small maximum page size and a server-side rate limit appropriate to account search.
- Add/verify indexes only after checking existing indexes and query plans; do not add speculative duplicate indexes.
- Ensure pagination cannot skip or duplicate candidates under a stable ordering.
- Keep discovery reads separate from private analytics and financial tables.
- Log abuse/rate-limit events without storing unnecessary raw search histories.

## Required tests before implementation can ship

### Authorization and privacy
- Anonymous caller receives no rows and cannot execute the RPC.
- Caller never receives their own account.
- Private profiles are excluded even if discoverable is accidentally true.
- Non-discoverable profiles are excluded even if public.
- Either-direction block excludes the candidate.
- Hidden/private account existence is not disclosed by error messages or counts.
- Returned columns contain only the approved public fields.

### Matching and input handling
- Category and interest filters match only stored selected values.
- Empty filters preserve the existing broad discoverable-directory behavior.
- Short, long, malformed, wildcard-heavy, and Unicode queries are handled safely.
- Page size is clamped server-side.
- Pagination is stable and bounded.
- Duplicate candidates are impossible.

### Collaboration lifecycle
- Search results cannot create co-authorship without a valid invitation.
- Invite writes re-check blocks and eligibility.
- Existing five-collaborator cap and one-invitation-per-post/user rule remain enforced.
- Only accepted collaborators receive co-author access.
- Declined, cancelled, or removed invitations do not grant access.

### Regression
- Existing `search_directory` consumers continue to work until a deliberate client migration is complete.
- Existing profile privacy settings and contact/call directory behavior are unchanged.
- No payment, payout, Marketplace, or campaign state is touched.

## Rollout sequence and release gate

1. Reconcile the complete production migration history against local migration files and authoritative SQL evidence.
2. Review the actual deployed function definitions, grants, RLS, block predicates, profile column types, and indexes.
3. Prepare one narrowly scoped migration and SQL regression tests on an isolated branch/database.
4. Verify authenticated, private-profile, discoverability, and block cases before connecting the UI.
5. Roll out behind a feature flag; preserve the existing directory as fallback.
6. Monitor query latency, error rate, and abuse controls before broad enablement.

**Hard stop:** Until migration reconciliation and the database review are complete, do not apply SQL to production, replace the existing RPC, or enable a new discovery endpoint. This document is a contract for safe implementation, not authorization to change production data.
