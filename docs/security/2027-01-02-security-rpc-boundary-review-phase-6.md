# NEXORA security RPC boundary review — phase 6

Date: 2027-01-02
Project: `pmtoinszybenhdbggctk`
Repository baseline: `main` at `6f8975b8ba6160cd0a32d05e253cde2f05b59f96`

## Scope and safety

This phase re-read live function definitions, effective role EXECUTE privileges, and trigger bindings for the fourteen anonymous-executable SECURITY DEFINER candidates, plus the two watch-completion RPCs. All database operations in this phase were read-only. No production grant, function, Auth setting, extension, or migration ledger was changed.

The main branch still reports `MIGRATIONS_FAILED`. Do not apply this proposal to production until migration recovery has a tested canonical sequence.

## Verified direct-execution boundary

The following six functions are intentional public contracts and must retain their anonymous access unless their product contract is separately redesigned:

- `get_club_directory()`
- `get_open_sponsored_pin_campaigns(text,text,integer,integer)`
- `get_public_profile(text)`
- `get_public_profile_by_id(uuid)`
- `verify_edu_course_certificate(text)`
- `my_is_platform_admin()`

Do not use a blanket `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon`. That would break these public use cases.

### Six authenticated-only RPCs with unnecessary anon EXECUTE

Live definitions confirm authentication or membership/administrator checks. Preserve authenticated access, remove anonymous access:

- `admin_get_wallet_finance(integer,integer)` — requires `auth.uid()` and platform-admin status.
- `enroll_in_free_edu_course(uuid)` — requires a signed-in learner and a published free course.
- `get_club_unread_counts()` — scopes results to `auth.uid()` active memberships.
- `mark_channel_read(uuid)` — requires a signed-in channel member or owner.
- `mark_club_channel_read(text)` — delegates membership validation to `private.is_club_member`.
- `set_club_message_pin(uuid,boolean)` — delegates authorization to `private.can_manage_club_events`.

### Eight trigger-only functions with unnecessary API-role EXECUTE

Live catalog inspection verified these trigger bindings:

| Function | Trigger | Table / event |
|---|---|---|
| `dispatch_nexora_call_push()` | `call_invites_push_notify` | `call_invites` AFTER INSERT, ringing |
| `dispatch_nexora_message_push()` | `direct_messages_push_notify` | `direct_messages` AFTER INSERT |
| `evaluate_account_health_after_auth_change()` | account-health auth trigger | `auth.users` INSERT / confirmation updates; verify trigger in auth schema during migration test |
| `evaluate_account_health_after_report_change()` | `account_health_evaluate_after_report` | `reports` INSERT / status update |
| `evaluate_account_health_after_strike()` | `account_health_evaluate_after_strike` | `account_strikes` AFTER INSERT |
| `guard_creator_payout_eligibility()` | two payout eligibility triggers | `creator_payouts` INSERT; `creator_payout_jobs` INSERT / status update |
| `notify_channel_members_of_update()` | `channel_message_notify_members` | `channel_messages` AFTER INSERT |
| `open_finished_football_match_poll()` | `football_match_finished_opens_poll` | `football_matches` INSERT / status update |

Trigger invocation does not require API clients to have direct EXECUTE on the trigger function. The forward migration should revoke direct execution from `PUBLIC`, `anon`, and `authenticated` for these eight exact signatures while preserving trigger bindings. Validate trigger execution under the owning role and ensure the function owner remains unchanged.

Important: the auth-user trigger must be verified in `auth` schema rather than inferred from the public-schema trigger query; confirm its exact binding in the disposable database before including it in the final migration.

## Proposed ACL migration shape

This is a proposal only, not an applied migration. Use exact signatures and schema-qualify all functions. Revoke from `PUBLIC` as well as the named API roles because PUBLIC grants are inherited.

