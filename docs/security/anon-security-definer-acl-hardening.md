# Anonymous SECURITY DEFINER ACL hardening proposal

Date: 2027-01-02
Project: `pmtoinszybenhdbggctk`

## Status

Prepared from a read-only Supabase security-advisor and PostgreSQL catalog review. **Not applied.** Do not place this proposal in the active migration directory or execute it until migration-history recovery is approved and the disposable-database tests below pass.

Supabase's current API security guidance distinguishes function EXECUTE grants from table RLS: RLS does not protect RPC execution. New functions in exposed schemas can receive EXECUTE through PUBLIC defaults, so intended API roles must be granted explicitly. Reference: [Supabase — Securing your API](https://supabase.com/docs/guides/api/securing-your-api).

## Findings

The security advisor reported 20 public-schema SECURITY DEFINER functions executable by `anon`. Catalog review classified six as intentional public contracts and fourteen as non-public or defense-in-depth hardening candidates.

### Preserve anonymous execution

These functions have intentional public-facing contracts and scoped bodies:

| Function | Public contract / observed guard |
|---|---|
| `get_club_directory()` | Public clubs plus clubs the caller is an active member of. |
| `get_open_sponsored_pin_campaigns(text,text,integer,integer)` | Confirmed, active, time-bounded sponsored-pin campaigns only. |
| `get_public_profile(text)` | Public/discoverable profiles; private settings returned only to the owner. |
| `get_public_profile_by_id(uuid)` | Same visibility and owner-only settings boundary as handle lookup. |
| `verify_edu_course_certificate(text)` | Requires a 32-character hexadecimal verification code. |
| `my_is_platform_admin()` | Returns false when `auth.uid()` is null. |

Do not revoke these without a product/API contract change and separate regression coverage.

### Revoke anonymous execution; preserve authenticated access

These functions are intended for signed-in callers and already check identity, admin status, or membership in their bodies. Revoke PUBLIC/anon EXECUTE while retaining the authenticated grant:

```sql
REVOKE EXECUTE ON FUNCTION public.admin_get_wallet_finance(integer, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.enroll_in_free_edu_course(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_club_unread_counts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_channel_read(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_club_channel_read(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_club_message_pin(uuid, boolean) FROM PUBLIC, anon;
```

The existing authenticated EXECUTE grants must remain. Do not use a blanket revoke on all public-schema functions.

### Revoke direct API execution of trigger-only functions

These functions are attached as triggers and have no legitimate browser RPC contract. Revoke PUBLIC, anon, and authenticated EXECUTE while preserving the explicit service-role grant if present:

```sql
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_call_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dispatch_nexora_message_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_auth_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_report_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.evaluate_account_health_after_strike() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_creator_payout_eligibility() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_channel_members_of_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.open_finished_football_match_poll() FROM PUBLIC, anon, authenticated;
```

These are SECURITY DEFINER trigger functions. Keep their current trigger bindings and owner unchanged. Test every trigger after the ACL change in a disposable database; do not assume that a privilege change is harmless without verifying trigger execution and the migration role's ability to recreate the triggers.

## Required disposable-database tests

1. For all fourteen hardening candidates, `has_function_privilege('anon', function_oid, 'EXECUTE')` returns false.
2. For the six authenticated RPCs, authenticated EXECUTE remains true and anon EXECUTE is false.
3. All six intentional public contracts remain callable by anon and preserve their current row/field filtering.
4. Non-admin authenticated users cannot read wallet finance data; platform admins retain the existing operation.
5. Anonymous users cannot enroll in a free course; authenticated eligible users can.
6. Club unread counts and channel-read actions remain scoped to the authenticated member.
7. Non-manager users cannot pin or unpin club messages; active managers can.
8. Auth-user, report, strike, payout, channel-message, and football-match trigger paths still execute their trigger functions correctly.
9. The existing trigger definitions and SECURITY DEFINER search paths remain unchanged.
10. Run Supabase security advisors and compare the anonymous SECURITY DEFINER warning count; expected reduction is from 20 to the six intentionally public contracts, subject to any unrelated new functions.

## Separate project-wide findings

The same security check reported leaked-password protection disabled and `pg_net` installed in the `public` schema. These are not part of this ACL migration:

- Leaked-password protection is an Auth project setting. Plan a separate Auth configuration change and verify sign-in/password-reset behavior.
- Moving `pg_net` requires dependency and extension-schema review. Do not move it without confirming every dependent function and extension object.

The advisor also reported 144 authenticated-executable SECURITY DEFINER functions. This is not a blanket defect count. Audit those functions individually for `auth.uid()` checks, resource authorization, pinned search paths, and least-privilege grants.

## Safety

No grants, functions, triggers, Auth settings, or extension schemas were changed while preparing this proposal. The production database remains unchanged.


## Verified trigger bindings

The live catalog confirms that the eight trigger-only functions are actually bound to these production events:

- Call push: `call_invites` AFTER INSERT when the new call status is `ringing`.
- Message push: `direct_messages` AFTER INSERT for non-self sender/recipient messages.
- Account health after auth changes: `auth.users` AFTER INSERT and AFTER UPDATE of email/phone confirmation timestamps.
- Account health after reports: `reports` AFTER INSERT or UPDATE of status.
- Account health after strikes: `account_strikes` AFTER INSERT.
- Payout eligibility: `creator_payouts` BEFORE INSERT and `creator_payout_jobs` BEFORE INSERT or UPDATE of status.
- Broadcast notifications: `channel_messages` AFTER INSERT.
- Football poll creation: `football_matches` AFTER INSERT or UPDATE of status.

The disposable test suite must exercise each listed event after the proposed ACL revocation, not just check the function ACL catalog.
