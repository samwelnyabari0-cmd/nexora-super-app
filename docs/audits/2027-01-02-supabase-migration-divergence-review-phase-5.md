# Supabase migration divergence review — phase 5 evidence update

Date: 2027-01-02
Project: `pmtoinszybenhdbggctk`

## Scope and safety

This phase re-reads the live migration ledger payloads and compares them with the active local migration files and selected live catalog objects for the nine candidates left after phase 4.

The Supabase project API currently reports `ACTIVE_HEALTHY`. The project's default `main` branch still reports `MIGRATIONS_FAILED`. Project reachability is not evidence that migration history is repaired.

All database work in this phase was read-only. No application rows were read or changed. No DDL, DML, RLS policy, grant, function, storage, publication, or migration-ledger changes were made. No `db push`, migration repair, replay, or branch merge was run.

## Ledger payload recovery

The nine archived ledger entries were read directly from `supabase_migrations.schema_migrations`, including their `statements` arrays.

Eight entries retain full SQL payloads. The remaining entry, `user_created_clubs_and_football_match_center`, retains only a 2,456-character staging wrapper. That wrapper decodes SQL from `private._nexora_migration_stage`, executes the decoded statements, and drops the staging table. The ledger row does not retain the staged SQL itself.

This confirms the important distinction: the applied ledger is the source of truth for the wrapper that ran, but it cannot by itself recover the staged payload that wrapper executed.

## 1. `user_created_clubs_and_football_match_center` — unresolved staged-payload provenance

- Active local candidate: 18,397 characters.
- Archived applied-ledger payload: 2,456 characters, a dynamic staging wrapper only.
- The local file contains the public/private club ownership and invitation flow, football cache tables, and provider-neutral sync functions.
- Live catalog inspection confirms `create_club`, `accept_club_invitation`, the club membership helpers, and the football sync tables/policies exist.
- The live `get_club_directory()` returns later-added avatar and cover fields beyond the local candidate's directory projection.
- The live ownership guard also permits the approved transaction-local ownership-transfer path, whereas the local candidate's initial guard is stricter.

Disposition: unresolved. Live object presence and later refinements show that related effects were applied, but they do not reconstruct the missing staged SQL or establish the full historical statement order. Search repository history and available deployment artifacts for the staged payload. Do not substitute the 18,397-character local file for the wrapper in the canonical historical ledger.

## 2. `nexora_arena_community_tournaments` and five follow-up migrations — consolidated local sequence, semantic review still required

The archived applied payloads are available for all six entries:

| Migration | Archived SQL characters | Active local file |
|---|---:|---|
| `nexora_arena_community_tournaments` | 27,684 | 28,543-character foundation |
| `fix_arena_bracket_advancement` | 2,927 | 329-character consolidation note |
| `arena_private_match_evidence_storage` | 1,431 | 329-character consolidation note |
| `secure_arena_solo_registration` | 1,530 | 329-character consolidation note |
| `arena_pubg_points_and_bracket_sessions` | 4,828 | 329-character consolidation note |
| `harden_arena_tournament_permissions` | 3,087 | 329-character consolidation note |

The local foundation file contains the corresponding bracket, evidence-storage, solo-registration, PUBG-points, and guarded-team-creation objects that the five later applied migrations introduced or replaced. Live catalog inspection confirms these final-state objects exist:

- `public.arena_generate_bracket(uuid)` — organizer-gated, locked tournament, knockout and PUBG placement branches, duplicate fixture prevention, bye advancement, and tournament-state update.
- `public.arena_register_solo(uuid,text,text)` — authenticated solo registration, deadline/capacity checks, supported football club selection and duplicate prevention.
- `public.arena_update_pubg_points(uuid,uuid,integer,integer)` — organizer-gated PUBG scoring and standings projection.
- `public.arena_create_team(uuid,text,uuid[])` — authenticated captain, team-size, registration deadline, duplicate membership, and capacity checks.
- The private `arena-match-evidence` storage bucket policies for participant uploads and submitter/organizer reads.

Disposition: the active local tree consolidates later applied effects into the foundation file instead of preserving the five historical follow-up payloads. This is not yet a canonical replay sequence. The final live functions and storage policies must be compared statement-by-statement against the archived follow-up payloads, and the Arena RLS correlation defect documented in `docs/security/arena-tournament-rls-correlation-fix.md` must be fixed through a separately tested forward-only migration after recovery.

