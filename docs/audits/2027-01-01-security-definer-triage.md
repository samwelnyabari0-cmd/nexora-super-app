# Supabase security-definer and Auth warning triage

**Review date:** 2027-01-01  
**Project:** `pmtoinszybenhdbggctk` (`supabase-aureolin-compass`)  
**Scope:** Read-only review of current Supabase Security Advisor warnings and selected live function definitions.  
**Production writes:** None.

## Current advisor snapshot

The live security advisor reported:

| Finding | Count | Triage |
|---|---:|---|
| SECURITY DEFINER functions executable by `anon` | 20 | All 20 function bodies/types reviewed in this pass |
| SECURITY DEFINER functions executable by `authenticated` | 144 | Only the high-impact admin subset sampled; full review remains open |
| Leaked-password protection disabled | 1 | Auth configuration action required |
| `pg_net` extension in `public` | 1 | Migration/configuration review required before moving |

The warning counts describe executable privileges, not proof that every function is exploitable.

## Anonymous-executable function review

### Trigger-only functions

These eight functions return PostgreSQL `trigger` and are intended to run from database triggers, not as client RPC endpoints:

- `dispatch_nexora_call_push()`
- `dispatch_nexora_message_push()`
- `evaluate_account_health_after_auth_change()`
- `evaluate_account_health_after_report_change()`
- `evaluate_account_health_after_strike()`
- `guard_creator_payout_eligibility()`
- `notify_channel_members_of_update()`
- `open_finished_football_match_poll()`

They should not be granted to API roles. PostgreSQL trigger functions cannot be invoked as ordinary functions. Their current broad execute grants still create unnecessary exposed privilege and should be removed in a reviewed forward-only migration after migration-history reconciliation.

### User-scoped functions

The following functions contain explicit identity or membership checks in the reviewed live definitions:

- `enroll_in_free_edu_course(uuid)` rejects requests without `auth.uid()`.
- `get_club_unread_counts()` returns rows only where membership `user_id = auth.uid()`.
- `mark_channel_read(uuid)` rejects null `auth.uid()` and updates only the caller's membership/notifications.
- `mark_club_channel_read(text)` checks the private club-membership helper before writing.
- `my_is_platform_admin()` returns true only when `auth.uid()` exists and the admin predicate succeeds.
- `set_club_message_pin(uuid, boolean)` checks the private club-manager permission helper before changing a pin.

### Public read functions

These are intentionally public-facing, read-only lookups in the reviewed definitions:

- `get_club_directory()` returns public clubs and only exposes private clubs when the caller is a member.
- `get_open_sponsored_pin_campaigns(...)` returns only active, paid, open Sponsored Pin campaigns.
- `get_public_profile(text)` and `get_public_profile_by_id(uuid)` apply discoverability/private-profile filters and suppress another user's private settings.
- `verify_edu_course_certificate(text)` performs a lookup only for a 32-character hexadecimal verification code.

These still need dedicated tests for privacy edge cases and careful grant review; the classification is not a blanket security certification.

### Administrative finance function

`admin_get_wallet_finance(integer, integer)` is executable by `anon` according to the advisor, but the live function body first requires a non-null authenticated user and `public.is_platform_admin(v_user_id) = true` before reading wallet totals or transactions. The reviewed `admin_get_payment_economics(integer)` uses the same explicit admin guard.

The sampled high-impact admin RPCs below also check `is_platform_admin` before reading or mutating support/commerce/finance data:

- `admin_get_store_order_issues`
- `admin_get_support_ticket_messages`
- `admin_get_support_tickets`
- `admin_reply_support_ticket`
- `admin_review_store_order_issue`
- `admin_update_support_ticket`

This is a targeted sample, not a completed audit of all 144 authenticated-executable SECURITY DEFINER functions.

## Search-path and schema privilege observations

- The reviewed SECURITY DEFINER functions set a function-level `search_path`; most use an empty path and schema-qualify referenced objects.
- `enroll_in_free_edu_course` and a small number of legacy functions use `public` in their function search path.
- The live schema privilege query confirmed `anon` and `authenticated` do **not** have `CREATE` privilege on schema `public`. This reduces the risk of search-path object shadowing by those roles, but explicit qualification and empty search paths remain preferable.
- `pg_net` is installed in `public`. Moving it can affect database triggers and scheduled HTTP calls and must be handled as a reviewed migration, not an ad hoc extension move.

## Required remediation sequence

1. Complete deterministic comparison of the 258 remote migration SQL bodies against the repository migration set. The original SQL bodies are available in `supabase_migrations.schema_migrations.statements`.
2. Preserve exact remote migration versions and restore missing historical files before any new production migration is attempted.
3. Add a forward-only migration that revokes `EXECUTE` from `PUBLIC`/`anon` for trigger-only functions and removes unnecessary API grants from user/admin functions, while explicitly retaining intended public read endpoints and authenticated user RPCs.
4. Review all 144 authenticated-executable SECURITY DEFINER functions individually for identity checks, ownership checks, row scoping, search path and data exposure. Do not blanket-revoke.
5. Enable leaked-password protection in Supabase Auth settings after checking project-plan availability and confirming the setting. The available connected Supabase actions do not expose this Auth configuration toggle.
6. Plan the `pg_net` extension relocation only after inspecting its dependencies and testing on an isolated database.

## Verification boundary

- All queries in this review were read-only catalog/function-definition/privilege queries.
- No user identity, KYC document, payment credential or private message content was accessed.
- No production grants, functions, RLS policies, Auth settings, extensions, tables, migration ledger entries or feature flags were changed.
- This report is a triage artifact, not a security certification or authorization to change production.
