# Supabase migration recovery archive

This directory preserves SQL payloads recovered from the active Supabase project's `supabase_migrations.schema_migrations` ledger.

## Safety boundary

- This is an **evidence archive only**, not an active migration directory.
- Supabase CLI migration files remain under `supabase/migrations/`; this archive is deliberately outside that directory.
- Do not execute these SQL strings, move them into `supabase/migrations/`, or use `supabase db push` based on this archive alone.
- No production SQL was executed, and no database schema, data, RLS policy, or migration ledger row was changed during recovery.

## Reconciliation

The live ledger contains 258 applied migrations, each with one retained SQL payload. The current repository contains 239 active migration files.

- 140 database payloads match existing repository files by Git blob SHA-1 (including documented newline/whitespace variants).
- 118 payloads had no exact local content match and are preserved verbatim in the two `applied-payloads-*.json` archives.
- 20261111000100_increment_post_views.sql,20261111000200_user_media_post_engagement.sql,20261111000300_user_media_posts_feed_rls.sql,20261111000400_canonical_post_engagement_rpc.sql,20261114000100_enable_notifications_realtime.sql,20261114000200_notifications_delete_policy.sql,20261114000300_activity_notifications.sql,20261118000100_create_verified_wallet_topups.sql,20261119034852_academy_educator_discovery_directory.sql,20261119034955_secure_academy_educator_search.sql,20261119035828_academy_educator_showcase_data.sql,20261119040732_academy_saved_learning_items.sql,20261119212938_academy_ratings_quick_notes.sql,20261119213012_academy_course_rating_aggregate_projection.sql,20261122150000_clubs_shared_directory_memberships_rsvps.sql,20261122153000_clubs_member_leave_and_rsvp_guard.sql,20261122160000_clubs_enable_realtime.sql,20261122170000_clubs_channel_announcements_unread.sql,20261122173000_clubs_restrictive_policies_and_pin_rpc.sql,20261122180000_clubs_directory_foreign_keys.sql,20261122194946_user_created_clubs_and_football_match_center.sql,20261123000100_daily_post_view_insights.sql,20261123000300_academy_community_feed_and_free_courses.sql,20261123000400_academy_community_engagement_breakdown.sql,20261123000500_instagram_style_views_discovery_and_saves.sql,20261123000600_enforce_private_profile_content_visibility.sql,20261123000700_private_profile_follow_requests.sql,20261123120000_offline_message_idempotency.sql,20261123170000_add_nexora_not_interested_feedback.sql,20261123193000_allow_direct_view_of_public_profiles_not_in_discovery.sql,20261124092815_add_public_profile_lookup_by_id.sql,20261124160000_allow_unrepost_user_media_post.sql,20261124161000_secure_comment_rpc_visibility.sql,20261124170000_guard_profile_post_engagement_visibility.sql,20261124190000_fix_direct_message_delete_body_constraint.sql,20261124213542_arena_football_standings_cache.sql,20261125103553_nexora_arena_community_tournaments.sql,20261125103618_fix_arena_bracket_advancement.sql,20261125103643_arena_private_match_evidence_storage.sql,20261125103907_secure_arena_solo_registration.sql,20261125103933_arena_pubg_points_and_bracket_sessions.sql,20261125104106_harden_arena_tournament_permissions.sql,20261125190000_add_news_thumbnail_url.sql,20261125210000_cache_news_thumbnail_lookups.sql,20261126130000_secure_peer_calls_contacts.sql,20261127100000_nexora_call_push_subscriptions.sql,20261127101000_nexora_call_push_dispatch.sql,20261127102000_nexora_call_push_secret_rpc.sql,20261127103000_nexora_expire_stale_call_rings.sql,20261127120000_nexora_reliable_call_lifecycle.sql,20261128000100_create_licensed_entertainment_catalog.sql,20261128193234_create_hub_state_cloud_sync.sql,20261129011015_help_support_attachments_diagnostics.sql,20261129011050_help_support_admin_attachment_read.sql,20261129100000_paid_boost_campaign_engine.sql,20261201193954_audit_cleared_sponsored_pin_reviews.sql,20261202120000_account_health_verification.sql,20261205200000_account_health_automatic_decision_precedence.sql,20261206190704_creator_finance_owner_read_only_policies.sql,20261210125636_squad_member_profile_directory_rpc.sql,20261210142000_squad_creator_delete_guard.sql,20261210155900_squad_cover_and_subgroups.sql,20261210190000_enforce_daily_media_upload_limits.sql,20261210190000_nexora_stable_feed_sessions.sql,20261210194500_extend_storage_quotas_chat_academy.sql,20261210195000_fix_completed_storage_reservation_check.sql,20261210195500_include_chat_academy_in_daily_upload_limits.sql,20261210195600_allow_chat_academy_daily_upload_providers.sql,20261210195700_allow_group_owners_to_delete_chat_attachments.sql,20261210200000_home_feed_creator_diversity.sql,20261210203000_fix_r2_storage_reservations_and_personal_tier.sql,20261210210000_creator_role_storage_allowance.sql,20261210211500_business_free_creator_tier_limits.sql,20261211000200_dedupe_daily_post_views_and_toggle_reposts.sql,20261216000100_allow_story_media_storage_reservations.sql,20261216120000_enforce_single_broadcast_channel_and_fix_rls.sql,20261216140000_complete_reserved_supabase_uploads.sql,20261216150000_complete_broadcast_channel_features.sql,20261218104820_dm_requests_primary_inbox.sql,20261218105219_dm_requests_restrict_rpc_grants.sql,20261218110000_broadcast_channel_visibility_and_realtime.sql,20261218120000_fix_collaboration_invite_notifications.sql,20261218130000_channel_viewer_insights.sql,20261218140000_broadcast_member_notifications.sql,20261218150000_channel_rich_media_voice.sql,20261218151000_allow_channel_daily_upload_reservations.sql,20261219100000_broadcast_channel_browser_push.sql,20261220140000_message_conversation_preferences.sql,20261221130000_reel_comment_timestamp_anchors.sql,20261223140500_edits_private_cloud_projects.sql,20261227150000_secure_accepted_dm_blocking.sql,20261229062508_allow_reserved_video_poster_uploads.sql,20261229192759_allow_call_notification_kind.sql,20261230150000_subscription_expiry_entitlement_enforcement.sql,20261230160000_subscription_tier_creator_commissions.sql,20261230200000_merchant_product_catalog.sql,20261230220000_secure_merchant_orders.sql,20261230240000_merchant_order_fulfillment.sql,20261230260000_store_order_issue_center.sql local migration files do not exactly match any applied payload; they are listed in the manifest for manual review. This does **not** prove they are unapplied or safe to delete.
- 61 applied rows have a same-name local candidate with different SQL content; 57 have no same-name local file.