## 3. `allow_story_media_storage_reservations` — dynamic local rewrite versus direct applied function replacement

- Active local candidate: 1,715 characters.
- Archived applied SQL: 6,055 characters.
- The applied payload directly replaces `reserve_account_storage` and `complete_account_storage_upload`.
- The local candidate dynamically reads the existing function definitions and rewrites their bucket allowlists.
- Live inspection confirms both functions exist and the completion function matches the archived applied payload. The reserve function contains later quota logic, so the live state reflects a subsequent function evolution.

Disposition: unresolved until the complete applied function-replacement sequence is compared with the local dynamic rewrite and later quota migrations. Do not replace the live functions with the local dynamic block without proving that all quota and bucket rules are preserved.

## 4. `dm_requests_primary_inbox` — archived workflow plus later live hardening

- Active local candidate: 29,657 characters.
- Archived applied SQL: 27,711 characters.
- The archived payload includes DM conversation/request lifecycle, creator inquiries, request response functions, message notification handling, and a direct-message update guard.
- Live catalog inspection confirms `respond_to_dm_request(uuid,text)`, `start_dm_conversation(uuid,text)`, creator-inquiry functions, the direct-message participant SELECT policy, accepted-conversation recipient UPDATE restrictions, and the restrictive direct-message update guard are present.
- The live `respond_to_dm_request` includes a recipient-authorized block action that inserts a `dm_blocks` row before hiding the request.
- The local candidate contains additional block/update policies whose provenance differs from the archived applied payload.

Disposition: unresolved. The effective restrictive update policy is present, but the local and archived function/policy sequence must be reconciled as a whole. Preserve the no-client-access boundary around private block records and verify that the response/block workflow cannot be bypassed by direct table writes.

## Reconfirmed production security issue: watch completion

The live `record_nexora_post_watch` function still accepts client-provided watch seconds and a client-provided completion flag. It adds up to 15 seconds after an eight-second interval and accepts a completion increment after a 30-second interval. A modified authenticated client can therefore overstate watch time or submit a completion claim directly. The separate `record_nexora_post_completion` RPC also increments completion metrics without server-proven playback.

The client-side completion calls removed in PR #729 reduce normal-client exposure but do not secure these callable database functions. A forward-only permission and server-authoritative validation change remains required.

## Updated disposition

The nine candidates remain in the statement-level queue. This phase recovered the eight full applied SQL payloads, confirmed the staged-wrapper limitation for the ninth, and verified important final-state Arena, club, story-storage, and messaging objects. It does not certify a safe replay order or repair migration history.

## Next safe steps

1. Search Git history, CI artifacts, and deployment artifacts for the staged club/football SQL payload.
2. Compare each archived Arena follow-up's exact function/policy statements with the consolidated local foundation and current live definitions; preserve the original sequence in a canonical recovery candidate.
3. Finish the story-storage function composition review against the later quota migrations.
4. Finish the DM workflow, block-table ACL, trigger, policy, and function-grant provenance review.
5. Build and test the canonical 258-version migration candidate in a disposable environment, then independently validate the recovery procedure before any production migration repair.

## Safety record

- Project API status: `ACTIVE_HEALTHY`.
- Default main branch status: `MIGRATIONS_FAILED`.
- No production database mutation.
- No active migration file changed.
- No migration repair, replay, `db push`, or merge.
- No claim that the nine-candidate queue or production security issues are resolved.


### Additional Git-history evidence for the staged club payload

The commit that introduced the applied-version filename (`5986d024d0212bc57da6015774079b217b6b6a3a`) added the 18,397-character file as a new path. Its parent commit already contained the same SQL under the earlier filename `20261122200000_user_created_clubs_and_football_match_center.sql`; both paths resolve to the same Git blob SHA `e7c1dd611a1d14a23f0d8751d58f0ea9ccaf89a5`.

This establishes that the local SQL candidate predates the filename-alignment commit and was not newly authored as a post-incident reconstruction. It makes the file a stronger candidate for the staged payload, but it still does not prove that its exact bytes were the payload placed in `private._nexora_migration_stage` at execution time. The staging table was dropped by the wrapper, and no retained payload/hash reference has been found. Keep the disposition unresolved until an execution artifact or equivalent cryptographic evidence links that blob to the staged payload.


