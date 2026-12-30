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


## Follow-up: live SECURITY DEFINER function triage

A second read-only catalog query retrieved every public-schema SECURITY DEFINER function executable by `anon` (20 functions), including identity arguments, return type, ACL, and function body. All 20 have a pinned `search_path` in `proconfig`; a separate catalog query found **zero** anon/authenticated-executable public SECURITY DEFINER functions with an unset search_path.

### Trigger-only functions (not directly callable as ordinary RPC)

The following return `trigger` and are attached to table triggers. Their broad EXECUTE ACLs are unnecessary for API roles, but trigger invocation itself does not depend on the invoking user's EXECUTE grant. Revoke direct API-role grants only in a reviewed migration after confirming trigger bindings remain intact:

- `dispatch_nexora_call_push()` — reads a Vault secret and sends a server-side call-push webhook.
- `dispatch_nexora_message_push()` — sends message push only for accepted conversations.
- `evaluate_account_health_after_auth_change()` — recalculates account health after Auth changes.
- `evaluate_account_health_after_report_change()` — recalculates the reported post/comment owner's account health.
- `evaluate_account_health_after_strike()` — recalculates account health after a moderation strike.
- `guard_creator_payout_eligibility()` — blocks payout rows/jobs when eligibility or verified destination checks fail.
- `notify_channel_members_of_update()` — creates channel-update notifications.
- `open_finished_football_match_poll()` — creates a poll when a match transitions to FT.

### Authenticated operations with unnecessary anon EXECUTE grants

Each function body has an explicit authentication or membership check. Remove the anon grant as least-privilege cleanup, after confirming callers are authenticated and preserving authenticated/service-role grants:

- `enroll_in_free_edu_course(uuid)` — requires `auth.uid()`, a published free course, and handles existing enrollment states.
- `get_club_unread_counts()` — filters membership rows to `auth.uid()`; anonymous calls return no user rows.
- `mark_channel_read(uuid)` — explicitly requires authentication and channel membership/ownership.
- `mark_club_channel_read(text)` — requires active club membership.
- `set_club_message_pin(uuid, boolean)` — requires club-manager permission.
- `admin_get_wallet_finance(integer, integer)` — explicitly requires a platform-admin identity; anon grant is especially inappropriate for an admin finance RPC.
- `my_is_platform_admin()` — returns true only for a signed-in platform administrator.

### Public read/verification capabilities — review intent, not automatic revocation

These appear designed for public discovery or verification, but the product owner should confirm the exposure and data contract before any permission change:

- `get_club_directory()` — returns public clubs and only those private clubs for which `private.is_club_member(id)` is true; review whether public callers should receive the full public-club fields and active member counts.
- `get_open_sponsored_pin_campaigns(text, text, integer, integer)` — returns active, paid, open Sponsored Pin campaigns with budget/reward-pool metadata; confirm these amounts are intended to be public.
- `get_public_profile(text)` and `get_public_profile_by_id(uuid)` — return public profile fields; the functions blank out `settings` for other users and apply discoverability/private-profile predicates. Confirm discoverability is the intended public access rule.
- `verify_edu_course_certificate(text)` — public verification by a 32-character hex code; the high-entropy code acts as the lookup capability. Confirm no sensitive learner data is exposed beyond the documented verification result.

### Catalog-level conclusion

- The 20 anon-executable functions are a mixed set: trigger entry points, authenticated operations with overly broad grants, and intentional public reads/verification.
- Every function inspected pins `search_path`; no missing-search-path finding was observed in this subset.
- The 144 authenticated-executable SECURITY DEFINER count remains a review queue, not evidence that all 144 are exploitable.
- No grants were changed. No production SQL, DDL, data writes, or settings changes were executed.


## Follow-up: pg_net placement and safe-recreation prerequisites

Live catalog inspection confirms:

- `pg_net` version `0.20.4` is installed with extension schema `public`.
- `pg_extension.extrelocatable = false`; direct `ALTER EXTENSION pg_net SET SCHEMA extensions` is not supported.
- Supabase's current [pg_net documentation](https://supabase.com/docs/guides/database/extensions/pg_net) says the supported schema-placement approach is to drop and recreate the extension with `CREATE EXTENSION pg_net WITH SCHEMA extensions`. Supabase warns that this removes extension-owned request-queue and response-history tables; pending requests are lost and stored responses are deleted.
- Current queue snapshot: **0 pending requests**.
- Current response-history snapshot: **49 retained responses**, newest at `2026-12-30 19:00:00 UTC`; none had aged beyond the default six-hour retention window at the time of inspection.
- Two table triggers call `net.http_post`: `call_invites_push_notify` on `public.call_invites` and `direct_messages_push_notify` on `public.direct_messages`.
- Five active pg_cron jobs call `net.http_post`: KYC document retention, Arena content sync, tech/video sync, Arena football sync, and Arena standings/scorers sync.

### Safe future execution plan — not yet authorized or performed

1. Do not attempt `ALTER EXTENSION ... SET SCHEMA`; the extension is explicitly non-relocatable.
2. Wait for the 49 retained responses to age out naturally (the newest observed response was at 19:00 UTC on Dec 30; the six-hour point is 01:00 UTC on Dec 31), then re-query and require both response-history and request-queue counts to be zero. Do not drop the extension while useful response history remains.
3. During an approved maintenance window, prevent the five pg_cron jobs from firing during the extension recreation window and confirm no trigger-driven operations are in flight.
4. Use the Supabase-documented drop/recreate path in a transactionally reviewed procedure, creating the extension with schema `extensions`; verify the `net` schema and `net.http_post` functions are present afterward.
5. Restore/enable the scheduled jobs, verify their schedules and trigger bindings, then run safe non-financial smoke checks for both trigger paths and a scheduled worker.
6. Re-run the Supabase security advisor and confirm the `pg_net` public-schema warning is cleared.

This remains a separate database maintenance operation and is blocked until migration-history reconciliation, backup/recovery review, and explicit production-change authorization. No extension changes, cron changes, trigger changes, or data writes were made during this audit.
