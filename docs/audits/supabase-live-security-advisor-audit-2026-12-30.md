# Supabase live security-advisor review — 2026-12-30

Status: read-only review of live Supabase advisor output and selected function metadata. No database changes were made.

Project: `pmtoinszybenhdbggctk` (`supabase-aureolin-compass`).

## Executive summary

- Critical security findings returned by the Supabase security advisor: **0**.
- Warning categories returned: **4**.
- Publicly executable `SECURITY DEFINER` functions: **20**.
- Authenticated-role executable `SECURITY DEFINER` functions: **144**.
- Auth leaked-password protection: **disabled**.
- Extension installed in the exposed `public` schema: **pg_net**.

These are advisor findings, not proof of exploitable vulnerabilities. Each function must be reviewed against its intended caller and internal authorization checks before changing grants or execution mode.

## Highest-priority review item

### `public.admin_get_wallet_finance(integer, integer)`

Live catalog inspection confirmed:

- It is `SECURITY DEFINER`.
- Its ACL currently grants EXECUTE to `anon`, `authenticated`, and `service_role`.
- Its body rejects calls when `auth.uid()` is null and rejects callers for whom `public.is_platform_admin(auth.uid())` is not true.
- It returns wallet transaction and finance summary data after that authorization check.

The body-level guard is an important existing safeguard, but the `anon` grant is unnecessary and should be removed in a reviewed migration. The function should remain restricted to authenticated platform administrators and service-role operations only where required. Verify the Admin app's call path before changing grants.

## Public SECURITY DEFINER function triage

The advisor listed these 20 functions as executable by `anon`:

- `admin_get_wallet_finance(p_limit integer, p_offset integer)`
- `dispatch_nexora_call_push()`
- `dispatch_nexora_message_push()`
- `enroll_in_free_edu_course(p_course_id uuid)`
- `evaluate_account_health_after_auth_change()`
- `evaluate_account_health_after_report_change()`
- `evaluate_account_health_after_strike()`
- `get_club_directory()`
- `get_club_unread_counts()`
- `get_open_sponsored_pin_campaigns(p_sort text, p_category text, p_limit integer, p_offset integer)`
- `get_public_profile_by_id(p_user_id uuid)`
- `get_public_profile(p_handle text)`
- `guard_creator_payout_eligibility()`
- `mark_channel_read(p_channel_id uuid)`
- `mark_club_channel_read(p_club_id text)`
- `my_is_platform_admin()`
- `notify_channel_members_of_update()`
- `open_finished_football_match_poll()`
- `set_club_message_pin(p_message_id uuid, p_pinned boolean)`
- `verify_edu_course_certificate(p_verification_code text)`

Some are trigger-returning functions and should not be directly callable through the Data API; confirm their return types and trigger bindings, then revoke direct role EXECUTE grants where appropriate without affecting trigger operation. Public profile lookup, open campaign discovery, club directory, and certificate verification may be intentional public read/verification capabilities. Authenticated-only actions and admin functions require explicit caller checks inside the function and least-privilege grants.

## Other warning categories

1. **Leaked password protection disabled.** Review and enable Supabase Auth's compromised-password protection in project Auth settings. Consider the effect on signup/password-change flows and communicate any policy change.
2. **144 authenticated SECURITY DEFINER functions.** This count alone is not a vulnerability. Review privileged/admin functions first, verify `auth.uid()` and role/ownership checks, ensure safe `search_path`, and confirm grants match intended clients.
3. **pg_net in public schema.** Review Supabase's current extension relocation guidance and dependencies before moving it. The existing database triggers use `net.http_post`; do not relocate without verifying extension compatibility and all dependent objects.

## Migration-history reconciliation remains a hard prerequisite

The live migration ledger still reports 258 rows. The repository inventory records 238 local migration files, 227 unique local timestamp prefixes, 50 exact version/name-prefix matches, 144 same-name timestamp mismatches, 64 remote names without a local filename match, 44 local filenames without an exact remote name match, and 9 duplicate local prefixes.

The GitHub Actions artifact endpoint for the post-merge CI run returned zero artifacts. A GitHub history lookup for the original remote timestamp filename `20261119075448_academy_creator_content_lifecycle.sql` returned no commits. The Supabase migration-history API exposes version/name metadata, not original applied SQL or checksums.

Therefore the available evidence does **not** establish exact SQL equivalence for the mismatched entries. Recover original applied SQL from an authoritative backup, deployment artifact, or source-control history before attempting any migration repair.

## Safe remediation sequence

1. Recover original SQL for all remote-only and timestamp-mismatched entries from an authoritative source.
2. Compare exact SQL/checksums and record the result per migration; migration-name similarity is not sufficient.
3. Reconcile migration history only through a reviewed, reversible operational plan with a verified backup and a staging rehearsal.
4. After reconciliation, prepare a least-privilege migration for the unnecessary `anon` grants and any confirmed authenticated/admin grant defects.
5. Review and test Auth leaked-password protection before enabling it.
6. Review pg_net relocation separately; preserve trigger functionality.
7. Run Supabase security advisors and application integration tests after each approved change.

## Explicit non-actions

- No production DDL, grants, migration repair, migration reset, or data writes.
- No real payment, refund, payout, or Marketplace activation.
- Creator Marketplace remains disabled until escrow, deliverable, audit-atomicity, provider, security, and operational release gates pass.