### Additional execution-path ACL check

The completion/watch table ACLs were inspected separately from the RPC grants:

- `user_media_post_watch_signals` has RLS enabled; authenticated clients have SELECT only and no direct INSERT, UPDATE, or DELETE privilege.
- `user_media_post_completions` has RLS enabled and an authenticated own-row SELECT policy. Although the role ACL includes table write bits, there is no INSERT/UPDATE/DELETE policy, so direct client row writes are blocked by RLS under the inspected state.
- `record_nexora_post_watch` and `record_nexora_post_completion` remain executable by authenticated users and are SECURITY DEFINER functions.

This narrows the practical completion-integrity gap: direct table writes are not the bypass; the authenticated SECURITY DEFINER RPCs are. The remediation must revoke or harden those RPC entry points, not merely tighten table grants.


The repository chronology is now clearer: commit `963a448c5fdf181d1c25f1b420d196357476a4b3` first added the 18,397-character SQL under the `20261122200000` filename at 20:00 UTC; commit `5986d024d0212bc57da6015774079b217b6b6a3a` added the applied-version filename at 20:02 UTC using the same blob; commit `423a09c296ca35160ffa0d3a5c6050344b78c7bc` then removed the duplicate old filename. The private staging table is absent from the live catalog. This timeline is consistent with the local SQL being the payload staged for execution, but it is still not a cryptographic record of the bytes that were loaded into the temporary table.


## Additional Supabase security-advisor review

A fresh security check completed with no findings at the `critical` threshold. At the `warning` threshold it reported:

- 20 public-schema SECURITY DEFINER functions executable by `anon`.
- 144 public-schema SECURITY DEFINER functions executable by `authenticated`.
- Leaked-password protection disabled in Supabase Auth.
- The `pg_net` extension installed in the `public` schema.

The 20 anonymous-executable functions were inspected individually. Six have an intentional public-facing contract and explicit data scoping in their bodies:

- `get_club_directory()` — returns public clubs or clubs the caller is an active member of.
- `get_open_sponsored_pin_campaigns(...)` — returns confirmed, active public sponsored-pin campaigns.
- `get_public_profile(text)` and `get_public_profile_by_id(uuid)` — enforce discoverability/public-profile predicates and return private settings only to the profile owner.
- `verify_edu_course_certificate(text)` — validates a 32-character hexadecimal verification code and returns certificate verification fields.
- `my_is_platform_admin()` — returns false when `auth.uid()` is null.

Fourteen are non-public or defense-in-depth hardening candidates, not automatically confirmed data-exposure vulnerabilities:

- Admin or authenticated-only operations: `admin_get_wallet_finance`, `enroll_in_free_edu_course`, `get_club_unread_counts`, `mark_channel_read`, `mark_club_channel_read`, and `set_club_message_pin`. Their inspected bodies include an authenticated-user or membership/admin check, but anon EXECUTE is unnecessary.
- Trigger-only functions with default PUBLIC EXECUTE ACLs: `dispatch_nexora_call_push`, `dispatch_nexora_message_push`, the three `evaluate_account_health_after_*` functions, `guard_creator_payout_eligibility`, `notify_channel_members_of_update`, and `open_finished_football_match_poll`. These should not be directly executable by API roles; their trigger bindings can be retained while direct EXECUTE is revoked.

The 144 authenticated-executable SECURITY DEFINER functions require a separate function-by-function authorization review; this aggregate lint count does not mean all 144 are defective. SECURITY DEFINER functions are often deliberate RPC boundaries, but each must verify caller identity and resource authority and use a safe search path.

Disposition: record a forward-only ACL-hardening migration proposal for the fourteen candidates after checking trigger dependencies and existing grants. Do not blindly revoke all anonymous EXECUTE privileges: the six public-facing contracts above are intentional. The password-protection setting and extension schema also need separate change planning because they are project-wide configuration/dependency changes. No grants, Auth settings, or extension schemas were changed in this phase.


A further storage catalog check confirmed the live arena-match-evidence bucket exists and is private, with a 10 MiB per-object limit and an allowlist of JPEG, PNG, and WebP. This verifies the bucket's current configuration in addition to the two authenticated participant/organizer storage policies; it does not by itself establish the historical replay order.
