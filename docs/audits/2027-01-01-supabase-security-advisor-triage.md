# Supabase security-advisor triage — 2027-01-01

Status: read-only production inspection. This report classifies advisor output and selected live function definitions. It does not authorize database changes.

Project: `supabase-aureolin-compass` (`pmtoinszybenhdbggctk`).

## Snapshot

- Supabase project status: `ACTIVE_HEALTHY`.
- Security checks completed.
- Critical security findings: **0**.
- Warning: `anon_security_definer_function_executable`: **20** affected functions.
- Warning: `authenticated_security_definer_function_executable`: **144** affected functions.
- Warning: leaked-password protection disabled: **1** Auth configuration finding.
- Performance warning: auth/RLS initplan checks affect **66** policies (recorded separately from this security triage).

These are advisor counts, not proof that all flagged functions are exploitable.

## Anonymous SECURITY DEFINER warning — classify before changing grants

A read-only catalog query confirmed 20 public SECURITY DEFINER functions are executable by `anon`. The 20 divide into:

### Trigger-only functions (8)

- `dispatch_nexora_call_push()`
- `dispatch_nexora_message_push()`
- `evaluate_account_health_after_auth_change()`
- `evaluate_account_health_after_report_change()`
- `evaluate_account_health_after_strike()`
- `guard_creator_payout_eligibility()`
- `notify_channel_members_of_update()`
- `open_finished_football_match_poll()`

The catalog reports their return type as `trigger`. PostgreSQL trigger functions cannot be invoked as ordinary RPC functions; the advisor's generic function-execute warning should not be treated as proof that anonymous REST callers can invoke them. Their trigger attachment, owner, and execution context still warrant review. Do not blindly change grants or detach triggers.

### Callable RPC functions (12)

- `admin_get_wallet_finance(integer, integer)`
- `enroll_in_free_edu_course(uuid)`
- `get_club_directory()`
- `get_club_unread_counts()`
- `get_open_sponsored_pin_campaigns(text, text, integer, integer)`
- `get_public_profile(text)`
- `get_public_profile_by_id(uuid)`
- `mark_channel_read(uuid)`
- `mark_club_channel_read(text)`
- `my_is_platform_admin()`
- `set_club_message_pin(uuid, boolean)`
- `verify_edu_course_certificate(text)`

Selected live definitions were inspected read-only:

- `admin_get_wallet_finance` rejects null `auth.uid()` and requires `public.is_platform_admin(auth.uid())` before returning wallet totals or transactions.
- `enroll_in_free_edu_course` rejects null `auth.uid()`, requires a published free course, and uses the caller UUID for enrollment.
- `get_club_unread_counts` scopes rows to the current caller UUID.
- `mark_channel_read` rejects null `auth.uid()` and checks channel membership/ownership before updating read state.
- `mark_club_channel_read` delegates membership verification to `private.is_club_member`.
- `set_club_message_pin` delegates authorization to `private.can_manage_club_events`.
- `my_is_platform_admin` returns false when `auth.uid()` is null.
- Public profile RPCs return public identity fields, and return profile settings only when the requested profile belongs to the caller; they also apply discoverability/private-profile predicates.
- `verify_edu_course_certificate` is a public verification endpoint by design; it returns certificate verification fields only for a matching 32-character hex code. Confirm rate limiting and whether all returned fields are intended to be public.
- `get_club_directory` limits anonymous visibility to public clubs and includes private clubs only when `private.is_club_member` says the caller is a member.
- `get_open_sponsored_pin_campaigns` returns only active, confirmed, in-window sponsored campaigns with an open reward pool; review preview-field and budget disclosure policy.
  
This inspection found explicit caller/role checks in the selected privileged RPC definitions. It did not execute the RPCs under anonymous/authenticated test identities and is not a complete proof of authorization correctness. Remaining callable definitions and helper functions require review before any grant changes.

## Other security warning

Supabase reports leaked-password protection is disabled. Enabling it is an Auth configuration change, not a SQL migration. Before changing production Auth settings, confirm the project's supported Auth configuration surface, rollout impact, and user-facing password policy. No setting was changed during this inspection.

## Recommended remediation sequence

1. Test each callable RPC as anonymous, authenticated non-owner, and authorized owner/admin using isolated test identities. Assert both returned data and side effects.
2. Inspect the remaining SECURITY DEFINER bodies, helper functions, `search_path`, trigger attachments, and grants. Prefer explicit least-privilege grants for callable RPCs; do not bulk-revoke application RPCs.
3. Confirm certificate verification disclosure and rate-limiting requirements.
4. Plan leaked-password protection enablement through the supported Auth configuration path and document expected sign-up/password-reset behavior.
5. Re-run Supabase security checks after an approved change and compare findings.

## Safety boundary

- No SQL writes, DDL, grant changes, Auth configuration changes, migration repair, migration reset, or financial operations were performed.
- Do not use a bulk `REVOKE EXECUTE` as a response to the advisor count; it could break intended application RPCs.
- Keep migration repair and production schema changes blocked until the complete remote-SQL-to-local-file reconciliation is reviewed and approved.
- Keep Marketplace activation, escrow, and payout execution behind their separate financial/security gates.