```sql
-- Authenticated-only RPCs: remove anonymous access, retain signed-in access.
REVOKE EXECUTE ON FUNCTION public.admin_get_wallet_finance(integer, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.enroll_in_free_edu_course(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_club_unread_counts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_channel_read(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_club_channel_read(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_club_message_pin(uuid, boolean) FROM PUBLIC, anon;

-- Trigger-only functions: no direct execution by API roles.
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_call_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_message_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_auth_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_report_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_strike() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_creator_payout_eligibility() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_channel_members_of_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.open_finished_football_match_poll() FROM PUBLIC, anon, authenticated;
```

Do not apply the block until the auth-schema trigger binding is verified and the disposable-database tests below pass. If any legitimate backend caller relies on direct API-role EXECUTE, replace that call path first.

## Watch completion: confirmed live vulnerability boundary

Live definitions confirm:

- `record_nexora_post_watch(uuid,integer,integer,boolean)` is SECURITY DEFINER and executable by `authenticated`, but not `anon`.
- It accepts client-controlled watch seconds, replay count, and completion boolean. It rate-limits increments by elapsed wall time but does not prove playback position or session continuity.
- `record_nexora_post_completion(uuid)` is SECURITY DEFINER and executable by `authenticated`, but not `anon`. It inserts a unique completion and increments the post aggregate without proving playback.
- Watch-signal table RLS has no client write policy; the RPC is the effective write boundary. Completion-table RLS likewise prevents direct row writes in the inspected state. The exploitable path is the callable SECURITY DEFINER RPC, not direct table DML.
- PR #729 removed normal UI completion calls, but that does not prevent a modified authenticated client from calling the RPC.

### Required design before rollout

1. Create a server-owned playback session with an unpredictable identifier and server timestamps.
2. Derive the user from a validated JWT, never from a request-supplied user ID.
3. Store session state in a private schema inaccessible to API roles.
4. Accept playback heartbeats only for an issued session and validate monotonic position, elapsed time, allowed seek/replay behavior, post visibility, and session expiry.
5. Derive completion server-side from authoritative post duration; never accept `p_completed` from the client.
6. Enforce unique completion per user/post and atomically update aggregate and affinity metrics.
7. Add replay, concurrency, rate-limit, and duplicate-request protection.
8. Preserve existing view/retention behavior while clients transition to the new endpoint.

Do not simply revoke the two existing RPCs until the replacement endpoint is deployed and all supported clients have a compatible path. Otherwise watch analytics or feed behavior may silently stop working. Also, server-side validation raises the cost of manipulation but cannot prove human attention against a sophisticated real-time bot.

## Disposable-database acceptance tests

- Anonymous calls to the six authenticated-only RPCs fail with permission denied.
- Authenticated valid member/admin calls retain existing behavior; unauthorized users remain denied by the function's own checks.
- All eight trigger functions reject direct API-role RPC calls.
- Every verified trigger still fires under its original table event and writes/sends the expected effect.
- Trigger ownership, SECURITY DEFINER status, and safe search_path remain unchanged.
- Six intentional public contracts remain callable by anon and return only their intended public data.
- Authenticated direct calls to legacy watch/completion RPCs are blocked only after replacement endpoint compatibility is proven.
- Forged watch seconds, replay counts, completion flags, stale sessions, replayed nonces, parallel sessions, inaccessible posts, and duplicate completions are rejected or safely deduplicated.
- Verify exact completion threshold against short and long media, including live/unknown duration behavior.

## Other security findings

- Supabase security issues still report leaked-password protection disabled. This is an Auth project setting and requires a separate operational change with sign-in/reset regression testing.
- `pg_net` remains installed in `public`. Moving it requires checking extension dependencies and all function references first; do not relocate it as part of this ACL patch.
- The advisor's 144 authenticated-executable SECURITY DEFINER count is a lint aggregate, not proof of 144 vulnerabilities. Review each exposed function's caller identity, resource-level authorization, search_path, and intended API contract.

## Phase 6 disposition

- Read-only live RPC/ACL review: completed for the listed functions.
- Trigger binding verification: completed for seven public-schema trigger functions; auth.users binding still requires exact auth-schema verification.
- Proposed narrow ACL change: documented, not applied.
- Watch-completion server-authoritative design: documented, not implemented.
- Production database mutation: none.
- Migration recovery blocker: remains active.