Each manifest entry points to an archive file and zero-based entry index, or to an existing exact-match repository file. Both archives were read back and verified against the live ledger: all 118 SQL strings matched byte-for-byte and all 118 Git blob SHA-1 checks passed. See `manifest.json` for per-migration hashes and mappings.

## Timestamp reconciliation

Supabase CLI migration list compares migration timestamps, not SQL names or contents. The active directory currently has only 51 exact version-prefix matches: 207 applied database versions are absent from the directory and 188 local version prefixes are absent from the database ledger. There are 144 same-name migrations whose timestamp prefixes differ. This is why the migration history must be canonicalized carefully; name matches alone do not repair CLI version drift.

## Restoration procedure

If active migration history is later repaired, first review the manifest and compare every candidate file. Restore individual SQL files from the JSON archives to a separate working directory, verify their Git blob SHA-1 against `sqlGitBlobSha1`, and only then prepare a separate reviewed PR for `supabase/migrations/`. Never apply these payloads to the live database as part of this recovery.


## Same-name SQL differences

The 61 same-name local candidates were compared directly with their ledger payloads after CRLF and outer-whitespace normalization: 5 are text-identical after normalization, 2 are strict local prefixes (truncated relative to the ledger), 1 has extra local SQL after the ledger payload, and 53 diverge internally. These files are preserved for review; none were overwritten. Of the 44 local files with no same-name ledger migration, 6 match another applied payload by content and 38 have neither a same-name nor an exact-body match.

The latest applied database version is `20261230142645`; the latest local file prefix is `20261230280000`. All 44 local files without a same-name ledger row are timestamped at or before the latest applied database version (none are newer). They therefore cannot safely be treated as a clean batch of new pending migrations. Do not run `supabase db push` or `migration repair` until these historical rows and the 144 timestamp mismatches are reconciled.

## Duplicate local migration versions

The active migration directory contains 239 SQL files but only 228 unique timestamp prefixes. There are 9 duplicate version prefixes, including groups with multiple files sharing one version. Supabase migration versions are timestamp identifiers, so these collisions must be resolved from the ledger mapping before any CLI migration operation. The exact duplicate groups are listed in `manifest.json`.

The remote ledger itself is internally unique: 258 rows, 258 distinct version identifiers, and no duplicate remote versions. Every row retains exactly one SQL statement payload. The duplicate-version problem is in the local migration directory, not the remote ledger.

Across the 9 duplicate timestamp groups, 20 local files are involved. Fifteen have a same-name applied ledger migration under a different timestamp; five have no same-name ledger row. The manifest records each mapping. These are version collisions, not proof that the local SQL is safe to rename or apply.

## Original failure diagnostics

The Supabase main branch still reports `MIGRATIONS_FAILED` (last updated 2026-11-11 13:32:39 UTC). The available Postgres log stream begins 2026-12-31 19:22 UTC. A read-only query for the failure hour (2026-11-11 13:00–14:00 UTC) returned no Postgres rows, so the exact failed SQL statement/error is not recoverable from retained logs. Supabase's troubleshooting guidance recommends inspecting Postgres logs for the failing statement and `supabase migration fetch --remote` to retrieve recorded migration files: https://supabase.com/kb/troubleshooting/branch-in-migrations-failed-status. The SQL payloads in this archive were recovered from the migration ledger itself. No `migration repair`, `db push`, or schema change was run.

## Complete canonical applied-ledger snapshot (2027-01-02)

A complete read-only snapshot of all 258 SQL payloads was retrieved directly from `supabase_migrations.schema_migrations` and stored separately from the active migration directory:

- `canonical-applied-ledger-01.json` — 86 applied versions.
- `canonical-applied-ledger-02.json` — 86 applied versions.
- `canonical-applied-ledger-03.json` — 86 applied versions.
- `canonical-applied-ledger-manifest.json` — source, counts, and verification summary.

Verification performed before committing:

- 258 ledger rows retrieved; 258 distinct version identifiers.
- All 258 SQL byte lengths matched the existing recovery manifest.
- All 258 Git blob SHA-1 values were independently recomputed from the live SQL and matched the existing manifest.
- All 118 payloads already stored in `applied-payloads-*.json` matched the live ledger byte-for-byte.
- No credential-like literal patterns from the limited scan were detected.

The snapshot is a complete exact evidence copy, not a set of ready-to-run migration files. Its JSON wrapper and naming are intentionally outside `supabase/migrations/`. Do not execute it, copy it into the active migration directory, or use it to bypass the unresolved branch failure.
