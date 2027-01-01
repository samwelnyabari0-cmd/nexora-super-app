# Supabase migration reconciliation — phase 2 read-only findings

Date: 2027-01-02  
Project: `pmtoinszybenhdbggctk` (`supabase-aureolin-compass`)  
Repository: `samwelnyabari0-cmd/nexora-super-app`

## Safety boundary

This is a read-only investigation record. The work for this report used repository reads, Supabase project/migration/branch metadata, and SELECT-only PostgreSQL catalog queries.

- No DDL or DML was executed.
- No production schema, table data, RLS policy, function, grant, or migration-history row was changed.
- No `db push`, `migration repair`, branch reset, or branch merge was run.
- The recovered SQL under `supabase/migration-recovery/` remains evidence only; it is not an executable migration directory.

## Current authoritative status

- Supabase project status: `ACTIVE_HEALTHY`.
- Supabase main branch status: `MIGRATIONS_FAILED` (last updated 2026-11-11 13:32:39 UTC).
- Live migration ledger: 258 rows, 258 distinct version identifiers, one retained SQL payload per row.
- Active repository migration directory: 239 SQL files, 228 unique timestamp prefixes, 9 duplicate timestamp groups involving 20 files.
- Latest applied ledger version: `20261230142645`.
- Latest local migration prefix: `20261230280000`.

The database being ACTIVE_HEALTHY does not mean its migration branch history is repaired. The branch failure status remains unresolved.

## Recovered archive and mismatch classification

The PR #711 recovery archive remains internally verified:

- 140 applied ledger payloads match repository SQL by the documented Git blob SHA-1 variants.
- 118 applied payloads are retained in the two recovery JSON files; all 118 were read back and matched the live ledger SQL exactly, and all 118 Git blob SHA-1 checks passed.
- 61 applied rows have a same-name local candidate with different SQL. The recorded comparison categories are: 5 normalized-exact, 2 local strict prefixes (truncated relative to the ledger), 1 local extra suffix, and 53 internally divergent.
- 44 local files have no same-name ledger migration. Six of those match an applied ledger payload by content under a different name; 38 have neither a same-name nor exact-body match.
- Across all local files, only 51 timestamp prefixes exactly match applied versions; 207 applied versions are absent from the active directory and 188 local version prefixes are absent from the ledger. There are 144 same-name migrations with timestamp drift.

These are different comparison dimensions: a matching SQL body under a different timestamp/name does not repair the CLI version mismatch, and a missing version prefix does not prove a local file is unapplied.

## Live object probes for unmatched local files

I checked representative SQL effects from the unmatched local migration cohort against PostgreSQL catalogs. The following object groups were present in the live database:

- Post engagement: `increment_post_views`, like/unlike/comment/share RPCs, and the post-like/comment tables.
- Notification behavior: notification trigger functions/triggers, the notifications delete policy, and the notifications table's Realtime publication membership.
- Wallet: `wallet_txns` and its owner-read policy.
- Clubs and Academy: club membership/message/event/read objects, club pin/unread RPCs, Academy community-feed RPC, and post view/save tables.
- Feed and storage: feed-session tables/RPCs, daily media upload functions/table, account-storage quota functions, and storage reservation helpers.
- Promotions and calls: boost campaign/impression tables and the associated campaign RPCs; push-subscription table; broadcast-channel tables and media helper functions.
- Collaboration and channel insights: collaboration-invite notification function, channel message seen-count functions, and channel media-reference helpers.

Important limitation: these probes establish that selected object names exist, not that the local migration SQL was applied byte-for-byte, that all definitions are equivalent, or that every policy/trigger/grant behaves identically. Several objects have clearly evolved since the older local files. The correct classification for these files remains “effect observed / migration provenance unresolved” until definitions, grants, policies, triggers, and relevant data semantics are compared.

## Confirmed discrepancy: accepted-DM block RPCs

The local file `supabase/migrations/20261227150000_secure_accepted_dm_blocking.sql` defines:

- `public.get_dm_block_status(uuid)`
- `public.block_dm_contact(uuid)`
- `public.unblock_dm_contact(uuid)`

Read-only catalog inspection found all three functions absent from the live database, in every schema checked. The underlying `public.dm_blocks` table does exist, with RLS enabled, no direct SELECT privilege for `anon`, and no direct SELECT/INSERT/UPDATE/DELETE privileges for `authenticated` (anon write privileges were not separately probed).

The Messages route calls those exact RPC names for status, block, and unblock actions. Those calls cannot succeed against the current database while the functions remain absent.

There is an active `manage-user-blocks` Edge Function (version 1, JWT verification enabled). Its deployed implementation authenticates the bearer token and uses a service-role client for the private `dm_blocks` table. It supports listing the current user's blocked IDs and basic block/unblock writes. It does not expose the missing pair-status RPC, nor does its current implementation hide the corresponding DM conversation and pending creator inquiries in the same way as the local migration's `block_dm_contact` function. It is therefore not a complete drop-in replacement for the Messages route's three RPCs.

This is a high-confidence application/database contract gap. It is not proof that the entire local migration should be blindly applied: the existing table and other DM workflows came from already-applied migrations, and the branch history remains failed. Resolve this specific gap through a separately reviewed implementation after the migration-history recovery plan is approved; do not execute the historical local file directly.

## Safe next sequence

1. Keep `supabase/migration-recovery/` as the immutable evidence archive.
2. Build a separate canonical *candidate* containing one exact payload for each of the 258 applied ledger versions. Use the ledger version as the version key and verify every candidate file against its recorded Git blob SHA-1. Do not place the candidate in `supabase/migrations/` yet.
3. For each of the 61 same-name SQL divergences, compare the full local and ledger SQL and record the exact changed statements/objects; do not overwrite either side.
4. For the 38 local files with no same-name or exact-body ledger counterpart, classify each as superseded, equivalent effect present, missing effect, or unresolved by comparing live definitions, policies, triggers, grants, and schema/data invariants—not filenames alone.
5. Resolve the DM block RPC contract as its own reviewed application/database fix. Keep the browser-facing table grants revoked; any replacement must preserve authenticated identity verification and server-side access to private block rows.
6. Only after the candidate is complete and reviewed should a separate reconciliation PR propose changes to the active migration directory. Re-check the exact Supabase CLI migration-list semantics against a disposable local/test environment first.
7. Do not use `db push`, `migration repair`, or production branch merge until the canonical candidate and the original failed-branch state have an explicit, reviewed recovery procedure.

## Outcome

The archive is recovered and verified; the migration history is not repaired. The first live-catalog pass shows that many object names referenced by apparently unmatched local migrations are present in the live database, but their provenance and definition parity remain unresolved. One concrete missing RPC contract has been identified in accepted-DM blocking. Production remains untouched.
