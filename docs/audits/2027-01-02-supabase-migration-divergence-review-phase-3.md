# Supabase migration divergence review — phase 3

Date: 2027-01-02

## Scope

This review covers the 43 same-name divergent migration candidates left after the 10 priority candidates documented in the phase-two reconciliation report. It compares each repository candidate against the exact SQL payload recovered from the live `supabase_migrations.schema_migrations` ledger.

## Results

- 43 candidates reviewed.
- 22 become text-identical after removing SQL comments, collapsing whitespace, and normalizing whitespace around commas.
- 21 remain different after that normalization and require statement-level review.
- This is text comparison, not SQL semantic equivalence. No candidate was replayed.

## High-risk discrepancies

### Club and football match center

The local `user_created_clubs_and_football_match_center` candidate is 18,397 characters, while the applied ledger payload is 2,456 characters. The local file includes additional functions, tables, policies, indexes, and grants. This is a major scope mismatch and must not be replayed as a replacement for the applied payload.

### Arena tournament sequence

The local `nexora_arena_community_tournaments` candidate differs materially from its applied payload in functions, policies, indexes, and grants. The five follow-up applied payloads below have been replaced in the active local migration tree by 329-character consolidation notes:

- `fix_arena_bracket_advancement`
- `arena_private_match_evidence_storage`
- `secure_arena_solo_registration`
- `arena_pubg_points_and_bracket_sessions`
- `harden_arena_tournament_permissions`

The original applied payloads contain bracket function updates, a private match-evidence bucket and policies, guarded solo registration, PUBG points logic, and direct-write revocations. The consolidation notes are not equivalent migration payloads. Before any recovery, compare live function definitions, storage bucket configuration, policies, and grants.

### Messaging

The local `dm_requests_primary_inbox` candidate adds direct table revokes and policies absent from the applied payload, including a no-client-access policy for `dm_blocks` and an additional permissive message UPDATE policy. A separately inspected restrictive UPDATE policy remains in place and constrains the effective update predicate, but the provenance mismatch still needs a deliberate decision.

### Storage reservations

The applied `allow_story_media_storage_reservations` payload replaces the account-storage reserve/complete functions directly. The local candidate uses a dynamic DO block to inspect and rewrite existing function definitions. Compare the exact live function bodies before treating the local dynamic rewrite as equivalent.

### Other semantic candidates

The remaining differences include Academy rating/aggregate SQL, call lifecycle function/trigger logic, Sponsored Pin review audit history, Account Health user-facing metadata, squad creator deletion guards, squad subgroup membership and directory ACLs, broadcast visibility/realtime publication, reel-comment timestamp validation, and merchant order issue authorization.

The public-profile-by-ID candidate omits an explicit revoke from `anon` before re-granting EXECUTE to `anon` and `authenticated`. The resulting effective ACL may converge, but the function body and exact live ACL still need verification.

## Live catalog cross-check

A read-only catalog query found all 12 selected target tables and all 11 selected target functions. The selected tables had 29 policies in total. This confirms object-name presence only; it does not establish exact SQL-body, grants, trigger, or row-level behavior parity.

## Recommended recovery posture

1. Keep the canonical applied-ledger snapshot as the source of truth for historical payload evidence.
2. Keep active migration files unchanged until each remaining divergence has a statement-level disposition.
3. For Arena, club/football, messaging, storage, and broadcast candidates, verify final live function definitions, RLS policies, grants, triggers, storage configuration, and realtime publication membership.
4. Do not use `supabase db push`, `migration repair`, or replay SQL while the production branch remains `MIGRATIONS_FAILED`.
5. Treat the migration recovery process as a separately tested, reviewed operation. A catalog object existing is not evidence that the migration history is repaired.

## Safety record

- No active migration SQL file changed.
- No production database/schema/RLS/grant/data/migration-history changes.
- No `db push` or `migration repair`.
- No application rows read.
- Evidence is limited to repository SQL payloads and read-only PostgreSQL catalog/privilege metadata.


## Additional live RPC authorization review

A read-only `pg_proc` inspection added the following final-state checks:

- `arena_generate_bracket(uuid)` is SECURITY DEFINER with an empty search path, executable by authenticated only. Its live body checks organizer authority, locks the tournament, validates state and entry bounds, prevents duplicate fixture generation, and restricts supported formats.
- `arena_register_solo(uuid,text,text)` is SECURITY DEFINER with an empty search path, executable by authenticated only. It requires `auth.uid()`, an open solo tournament, validates registration deadlines and supported club selection, prevents duplicate player/club registration, and enforces capacity.
- `review_sponsored_pin_risk_v2(...)` is SECURITY DEFINER with an empty search path and is not executable by anon/authenticated. Its body requires `service_role`, validates reviewer/decision/reason, locks the review row, and records both cleared and disqualified outcomes in campaign audit history.
- `start_dm_conversation` and `respond_to_dm_request` are SECURITY DEFINER, authenticated-only functions. Both require `auth.uid()`; the start function checks block pairs, recipient DM privacy, trust/follow status, and hourly request limits; the response function checks participant and recipient authority and pending state. Their configured search path is `public, pg_temp`, so retain them for a dedicated hardening review; inspected table references are schema-qualified.
- `private.add_subgroup_creator_membership()` is a SECURITY DEFINER trigger with an empty search path. It inserts the subgroup creator membership. Its anon ACL bit does not itself make a private-schema trigger function callable as a public RPC.
- `get_nexora_call_push_secret()` is SECURITY DEFINER with an empty search path and is not executable by anon or authenticated.

These checks are final live-object evidence only. They do not prove migration history parity and do not authorize migration repair or replay.
