# Supabase security-definer ACL review — phase 6

**Review date:** 2027-01-02  
**Project:** `pmtoinszybenhdbggctk`  
**Scope:** Read-only catalog and Supabase security-issue review. No production permissions or settings were changed.

## Current catalog snapshot

A fresh read-only catalog query against `public.pg_proc` returned:

| Measure | Count |
|---|---:|
| SECURITY DEFINER functions in public | 213 |
| SECURITY DEFINER functions executable by anon | 20 |
| SECURITY DEFINER functions executable by authenticated | 144 |
| SECURITY DEFINER functions without an explicit function-level search_path setting | 0 |

The final row means every function in this inspected set has a `search_path` entry in `proconfig`; it does not prove that every function body is otherwise safe. Each body, delegated helper, resource authorization check, and dynamic-SQL path still requires review.

The Supabase security issue endpoint independently reported 20 anonymous-executable and 144 authenticated-executable SECURITY DEFINER functions. The 144 authenticated-executable count is a lint inventory, not a finding that all 144 are vulnerabilities.

## Anonymous execution disposition

Preserve anonymous execution for these six reviewed public contracts:

- `get_club_directory()`
- `get_open_sponsored_pin_campaigns(text,text,integer,integer)`
- `get_public_profile(text)`
- `get_public_profile_by_id(uuid)`
- `verify_edu_course_certificate(text)`
- `my_is_platform_admin()`

The remaining fourteen functions are candidates for revoking anonymous execution after checking exact overload signatures, application call sites, and trigger dependencies:

### Authenticated or privileged RPCs

- `admin_get_wallet_finance(integer,integer)`
- `enroll_in_free_edu_course(uuid)`
- `get_club_unread_counts()`
- `mark_channel_read(uuid)`
- `mark_club_channel_read(text)`
- `set_club_message_pin(uuid,boolean)`

### Trigger-only entry points

- `dispatch_nexora_call_push()`
- `dispatch_nexora_message_push()`
- `evaluate_account_health_after_auth_change()`
- `evaluate_account_health_after_report_change()`
- `evaluate_account_health_after_strike()`
- `guard_creator_payout_eligibility()`
- `notify_channel_members_of_update()`
- `open_finished_football_match_poll()`

Trigger bindings for the eight trigger-only functions were previously inspected and recorded in phase 5. Before any permission migration is applied, verify every function's exact identity signature and all trigger bindings against the current catalog. Do not infer safety from a function name alone.

### ACL provenance and trigger confirmation

A follow-up read-only `proacl` inspection distinguishes two cases that must not be treated identically:

- Three non-public RPCs have explicit `anon` grants but no `PUBLIC` grant: `admin_get_wallet_finance(integer,integer)`, `enroll_in_free_edu_course(uuid)`, and `mark_channel_read(uuid)`. Their targeted remediation is an explicit anonymous-role revoke, after call-site validation.
- The other eleven candidates carry a `PUBLIC EXECUTE` grant (and explicit role grants in the current ACL). Revoking only from `anon` would not remove the inherited PUBLIC permission. Their remediation must address PUBLIC and the explicit API-role grants, while preserving any required service-role execution and existing trigger bindings.

The live catalog confirmed these enabled trigger bindings:

| Function | Trigger table | Trigger |
|---|---|---|
| `dispatch_nexora_call_push()` | `public.call_invites` | `call_invites_push_notify` |
| `dispatch_nexora_message_push()` | `public.direct_messages` | `direct_messages_push_notify` |
| `evaluate_account_health_after_auth_change()` | `auth.users` | `account_health_evaluate_after_signup`; `account_health_evaluate_after_contact_confirmation` |
| `evaluate_account_health_after_report_change()` | `public.reports` | `account_health_evaluate_after_report` |
| `evaluate_account_health_after_strike()` | `public.account_strikes` | `account_health_evaluate_after_strike` |
| `guard_creator_payout_eligibility()` | `public.creator_payout_jobs`; `public.creator_payouts` | `creator_payout_jobs_require_eligibility`; `creator_payouts_require_eligibility` |
| `notify_channel_members_of_update()` | `public.channel_messages` | `channel_message_notify_members` |
| `open_finished_football_match_poll()` | `public.football_matches` | `football_match_finished_opens_poll` |

The catalog query returned the exact identity arguments listed above and confirmed the trigger rows are enabled. This narrows the grant plan, but the proposed revoke must still be exercised in a disposable database to prove trigger-driven operations continue to work under production-equivalent role and ownership conditions.

## Watch-completion RPCs remain a separate integrity issue

The authenticated RPCs below remain callable and accept client-supplied completion information:

- `record_nexora_post_watch(uuid,integer,integer,boolean)`
- `record_nexora_post_completion(uuid)`

The current client changes reduce ordinary UI exposure but do not prevent a modified authenticated client from invoking these RPCs. Their remediation requires a server-authoritative playback-session design and carefully tested removal or hardening of the legacy RPC entry points. Do not solve this by merely changing table grants: the inspected watch and completion tables already have RLS protections that block direct client writes under the reviewed policies.

## Other current security warnings

- Supabase Auth leaked-password protection is disabled.
- `pg_net` is installed in the `public` schema.
- The security issue endpoint reports no critical-severity finding at the requested warning threshold, but the warning findings above remain open.

These are separate changes: Auth configuration requires an explicit project setting change; moving `pg_net` requires extension dependency and function-reference analysis. Neither should be bundled into a blind ACL migration.

### `pg_net` schema warning — catalog nuance

A read-only follow-up found that `pg_extension.extnamespace` records `public` for `pg_net` 0.20.4, which explains the advisor warning. However, the inspected extension-owned relation objects are in the `net` schema (three relation objects), and the exposed HTTP functions (`net.http_get`, `net.http_post`, `net.http_delete`, and `net.http_collect_response`) are also in `net`. Application function definitions reference `net.http_*` from `public.dispatch_nexora_call_push()` and `public.dispatch_nexora_message_push()`; `extensions.grant_pg_net_access()` also references the net functions.

This is not enough evidence to run `ALTER EXTENSION ... SET SCHEMA` or change any schema placement. The extension metadata namespace and actual member-object placement need to be reconciled against the installed extension's relocation behavior and Supabase's supported configuration. Keep the linter warning open and preserve the current call paths until that is established.

## Required validation before remediation

1. Resolve the migration-ledger recovery blocker and establish the canonical forward-only migration sequence.
2. Capture exact function identity arguments and current ACLs immediately before preparing the migration.
3. Re-check the six intentionally public contracts and all application call sites.
4. Test that anonymous direct RPC calls to each of the fourteen candidates are denied.
5. Test authenticated calls still work where intended and that trigger-driven workflows still fire.
6. Verify trigger execution after revocation in a disposable database using the same owner/role conditions as production.
7. Confirm the watch-completion RPCs cannot be used to forge metrics after the replacement session flow is deployed.
8. Re-run Supabase security issues and compare exact affected functions after changes.

## Safety record

- This phase is documentation and read-only catalog analysis only.
- No production database mutation, grant change, Auth setting change, extension move, migration repair, or replay was performed.
- The production migration branch remains `MIGRATIONS_FAILED`; no database migration should be applied until recovery is validated.
