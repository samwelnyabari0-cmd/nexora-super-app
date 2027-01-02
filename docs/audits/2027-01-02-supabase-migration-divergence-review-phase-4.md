# Supabase migration divergence review — phase 4

Date: 2027-01-02
Project: `pmtoinszybenhdbggctk`

## Scope and safety

This phase continues the read-only, statement-level review of the 20 candidates remaining after phase 3. It compares the archived applied-ledger SQL, active local migration files, and selected live PostgreSQL catalog state.

No SQL was executed against application data. No DDL, DML, policy, grant, function, storage, publication, or migration-ledger changes were made. No `db push`, migration repair, or replay was run.

## Dispositions in this phase

### 1. `academy_ratings_quick_notes` — superseded

The local and applied payloads differ in the historical public aggregate expression (`count(r.id)` versus `count(*)`). The immediately following applied `academy_course_rating_aggregate_projection` migration drops that public RPC and moves the aggregate to a private trigger-maintained projection.

Live catalog evidence:
- The public `get_edu_course_rating_summary(uuid)` RPC is absent.
- `edu_course_rating_summaries`, `edu_course_ratings`, and `edu_learning_notes` exist with RLS enabled.
- The published-summary SELECT policy and owner/enrollment-scoped rating/note policies exist.
- The private summary trigger function and both rating/notes updated-at triggers exist.

Disposition: preserve the exact archived historical payload; do not restore the old public SECURITY DEFINER RPC.

### 2. `academy_course_rating_aggregate_projection` — token-equivalent and live effect verified

The active local file and applied-ledger payload have identical SQL token streams after comments and whitespace are removed. The live summary table, private trigger function, and rating/notes triggers are present. The public aggregate RPC remains absent.

Disposition: classify the textual difference as formatting-only; no schema action.

### 3. `account_health_verification` — superseded by later applied function

The older local/applied migration differs only in the user-facing description text for the age/safety area ("settings" versus "controls"). A later applied `account_health_automatic_decision_precedence` migration replaces the function. The current live `get_my_account_health()` body matches that later applied payload, and its EXECUTE privilege is authenticated-only.

Disposition: preserve the original historical payload and use the later applied function as the current-state reference.

### 4. `nexora_reliable_call_lifecycle` — live function bodies match applied payload

Read-only comparison covered the private call lifecycle functions and public wrappers. The live function bodies match the archived applied payload; the active local candidate is the divergent side. The inspected live SECURITY DEFINER functions use an empty search path. Public call wrappers are executable by authenticated users and not anon; internal lock/guard helpers are not directly executable by anon/authenticated.

Disposition: keep the archived applied payload as the historical source of truth; do not replace live functions with the local candidate.

### 5. `audit_cleared_sponsored_pin_reviews` — equivalent and live function verified

The local, archived applied, and live `review_sponsored_pin_risk_v2` function bodies match after whitespace/punctuation normalization. The live function is SECURITY DEFINER with an empty search path and is not executable by anon or authenticated. Its body requires the service role, validates the decision/reviewer/reason, locks the review row, and writes campaign audit history for both cleared and disqualified outcomes.

Disposition: classify as semantically equivalent; no database action.

### 6. `squad_creator_delete_guard` — live function bodies match applied payload

The live `private.guard_club_membership_changes()` and `public.delete_club(text)` bodies match the archived applied payload; the active local candidate differs. The live delete function is SECURITY DEFINER with an empty search path and authenticated-only execution. It requires the active creator/owner membership, sets a transaction-local delete guard, and removes dependent squad rows. The trigger guard prevents creator removal or role change without the explicit transfer/delete path.

Disposition: retain the applied-ledger version as canonical history; do not replay the divergent local file.

### 7. `squad_cover_and_subgroups` — later applied migration explains local-only additions

The active local candidate contains `private.add_subgroup_creator_membership()` and the expanded `public.get_club_directory()` definition that are absent from this migration's archived payload. The subsequent applied migration `20261210144249_squad_cover_directory_and_subgroup_creator` contains those additions. The live private trigger function and live directory function match the later migration's effects. The separate subgroup-profile lookup body matches the original applied payload.

Disposition: classify the apparent mismatch as a later-applied migration sequence, not as permission to replay the local file.

### 8. `complete_broadcast_channel_features` — token-equivalent and live policy state verified

The active local and archived applied payloads have identical SQL token streams after comments and whitespace are removed. Live catalog checks found the expected poll-vote and message-reaction tables, RLS enabled, member/owner-scoped write policies, and the public-channel SELECT policies. The live table-level ACL includes broad anon write bits on these tables, but there are no anon INSERT/UPDATE/DELETE policies; RLS therefore denies those anonymous row writes under the inspected policy state.

