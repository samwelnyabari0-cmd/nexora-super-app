# Phase 6 — exact anonymous EXECUTE ACL remediation plan

Date: 2027-01-02  
Project: `pmtoinszybenhdbggctk`  
Repository baseline: `6f8975b8ba6160cd0a32d05e253cde2f05b59f96`

## Scope and safety

This is a forward-only migration proposal based on a fresh, read-only catalog query of the live function definitions and `proacl` values. It is **not applied**. The production migration branch remains `MIGRATIONS_FAILED`; do not run this SQL in production until migration recovery is approved and a disposable database test passes.

The query confirmed the exact overload signatures and distinguished explicit `anon` grants from inherited `PUBLIC` execute. This distinction matters: revoking from `anon` alone does not remove a grant inherited from `PUBLIC`.

## 1. Authenticated RPCs — remove anonymous entry points only

These functions have authenticated-user or membership/admin checks in their bodies. Keep their authenticated grants unchanged.

```sql
-- No PUBLIC grant was present on these two functions; remove the explicit anon grant.
REVOKE EXECUTE ON FUNCTION public.admin_get_wallet_finance(integer, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.enroll_in_free_edu_course(uuid) FROM anon;

-- mark_channel_read has an explicit anon grant but no PUBLIC grant.
REVOKE EXECUTE ON FUNCTION public.mark_channel_read(uuid) FROM anon;

-- These three also inherit EXECUTE from PUBLIC; revoke both sources.
REVOKE EXECUTE ON FUNCTION public.get_club_unread_counts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_club_channel_read(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_club_message_pin(uuid, boolean) FROM PUBLIC, anon;
```

## 2. Trigger-only SECURITY DEFINER functions — remove API-role direct execution

The live catalog showed these functions have trigger bindings and default `PUBLIC` EXECUTE plus explicit grants to `anon`, `authenticated`, and `service_role`. Their triggers remain installed; only direct function execution grants are removed.

```sql
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_call_push() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_message_push() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_auth_change() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_report_change() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_strike() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_creator_payout_eligibility() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.notify_channel_members_of_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.open_finished_football_match_poll() FROM PUBLIC, anon, authenticated, service_role;
```

PostgreSQL checks privileges when a trigger is created, not by requiring the invoking API role to execute the trigger function directly at row-change time. Validate this behavior in the exact Supabase/PostgreSQL version used by the disposable test before deployment. Trigger ownership and function ownership must remain intact.

## 3. Preserve intentional public contracts

Do **not** revoke anonymous execution from these six reviewed public-facing contracts:

- `public.get_club_directory()`
- `public.get_open_sponsored_pin_campaigns(text, text, integer, integer)`
- `public.get_public_profile(text)`
- `public.get_public_profile_by_id(uuid)`
- `public.verify_edu_course_certificate(text)`
- `public.my_is_platform_admin()`

Their public behavior is intentional and their bodies apply public/discoverability or verification scoping. Any future changes require independent contract tests.

## 4. Required disposable-database verification

Before applying this proposal, run all of the following against a fresh disposable Supabase branch/database with the same schema and migration state:

1. Capture `has_function_privilege('anon', signature, 'EXECUTE')`, and the equivalent checks for `authenticated`, `service_role`, and `public`/PUBLIC inheritance where testable, before and after.
2. Confirm the six authenticated RPCs are no longer callable as `anon`; confirm their authenticated owner/member/admin success and denial cases still behave exactly as before.
3. Confirm each of the eight triggers still fires for its original table/event and preserves its original side effects.
4. Confirm direct invocation of each trigger function through PostgREST/API roles is denied or fails as a trigger-only function, without disabling the underlying trigger.
5. Confirm the six intentional public contracts remain anonymously callable and return only their documented public data.
6. Confirm function owners, SECURITY DEFINER flags, function bodies, search_path settings, trigger definitions, and authenticated grants have not changed.
7. Run the complete existing database, feed, messaging, Academy, calls, account-health, payout, and notification regression suites.

Do not use `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public`; the six public contracts are intentionally anonymous, and the wider schema has not had a complete function-by-function review.

## 5. Evidence and limitations

The fresh live catalog query returned these exact overloads and ACL patterns:

- Explicit anon only (no PUBLIC grant): `admin_get_wallet_finance(integer,integer)`, `enroll_in_free_edu_course(uuid)`, `mark_channel_read(uuid)`.
- PUBLIC plus anon: `get_club_unread_counts()`, `mark_club_channel_read(text)`, `set_club_message_pin(uuid,boolean)`.
- PUBLIC plus anon/authenticated/service_role: all eight trigger-only functions listed above.

The six public contracts were previously inspected individually. The remaining authenticated-executable SECURITY DEFINER functions still require their own authorization review; this phase does not certify them.

## Decision

**Prepared for disposable testing only. Not production-applied.** Migration recovery, branch health, and the independent verification gate remain prerequisites.
