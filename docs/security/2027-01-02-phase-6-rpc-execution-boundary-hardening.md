# Phase 6 — RPC execution-boundary hardening review

Date: 2027-01-02  
Project: `pmtoinszybenhdbggctk`  
Repository: `samwelnyabari0-cmd/nexora-super-app`

## Purpose and scope

This phase records a fresh, read-only production inspection of the anonymous-executable SECURITY DEFINER RPC findings. It is a review artifact only. It does not change grants, functions, Auth configuration, extensions, or migration history.

The main branch remains `MIGRATIONS_FAILED`; its preview project reports `ACTIVE_HEALTHY`. Do not apply this SQL to production until migration recovery is complete and the exact target schema has been recreated and tested in a disposable database.

## Fresh findings

Supabase's current security issue report still reports 20 SECURITY DEFINER functions executable by `anon`. The six public contracts below are intentionally public and must retain anonymous access:

- `get_club_directory()`
- `get_open_sponsored_pin_campaigns(text,text,integer,integer)`
- `get_public_profile(text)`
- `get_public_profile_by_id(uuid)`
- `verify_edu_course_certificate(text)`
- `my_is_platform_admin()`

The remaining fourteen functions have no anonymous use case. Six are signed-in operations and eight are trigger entry points. Their current function definitions are SECURITY DEFINER; the signed-in functions include identity/authority checks in their bodies. A fresh `pg_trigger` catalog query confirmed all eight trigger functions are bound to ten live triggers:

| Trigger function | Live trigger binding(s) |
|---|---|
| `dispatch_nexora_call_push()` | `call_invites_push_notify` on `call_invites` (after insert, ringing only) |
| `dispatch_nexora_message_push()` | `direct_messages_push_notify` on `direct_messages` (after insert, non-self message) |
| `evaluate_account_health_after_auth_change()` | Signup insert and contact-confirmation update triggers on `auth.users` |
| `evaluate_account_health_after_report_change()` | `account_health_evaluate_after_report` on `reports` (after insert or status update) |
| `evaluate_account_health_after_strike()` | `account_health_evaluate_after_strike` on `account_strikes` (after insert) |
| `guard_creator_payout_eligibility()` | Eligibility triggers on `creator_payouts` (before insert) and `creator_payout_jobs` (before insert or status update) |
| `notify_channel_members_of_update()` | `channel_message_notify_members` on `channel_messages` (after insert) |
| `open_finished_football_match_poll()` | `football_match_finished_opens_poll` on `football_matches` (after insert or status update) |

Trigger invocation is performed by PostgreSQL and does not require API roles to have direct EXECUTE grants. The actual event side effects must still be exercised after ACL changes in a disposable database.

The current watch RPC inspection also reconfirmed that:
- `record_nexora_post_watch(uuid,integer,integer,boolean)` accepts client-supplied seconds, replay count, and completion boolean.
- `record_nexora_post_completion(uuid)` inserts a completion and increments the post aggregate based on an authenticated caller, without proving a playback session.
- Both are authenticated-executable SECURITY DEFINER functions. The client-side UI cleanup does not prevent direct RPC invocation.

## Candidate targeted ACL migration — NOT APPLIED

The following is a candidate for disposable-database validation. It removes the implicit PUBLIC/anonymous execution path only for the fourteen non-public functions. It then restores explicit authenticated access to the six signed-in RPCs. The eight trigger functions retain their ten trigger bindings; test this against every trigger before any production application.

```sql
begin;

-- Signed-in operations: no anonymous or PUBLIC execution.
revoke execute on function public.admin_get_wallet_finance(integer, integer) from public, anon;
revoke execute on function public.enroll_in_free_edu_course(uuid) from public, anon;
revoke execute on function public.get_club_unread_counts() from public, anon;
revoke execute on function public.mark_channel_read(uuid) from public, anon;
revoke execute on function public.mark_club_channel_read(text) from public, anon;
revoke execute on function public.set_club_message_pin(uuid, boolean) from public, anon;

-- Restore the intended authenticated API contract explicitly.
grant execute on function public.admin_get_wallet_finance(integer, integer) to authenticated;
grant execute on function public.enroll_in_free_edu_course(uuid) to authenticated;
grant execute on function public.get_club_unread_counts() to authenticated;
grant execute on function public.mark_channel_read(uuid) to authenticated;
grant execute on function public.mark_club_channel_read(text) to authenticated;
grant execute on function public.set_club_message_pin(uuid, boolean) to authenticated;

-- Trigger-only entry points: no direct API-role execution.
revoke execute on function public.dispatch_nexora_call_push() from public, anon, authenticated;
revoke execute on function public.dispatch_nexora_message_push() from public, anon, authenticated;
revoke execute on function public.evaluate_account_health_after_auth_change() from public, anon, authenticated;
revoke execute on function public.evaluate_account_health_after_report_change() from public, anon, authenticated;
revoke execute on function public.evaluate_account_health_after_strike() from public, anon, authenticated;
revoke execute on function public.guard_creator_payout_eligibility() from public, anon, authenticated;
revoke execute on function public.notify_channel_members_of_update() from public, anon, authenticated;
revoke execute on function public.open_finished_football_match_poll() from public, anon, authenticated;

commit;
```

Do not run this candidate until tests confirm all ten trigger bindings still fire under normal inserts/updates and no application code calls the trigger functions directly. Verify the six authenticated functions remain callable by valid signed-in users and reject anonymous callers. Also verify that the six public contracts remain callable by anon.

## Required disposable-database tests

1. Snapshot all 20 function ACLs before applying the candidate.
2. Apply the candidate in a transaction on a disposable database cloned from the reconciled schema.
3. Assert the six public functions remain executable by anon.
4. Assert the six signed-in functions are not executable by anon and remain executable by authenticated.
5. Assert the eight trigger-only functions are not executable by anon or authenticated.
6. Exercise each trigger through its real table event and verify its expected side effect.
7. Exercise admin-only and membership-only signed-in RPCs as an ordinary authenticated user and as an authorized user; preserve the existing body-level authorization checks.
8. Run the full repository database and application test suites, then re-run Supabase security issues and confirm the anonymous SECURITY DEFINER finding count falls from 20 to 6.

## Watch-completion remediation remains separate

Do not attempt to solve watch integrity by merely revoking table writes: the inspected watch-signal table already has authenticated SELECT-only privileges, and the completion table's RLS has no client write policy. The remaining bypass is the two authenticated SECURITY DEFINER RPCs.

A correct follow-up design needs server-issued playback sessions, server timestamps, monotonic progress validation, replay/rate limits, access checks, and an atomic unique completion transition. The server must derive completion from the stored post duration; never accept a client completion boolean or client-reported watch seconds as proof. A 90% threshold is a proposed product rule, not yet a validated implementation. Revoke the legacy authenticated RPC entry points only after a replacement endpoint and app rollout are ready, to avoid breaking analytics or feed behavior.

## Other security findings — unchanged

- Leaked-password protection is disabled in Supabase Auth. This is a project-level setting change and needs its own controlled rollout.
- `pg_net` is installed in `public`. Moving it requires dependency and extension-version review; do not relocate it blindly.
- The authenticated SECURITY DEFINER warning covers 144 functions. This aggregate count is not proof of 144 vulnerabilities. Continue per-function authorization and search-path review.

## Safety disposition

- Read-only production inspection only.
- No production ACL, function, Auth, extension, or migration changes.
- No migration repair or `db push`.
- This document is not evidence that the candidate SQL has passed tests.