### 9. `broadcast_channel_visibility_and_realtime` — token-equivalent and publication verified

The active local and archived applied payloads have identical SQL token streams after comments and whitespace are removed. The three expected public-channel visibility policies are present, and `channel_messages`, `channel_poll_votes`, and `channel_message_reactions` are members of `supabase_realtime`.

Disposition for items 8–9: formatting-only textual differences; live policies/publication match the intended effects. No database action.

### 10. `reel_comment_timestamp_anchors` — token-equivalent and live function verified

The active local and archived applied payloads have identical SQL token streams after comments and whitespace are removed. The live function body matches both. It requires authentication, bounds comment text and timestamp values (0–86,400 seconds), and checks the viewer's access to public/subscriber content with private-profile/follow constraints.

Disposition: formatting-only textual difference; no database action.

### 11. `store_order_issue_center` — token-equivalent and live function verified

The active local and archived applied payloads have identical SQL token streams after comments and whitespace are removed. The live `submit_store_order_issue` body matches the archived applied payload. It requires authentication, verifies that the caller is the order buyer, restricts issues to paid orders, rejects duplicate open requests, bounds descriptions, and creates the merchant notification. The live function is SECURITY DEFINER with an empty search path.

Disposition: formatting-only textual difference; no database action.

## Critical Arena authorization finding

A separate live-policy review confirmed a cross-tournament visibility defect in the unresolved Arena migration sequence. The live `Arena matches visible to participants` SELECT policy uses the unqualified predicate `e.tournament_id = tournament_id`; PostgreSQL resolves both references to the inner entry row, making it effectively `e.tournament_id = e.tournament_id`. An authenticated participant in any tournament can therefore satisfy the participant branch when reading match rows from other tournaments.

The live `Arena tournament teams visible to participants` policy similarly uses `e.team_id = id`, which resolves `id` to the inner entry row instead of the outer team row. This breaks the intended participant visibility path for team records.

Both the archived applied payload and active local migration contain these unqualified comparisons. RLS is enabled and the policies are authenticated-only, so the issue is cross-account/cross-tournament exposure among authenticated users, not anonymous access. The proposed forward-only correction and disposable-database test plan are recorded in `docs/security/arena-tournament-rls-correlation-fix.md`.

This is a production authorization issue. It is not changed in this phase because the Supabase migration branch remains `MIGRATIONS_FAILED`; the correction must be applied only after migration recovery is approved and through a reviewed forward-only migration.

## Remaining statement-level candidates

Nine candidates remain unresolved after this phase:

1. `user_created_clubs_and_football_match_center` — major scope mismatch; local SQL adds multiple functions, tables, policies, grants, and indexes.
2. `nexora_arena_community_tournaments` — substantial function, policy, index, and grant differences.
3. `fix_arena_bracket_advancement` — local consolidation note versus applied function replacement.
4. `arena_private_match_evidence_storage` — local consolidation note versus applied private bucket/policies.
5. `secure_arena_solo_registration` — local consolidation note versus applied guarded registration RPC and direct-write revocation.
6. `arena_pubg_points_and_bracket_sessions` — local consolidation note versus applied bracket/points functions.
7. `harden_arena_tournament_permissions` — local consolidation note versus applied direct-write revocations and guarded create-team RPC.
8. `allow_story_media_storage_reservations` — live reserve/complete functions exist and support story-media/creator-drafts; the complete function matches the applied payload, while the reserve function includes later quota logic. The full sequence of function rewrites still needs a statement-level composition check.
9. `dm_requests_primary_inbox` — the live schema contains local-only block/update policies, and the live creator-inquiry functions plus direct-message update guard differ from the archived payload. The restrictive message-update guard is present, but the function-body and policy provenance need a dedicated review.

## Updated review count

- Phase 3 left 20 candidates requiring statement-level review after one earlier resolution.
- This phase documents 11 additional dispositions.
- Nine candidates remain unresolved.

These dispositions reduce the open review queue; they do not repair the Supabase migration ledger or make the production branch safe for migration repair.

## Current safety status

The Supabase main branch remains `MIGRATIONS_FAILED`. Keep the recovered ledger archive immutable. Do not run `db push`, `migration repair`, replay SQL, or alter the active migration directory based only on these dispositions. The canonical 258-version candidate and an independently tested recovery procedure are still required before production migration-history repair.
