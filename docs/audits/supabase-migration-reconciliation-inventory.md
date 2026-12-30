# Supabase migration-history reconciliation inventory

Status: read-only metadata inventory. This report does not certify SQL equivalence, and it does not authorize migration repair, migration application, or production DDL.

Project: `pmtoinszybenhdbggctk` (`supabase-aureolin-compass`).

## Snapshot counts

- Remote migration ledger entries: 258.
- Local SQL files: 238.
- Unique local 14-digit filename prefixes: 227.
- Exact remote version + local filename-prefix matches: 50.
- Same migration name but different timestamp prefix: 144.
- Remote migration names with no local filename match: 64.
- Local migration filenames with no exact remote name match: 44.
- Duplicate local timestamp prefixes: 9.

Matching is by migration name only. It is a locator, not proof that the local SQL is byte-for-byte or semantically identical to the SQL applied remotely. A follow-up read-only inspection discovered that the underlying `supabase_migrations.schema_migrations` table retains the original SQL in its `statements` array; see the recovery update at the end of this report.

## Same name, different timestamp

| Remote version | Migration name | Local file | Local prefix |
|---|---|---|---|
| `20261119075448` | `academy_creator_content_lifecycle` | `20261119102000_academy_creator_content_lifecycle.sql` | `20261119102000` |
| `20261119075456` | `academy_resource_display_order` | `20261119113000_academy_resource_display_order.sql` | `20261119113000` |
| `20261119075820` | `academy_legacy_child_publication_defaults` | `20261119120000_academy_legacy_child_publication_defaults.sql` | `20261119120000` |
| `20261119134043` | `learner_post_completion_cleanup` | `20261119190000_learner_post_completion_cleanup.sql` | `20261119190000` |
| `20261120043945` | `academy_course_certificates` | `20261120190000_academy_course_certificates.sql` | `20261120190000` |
| `20261120064747` | `academy_certificate_require_learner_name` | `20261120100000_academy_certificate_require_learner_name.sql` | `20261120100000` |
| `20261120093247` | `strict_reels_video_content_types` | `20261120120000_strict_reels_video_content_types.sql` | `20261120120000` |
| `20261120134958` | `messages_replies_reactions_realtime` | `20261120210000_messages_replies_reactions_realtime.sql` | `20261120210000` |
| `20261120135005` | `messages_attachments_and_location` | `20261120230000_messages_attachments_and_location.sql` | `20261120230000` |
| `20261120135103` | `messages_security_cleanup` | `20261121000000_messages_security_cleanup.sql` | `20261121000000` |
| `20261120152504` | `hybrid_media_storage_metadata` | `20261120170000_hybrid_media_storage_metadata.sql` | `20261120170000` |
| `20261121023245` | `message_edit_delete` | `20261121120000_message_edit_delete.sql` | `20261121120000` |
| `20261121035346` | `real_account_discovery` | `20261121090000_real_account_discovery.sql` | `20261121090000` |
| `20261121063843` | `creator_draft_media_storage` | `20261119170000_creator_draft_media_storage.sql` | `20261119170000` |
| `20261122153012` | `clubs_shared_directory_memberships_rsvps` | `20261122150000_clubs_shared_directory_memberships_rsvps.sql` | `20261122150000` |
| `20261122221622` | `daily_post_view_insights` | `20261123000100_daily_post_view_insights.sql` | `20261123000100` |
| `20261122222323` | `authorize_post_view_recording` | `20261123000200_authorize_post_view_recording.sql` | `20261123000200` |
| `20261123084645` | `fix_media_comment_notification_foreign_key` | `20261123000400_fix_media_comment_notification_foreign_key.sql` | `20261123000400` |
| `20261123090845` | `private_profile_follow_requests` | `20261123000700_private_profile_follow_requests.sql` | `20261123000700` |
| `20261123124053` | `offline_message_idempotency` | `20261123120000_offline_message_idempotency.sql` | `20261123120000` |
| `20261123145833` | `balanced_pillar_feed` | `20261123130000_balanced_pillar_feed.sql` | `20261123130000` |
| `20261123150658` | `secure_balanced_feed_affinity` | `20261123150000_secure_balanced_feed_affinity.sql` | `20261123150000` |
| `20261123150753` | `record_balanced_feed_completions` | `20261123160000_record_balanced_feed_completions.sql` | `20261123160000` |
| `20261123153827` | `add_nexora_not_interested_feedback` | `20261123170000_add_nexora_not_interested_feedback.sql` | `20261123170000` |
| `20261123154109` | `personalize_nexora_feed_slot_ratios` | `20261123180000_personalize_nexora_feed_slot_ratios.sql` | `20261123180000` |
| `20261123194102` | `fix_academy_community_feed_media_type_cast` | `20261123190000_fix_academy_community_feed_media_type_cast.sql` | `20261123190000` |
| `20261123194413` | `enable_realtime_for_direct_messages_and_academy_posts` | `20261123191000_enable_realtime_for_direct_messages_and_academy_posts.sql` | `20261123191000` |
| `20261123194529` | `only_return_discoverable_public_profile_targets` | `20261123192000_only_return_discoverable_public_profile_targets.sql` | `20261123192000` |
| `20261123195429` | `allow_direct_view_of_public_profiles_not_in_discovery` | `20261123193000_allow_direct_view_of_public_profiles_not_in_discovery.sql` | `20261123193000` |
| `20261123205822` | `allow_authenticated_arena_poll_private_channels` | `20261123210000_allow_authenticated_arena_poll_private_channels.sql` | `20261123210000` |
| `20261124180208` | `fix_direct_message_delete_body_constraint` | `20261124190000_fix_direct_message_delete_body_constraint.sql` | `20261124190000` |
| `20261124202108` | `sportscore_sync_auth_and_cron` | `20261124201500_sportscore_sync_auth_and_cron.sql` | `20261124201500` |
| `20261125104547` | `arena_pubg_score_idempotency` | `20261125104500_arena_pubg_score_idempotency.sql` | `20261125104500` |
| `20261125104722` | `arena_game_platform_format_validation` | `20261125105000_arena_game_platform_format_validation.sql` | `20261125105000` |
| `20261125123557` | `arena_exclusive_football_club_picks` | `20261125130000_arena_exclusive_football_club_picks.sql` | `20261125130000` |
| `20261125130207` | `arena_game_launch_and_room_details` | `20261125150000_arena_game_launch_and_room_details.sql` | `20261125150000` |
| `20261125135257` | `arena_matchday_engagement` | `20261125170000_arena_matchday_engagement.sql` | `20261125170000` |
| `20261125135327` | `arena_scorer_sync_metadata_rls` | `20261125180000_arena_scorer_sync_metadata_rls.sql` | `20261125180000` |
| `20261125135435` | `arena_match_poll_result_privacy` | `20261125190000_arena_match_poll_result_privacy.sql` | `20261125190000` |
| `20261125174902` | `add_news_thumbnail_url` | `20261125190000_add_news_thumbnail_url.sql` | `20261125190000` |
| `20261125180734` | `cache_news_thumbnail_lookups` | `20261125210000_cache_news_thumbnail_lookups.sql` | `20261125210000` |
| `20261126092119` | `add_news_story_video_url` | `20261126100000_add_news_story_video_url.sql` | `20261126100000` |
| `20261127054036` | `secure_peer_calls_contacts` | `20261126130000_secure_peer_calls_contacts.sql` | `20261126130000` |
| `20261127075901` | `nexora_call_push_dispatch` | `20261127101000_nexora_call_push_dispatch.sql` | `20261127101000` |
| `20261127075955` | `nexora_call_push_secret_rpc` | `20261127102000_nexora_call_push_secret_rpc.sql` | `20261127102000` |
| `20261127080042` | `nexora_expire_stale_call_rings` | `20261127103000_nexora_expire_stale_call_rings.sql` | `20261127103000` |
| `20261127113833` | `nexora_reliable_call_lifecycle` | `20261127120000_nexora_reliable_call_lifecycle.sql` | `20261127120000` |
| `20261128165221` | `create_licensed_entertainment_catalog` | `20261128000100_create_licensed_entertainment_catalog.sql` | `20261128000100` |
| `20261128174922` | `split_arena_football_sync_tasks` | `20261128000200_split_arena_football_sync_tasks.sql` | `20261128000200` |
| `20261201175716` | `promotion_financial_foundation` | `20261130123000_promotion_financial_foundation.sql` | `20261130123000` |
| `20261201175721` | `atomic_promotion_wallet_posting` | `20261130140000_atomic_promotion_wallet_posting.sql` | `20261130140000` |
| `20261201175726` | `promotion_wallet_reconciliation` | `20261130143000_promotion_wallet_reconciliation.sql` | `20261130143000` |
| `20261201175730` | `promotion_campaign_financial_reconciliation` | `20261130150000_promotion_campaign_financial_reconciliation.sql` | `20261130150000` |
| `20261201175735` | `atomic_promotion_ledger_posting` | `20261130160000_atomic_promotion_ledger_posting.sql` | `20261130160000` |
| `20261201175740` | `promotion_campaign_model` | `20261130170000_promotion_campaign_model.sql` | `20261130170000` |
| `20261201175748` | `promotion_wallet_read_rpc` | `20261130171000_promotion_wallet_read_rpc.sql` | `20261130171000` |
| `20261201175752` | `promotion_campaign_creation_idempotency` | `20261130172000_promotion_campaign_creation_idempotency.sql` | `20261130172000` |
| `20261201175757` | `promotion_paystack_activation_replay_guard` | `20261130173000_promotion_paystack_activation_replay_guard.sql` | `20261130173000` |
| `20261201175801` | `promotion_wallet_read_policy` | `20261130173500_promotion_wallet_read_policy.sql` | `20261130173500` |
| `20261201175805` | `promotion_campaign_timing_constraint` | `20261130174000_promotion_campaign_timing_constraint.sql` | `20261130174000` |
| `20261201175810` | `promotion_campaign_lifecycle` | `20261130190000_promotion_campaign_lifecycle.sql` | `20261130190000` |
| `20261201175818` | `promotion_campaign_expiry` | `20261130200000_promotion_campaign_expiry.sql` | `20261130200000` |
| `20261201175823` | `promotion_late_paystack_payment_guard` | `20261130210000_promotion_late_paystack_payment_guard.sql` | `20261130210000` |
| `20261201175827` | `sponsored_pin_join_attribution` | `20261130210500_sponsored_pin_join_attribution.sql` | `20261130210500` |
| `20261201175832` | `sponsored_pin_attribution_fingerprints` | `20261130211000_sponsored_pin_attribution_fingerprints.sql` | `20261130211000` |
| `20261201175836` | `sponsored_pin_click_post_target` | `20261130212000_sponsored_pin_click_post_target.sql` | `20261130212000` |
| `20261201175841` | `sponsored_pin_last_click_events` | `20261130213000_sponsored_pin_last_click_events.sql` | `20261130213000` |
| `20261201175850` | `sponsored_pin_risk_and_account_age` | `20261130214000_sponsored_pin_risk_and_account_age.sql` | `20261130214000` |
| `20261201175855` | `sponsored_pin_social_event_capture` | `20261130215000_sponsored_pin_social_event_capture.sql` | `20261130215000` |
| `20261201175859` | `secure_sponsored_pin_click_recording` | `20261130216000_secure_sponsored_pin_click_recording.sql` | `20261130216000` |
| `20261201175904` | `sponsored_pin_profile_visit_last_click_fix` | `20261130217000_sponsored_pin_profile_visit_last_click_fix.sql` | `20261130217000` |
| `20261201175909` | `sponsored_pin_scoring_and_settlement` | `20261130220000_sponsored_pin_scoring_and_settlement.sql` | `20261130220000` |
| `20261201175913` | `sponsored_pin_personal_score_history` | `20261130221000_sponsored_pin_personal_score_history.sql` | `20261130221000` |
| `20261201175920` | `sponsored_pin_social_event_reversals` | `20261130222000_sponsored_pin_social_event_reversals.sql` | `20261130222000` |
| `20261202074458` | `account_health_verification` | `20261202120000_account_health_verification.sql` | `20261202120000` |
| `20261202084612` | `automated_account_health_v1` | `20261202150000_automated_account_health_v1.sql` | `20261202150000` |
| `20261202084708` | `admin_account_search_audit` | `20261202170000_admin_account_search_audit.sql` | `20261202170000` |
| `20261202085357` | `account_health_existing_user_backfill` | `20261202180000_account_health_existing_user_backfill.sql` | `20261202180000` |
| `20261202131307` | `account_health_good_standing` | `20261202190000_account_health_good_standing.sql` | `20261202190000` |
| `20261202131310` | `personalized_feed_watch_signals` | `20261202200000_personalized_feed_watch_signals.sql` | `20261202200000` |
| `20261202154637` | `nexora_private_webrtc_signalling` | `20261202180000_nexora_private_webrtc_signalling.sql` | `20261202180000` |
| `20261202161233` | `seed_commercially_cleared_open_films` | `20261202170000_seed_commercially_cleared_open_films.sql` | `20261202170000` |
| `20261202161713` | `expand_open_film_catalog` | `20261202180000_expand_open_film_catalog.sql` | `20261202180000` |
| `20261205170829` | `account_health_automatic_decision_precedence` | `20261205200000_account_health_automatic_decision_precedence.sql` | `20261205200000` |
| `20261205183748` | `promotion_total_budget_pacing` | `20261205220000_promotion_total_budget_pacing.sql` | `20261205220000` |
| `20261205183816` | `admin_promotion_finance_snapshot` | `20261206090000_admin_promotion_finance_snapshot.sql` | `20261206090000` |
| `20261205192421` | `promotion_lifecycle_scheduler` | `20261205161000_promotion_lifecycle_scheduler.sql` | `20261205161000` |
| `20261208050822` | `secure_mpesa_b2c_payout_processor` | `20261207090000_secure_mpesa_b2c_payout_processor.sql` | `20261207090000` |
| `20261208102326` | `creator_marketplace_setup_foundation` | `20261208110000_creator_marketplace_setup_foundation.sql` | `20261208110000` |
| `20261208110503` | `creator_marketplace_campaign_workflows` | `20261208150000_creator_marketplace_campaign_workflows.sql` | `20261208150000` |
| `20261208111958` | `creator_marketplace_creator_discovery` | `20261208160000_creator_marketplace_creator_discovery.sql` | `20261208160000` |
| `20261209125051` | `manual_kyc_review_foundation` | `20261208170000_manual_kyc_review_foundation.sql` | `20261208170000` |
| `20261209184234` | `moderation_requires_review_evidence` | `20261209190000_moderation_requires_review_evidence.sql` | `20261209190000` |
| `20261210131323` | `squad_profile_edit_avatar_delete` | `20261210140000_squad_profile_edit_avatar_delete.sql` | `20261210140000` |
| `20261210131433` | `squad_creator_delete_guard` | `20261210142000_squad_creator_delete_guard.sql` | `20261210142000` |
| `20261210144205` | `squad_cover_and_subgroups` | `20261210155900_squad_cover_and_subgroups.sql` | `20261210155900` |
| `20261210144658` | `squad_cover_profile_update_rpc` | `20261210160000_squad_cover_profile_update_rpc.sql` | `20261210160000` |
| `20261210151847` | `keep_older_public_posts_in_home_feed` | `20261210173000_keep_older_public_posts_in_home_feed.sql` | `20261210173000` |
| `20261210161240` | `enforce_daily_media_upload_limits` | `20261210190000_enforce_daily_media_upload_limits.sql` | `20261210190000` |
| `20261210161722` | `align_daily_upload_tiers_and_exclude_posters` | `20261210193000_align_daily_upload_tiers_and_exclude_posters.sql` | `20261210193000` |
| `20261210162649` | `account_storage_quotas` | `20261210192300_account_storage_quotas.sql` | `20261210192300` |
| `20261210162747` | `expire_storage_reservations` | `20261210193000_expire_storage_reservations.sql` | `20261210193000` |
| `20261210162858` | `fix_storage_reservation_completion` | `20261210193200_fix_storage_reservation_completion.sql` | `20261210193200` |
| `20261210163108` | `enforce_daily_supabase_media_uploads` | `20261210193400_enforce_daily_supabase_media_uploads.sql` | `20261210193400` |
| `20261210192417` | `duration_normalized_feed_retention` | `20261210180000_duration_normalized_feed_retention.sql` | `20261210180000` |
| `20261210193417` | `creator_exposure_fairness` | `20261210190000_creator_exposure_fairness.sql` | `20261210190000` |
| `20261210195148` | `home_feed_creator_diversity` | `20261210200000_home_feed_creator_diversity.sql` | `20261210200000` |
| `20261210200816` | `home_feed_new_creator_discovery` | `20261210210000_home_feed_new_creator_discovery.sql` | `20261210210000` |
| `20261211075124` | `creator_analytics_attribution` | `20261211220000_creator_analytics_attribution.sql` | `20261211220000` |
| `20261211114743` | `dedupe_daily_post_views_and_toggle_reposts` | `20261211000200_dedupe_daily_post_views_and_toggle_reposts.sql` | `20261211000200` |
| `20261211125850` | `user_media_post_collaborators` | `20261211000100_user_media_post_collaborators.sql` | `20261211000100` |
| `20261211131647` | `profile_post_owner_controls` | `20261211000200_profile_post_owner_controls.sql` | `20261211000200` |
| `20261216092749` | `nexora_stories_24h` | `20261216100000_nexora_stories_24h.sql` | `20261216100000` |
| `20261216152304` | `allow_story_media_storage_reservations` | `20261216000100_allow_story_media_storage_reservations.sql` | `20261216000100` |
| `20261216175451` | `complete_broadcast_channel_features` | `20261216150000_complete_broadcast_channel_features.sql` | `20261216150000` |
| `20261218071841` | `broadcast_channel_visibility_and_realtime` | `20261218110000_broadcast_channel_visibility_and_realtime.sql` | `20261218110000` |
| `20261218074807` | `broadcast_member_notifications` | `20261218140000_broadcast_member_notifications.sql` | `20261218140000` |
| `20261218080118` | `broadcast_channel_browser_push` | `20261219100000_broadcast_channel_browser_push.sql` | `20261219100000` |
| `20261218085036` | `secure_channel_daily_upload_rpc` | `20261218152000_secure_channel_daily_upload_rpc.sql` | `20261218152000` |
| `20261218094458` | `accepted_collaborators_can_view_public_posts` | `20261218160000_accepted_collaborators_can_view_public_posts.sql` | `20261218160000` |
| `20261220120125` | `message_conversation_preferences` | `20261220140000_message_conversation_preferences.sql` | `20261220140000` |
| `20261220141818` | `create_message_stars` | `20261220170000_create_message_stars.sql` | `20261220170000` |
| `20261221080843` | `reel_studio_metadata_persistence` | `20261221120000_reel_studio_metadata_persistence.sql` | `20261221120000` |
| `20261221081305` | `reel_comment_timestamp_anchors` | `20261221130000_reel_comment_timestamp_anchors.sql` | `20261221130000` |
| `20261221081408` | `reel_audience_retention_curve` | `20261221140000_reel_audience_retention_curve.sql` | `20261221140000` |
| `20261221081542` | `move_reel_retention_to_private_schema` | `20261221150000_move_reel_retention_to_private_schema.sql` | `20261221150000` |
| `20261223110525` | `edits_private_cloud_projects` | `20261223140500_edits_private_cloud_projects.sql` | `20261223140500` |
| `20261226200143` | `idempotent_offline_media_comments` | `20261226000100_idempotent_offline_media_comments.sql` | `20261226000100` |
| `20261227054759` | `offline_attachment_reservation_recovery` | `20261227084000_offline_attachment_reservation_recovery.sql` | `20261227084000` |
| `20261229134611` | `post_product_channel_tags` | `20261229130000_post_product_channel_tags.sql` | `20261229130000` |
| `20261230082731` | `ai_video_generation_daily_quotas` | `20261230110000_ai_video_generation_daily_quotas.sql` | `20261230110000` |
| `20261230082915` | `fix_ai_video_generation_reservation_terminal_states` | `20261230114500_fix_ai_video_generation_reservation_terminal_states.sql` | `20261230114500` |
| `20261230091531` | `subscription_expiry_entitlement_enforcement` | `20261230150000_subscription_expiry_entitlement_enforcement.sql` | `20261230150000` |
| `20261230091545` | `subscription_tier_creator_commissions` | `20261230160000_subscription_tier_creator_commissions.sql` | `20261230160000` |
| `20261230094351` | `paystack_fee_net_profit_accounting` | `20261230180000_paystack_fee_net_profit_accounting.sql` | `20261230180000` |
| `20261230110909` | `merchant_product_catalog` | `20261230200000_merchant_product_catalog.sql` | `20261230200000` |
| `20261230110950` | `merchant_product_image_storage` | `20261230210000_merchant_product_image_storage.sql` | `20261230210000` |
| `20261230112738` | `secure_merchant_orders` | `20261230220000_secure_merchant_orders.sql` | `20261230220000` |
| `20261230112741` | `store_order_read_permissions` | `20261230230000_store_order_read_permissions.sql` | `20261230230000` |
| `20261230113856` | `merchant_order_fulfillment` | `20261230240000_merchant_order_fulfillment.sql` | `20261230240000` |
| `20261230114948` | `store_order_shipping_tracking` | `20261230250000_store_order_shipping_tracking.sql` | `20261230250000` |
| `20261230130209` | `store_order_issue_center` | `20261230260000_store_order_issue_center.sql` | `20261230260000` |
| `20261230130838` | `store_order_issue_responses` | `20261230270000_store_order_issue_responses.sql` | `20261230270000` |
| `20261230133735` | `admin_store_order_issue_review` | `20261230280000_admin_store_order_issue_review.sql` | `20261230280000` |

## Remote entries without same-name local files

| Remote version | Migration name |
|---|---|
| `20261108095124` | `nexora_club_realtime_data` |
| `20261108113008` | `add_social_content_persistence` |
| `20261108113055` | `add_message_threads` |
| `20261108113852` | `add_post_media_storage` |
| `20261108121542` | `add_reports_and_checkins` |
| `20261108123553` | `add_profile_settings` |
| `20261108133352` | `add_social_graph_and_recommendations` |
| `20261110151417` | `create_kyc_verifications_and_private_storage` |
| `20261117104243` | `extend_content_moderation` |
| `20261117105354` | `admin_remove_reported_content` |
| `20261117113157` | `create_platform_admin_audit_logs` |
| `20261117113228` | `restrict_platform_admin_audit_log_privileges` |
| `20261117114754` | `create_support_centre_tables` |
| `20261117140355` | `platform_admin_roles` |
| `20261117140358` | `platform_settings_storage` |
| `20261117140429` | `platform_settings_creator_fee_reader_fix` |
| `20261117194757` | `add_start_review_audit_action` |
| `20261117202647` | `creator_payout_processing_foundation` |
| `20261117202928` | `support_paystack_and_mpesa_payout_providers` |
| `20261117203107` | `add_payment_provider_event_inbox` |
| `20261118115123` | `add_admin_wallet_finance_read` |
| `20261118115143` | `add_my_platform_admin_check` |
| `20261118133052` | `creator_payout_requests_minimum_kes_1000` |
| `20261118133225` | `creator_payout_request_cancellation` |
| `20261118155103` | `creator_payout_destination_review_queue` |
| `20261118155141` | `secure_admin_review_creator_payout_destination` |
| `20261118182905` | `admin_manual_creator_payout_processing` |
| `20261118183455` | `require_verified_destination_for_manual_completion` |
| `20261118191304` | `secure_post_deletion_ownership` |
| `20261118191723` | `cascade_delete_post_dependents` |
| `20261119024251` | `add_admin_support_ticket_api` |
| `20261122153656` | `clubs_member_leave_and_rsvp_suspension_guard` |
| `20261122153846` | `clubs_enable_realtime_publication` |
| `20261122154037` | `clubs_channel_announcements_and_unread` |
| `20261122154125` | `clubs_restrict_suspension_policies_and_message_pin_rpc` |
| `20261122154646` | `clubs_enforce_directory_foreign_keys` |
| `20261122211718` | `private_live_location_sharing` |
| `20261122212025` | `fix_live_location_request_policy` |
| `20261122212102` | `tighten_live_location_approval_policy` |
| `20261123090516` | `instagram_style_media_views_privacy_and_saves` |
| `20261123090702` | `enforce_private_profile_visibility_for_legacy_posts` |
| `20261123091024` | `allow_requester_cancel_follow_request` |
| `20261123091113` | `allow_follow_request_notification_kind` |
| `20261123091153` | `restrict_media_comments_to_visible_content` |
| `20261127054142` | `remove_duplicate_profile_invite_index` |
| `20261127075520` | `nexora_call_push_delivery` |
| `20261129032512` | `create_paid_boost_campaign_engine` |
| `20261129032727` | `add_sponsored_reel_delivery_and_paystack_escrow` |
| `20261129033056` | `add_boost_campaign_action_and_stats` |
| `20261129033233` | `harden_boost_escrow_and_campaign_expiry` |
| `20261202131316` | `re_evaluate_existing_accounts_good_standing_v2` |
| `20261208105833` | `creator_marketplace_brand_approvals` |
| `20261210144249` | `squad_cover_directory_and_subgroup_creator` |
| `20261216094533` | `20261216120000_allow_story_daily_upload_reservations` |
| `20261216124101` | `20261216140000_complete_reserved_supabase_uploads` |
| `20261216140550` | `20261217000100_story_editor_foundation.sql` |
| `20261216140553` | `20261217000200_creator_music_library.sql` |
| `20261216140556` | `20261217000300_story_interactive_stickers.sql` |
| `20261216140558` | `20261217000400_story_draft_persistence.sql` |
| `20261216140601` | `20261217000500_private_story_media.sql` |
| `20261216173713` | `enforce_single_channel_and_fix_channel_message_rls` |
| `20261228023449` | `create_ai_processing_jobs` |
| `20261228023510` | `expand_ai_processing_job_operations` |
| `20261230142645` | `harden_payment_provider_event_inbox` |

## Local filenames without same-name remote entries

| Local prefix | Local filename |
|---|---|
| `20261111000100` | `20261111000100_increment_post_views.sql` |
| `20261111000200` | `20261111000200_user_media_post_engagement.sql` |
| `20261111000300` | `20261111000300_user_media_posts_feed_rls.sql` |
| `20261111000400` | `20261111000400_canonical_post_engagement_rpc.sql` |
| `20261114000100` | `20261114000100_enable_notifications_realtime.sql` |
| `20261114000200` | `20261114000200_notifications_delete_policy.sql` |
| `20261114000300` | `20261114000300_activity_notifications.sql` |
| `20261118000100` | `20261118000100_create_verified_wallet_topups.sql` |
| `20261122153000` | `20261122153000_clubs_member_leave_and_rsvp_guard.sql` |
| `20261122160000` | `20261122160000_clubs_enable_realtime.sql` |
| `20261122170000` | `20261122170000_clubs_channel_announcements_unread.sql` |
| `20261122173000` | `20261122173000_clubs_restrictive_policies_and_pin_rpc.sql` |
| `20261122180000` | `20261122180000_clubs_directory_foreign_keys.sql` |
| `20261123000300` | `20261123000300_academy_community_feed_and_free_courses.sql` |
| `20261123000400` | `20261123000400_academy_community_engagement_breakdown.sql` |
| `20261123000500` | `20261123000500_instagram_style_views_discovery_and_saves.sql` |
| `20261123000600` | `20261123000600_enforce_private_profile_content_visibility.sql` |
| `20261124160000` | `20261124160000_allow_unrepost_user_media_post.sql` |
| `20261124161000` | `20261124161000_secure_comment_rpc_visibility.sql` |
| `20261124170000` | `20261124170000_guard_profile_post_engagement_visibility.sql` |
| `20261127100000` | `20261127100000_nexora_call_push_subscriptions.sql` |
| `20261129100000` | `20261129100000_paid_boost_campaign_engine.sql` |
| `20261210190000` | `20261210190000_nexora_stable_feed_sessions.sql` |
| `20261210194500` | `20261210194500_extend_storage_quotas_chat_academy.sql` |
| `20261210195000` | `20261210195000_fix_completed_storage_reservation_check.sql` |
| `20261210195500` | `20261210195500_include_chat_academy_in_daily_upload_limits.sql` |
| `20261210195600` | `20261210195600_allow_chat_academy_daily_upload_providers.sql` |
| `20261210195700` | `20261210195700_allow_group_owners_to_delete_chat_attachments.sql` |
| `20261210203000` | `20261210203000_fix_r2_storage_reservations_and_personal_tier.sql` |
| `20261210210000` | `20261210210000_creator_role_storage_allowance.sql` |
| `20261210211500` | `20261210211500_business_free_creator_tier_limits.sql` |
| `20261216120000` | `20261216120000_allow_story_daily_upload_reservations.sql` |
| `20261216120000` | `20261216120000_enforce_single_broadcast_channel_and_fix_rls.sql` |
| `20261216140000` | `20261216140000_complete_reserved_supabase_uploads.sql` |
| `20261217000100` | `20261217000100_story_editor_foundation.sql` |
| `20261217000200` | `20261217000200_creator_music_library.sql` |
| `20261217000300` | `20261217000300_story_interactive_stickers.sql` |
| `20261217000400` | `20261217000400_story_draft_persistence.sql` |
| `20261217000500` | `20261217000500_private_story_media.sql` |
| `20261218120000` | `20261218120000_fix_collaboration_invite_notifications.sql` |
| `20261218130000` | `20261218130000_channel_viewer_insights.sql` |
| `20261218150000` | `20261218150000_channel_rich_media_voice.sql` |
| `20261218151000` | `20261218151000_allow_channel_daily_upload_reservations.sql` |
| `20261227150000` | `20261227150000_secure_accepted_dm_blocking.sql` |

## Duplicate local timestamp prefixes

### `20261123000400`

- `20261123000400_academy_community_engagement_breakdown.sql`
- `20261123000400_fix_media_comment_notification_foreign_key.sql`
### `20261125190000`

- `20261125190000_add_news_thumbnail_url.sql`
- `20261125190000_arena_match_poll_result_privacy.sql`
### `20261202170000`

- `20261202170000_admin_account_search_audit.sql`
- `20261202170000_seed_commercially_cleared_open_films.sql`
### `20261202180000`

- `20261202180000_account_health_existing_user_backfill.sql`
- `20261202180000_expand_open_film_catalog.sql`
- `20261202180000_nexora_private_webrtc_signalling.sql`
### `20261210190000`

- `20261210190000_creator_exposure_fairness.sql`
- `20261210190000_enforce_daily_media_upload_limits.sql`
- `20261210190000_nexora_stable_feed_sessions.sql`
### `20261210193000`

- `20261210193000_align_daily_upload_tiers_and_exclude_posters.sql`
- `20261210193000_expire_storage_reservations.sql`
### `20261210210000`

- `20261210210000_creator_role_storage_allowance.sql`
- `20261210210000_home_feed_new_creator_discovery.sql`
### `20261211000200`

- `20261211000200_dedupe_daily_post_views_and_toggle_reposts.sql`
- `20261211000200_profile_post_owner_controls.sql`
### `20261216120000`

- `20261216120000_allow_story_daily_upload_reservations.sql`
- `20261216120000_enforce_single_broadcast_channel_and_fix_rls.sql`

## Safe reconciliation procedure

1. Obtain an authoritative export of the remote migration ledger and any available original SQL artifacts/checksums from deployment history or CI artifacts.
2. For every remote entry, recover the exact SQL artifact that was applied. Compare its checksum or normalized SQL against the corresponding repository artifact; do not infer equivalence from names.
3. Classify each mismatch as renamed file, remote-only migration, local-only/unapplied migration, duplicate timestamp, or out-of-band deployment. Preserve all original evidence.
4. Review the full mapping with a second engineer and capture the decision for each row.
5. Only then prepare a controlled local-history reconciliation plan and validate it against an isolated preview database. Preserve the remote ledger; do not replay already-applied DDL.
6. Keep Marketplace disabled until the separate escrow implementation and its tests/security/finance gates are complete.

## Explicit prohibitions during reconciliation

- Do not run `supabase migration repair` as a bulk fix.
- Do not run `supabase db reset` against production.
- Do not call production migration-application tools or apply DDL to production.
- Do not use timestamp renaming to conceal missing or duplicate migration history.
- Do not activate Marketplace, post funds, issue refunds, or issue payouts.

## Current conclusion

The metadata proves substantial version/name drift but cannot establish the exact SQL previously applied. Original migration SQL/checksum evidence is required before safely resolving the mismatch. Production schema and financial data remain unchanged.

## Follow-up evidence recovery check — 2026-12-30

A further read-only recovery pass checked the connected GitHub and Supabase sources:

- GitHub Actions repository artifact listing returned **zero artifacts**.
- The repository release listing returned **zero releases**.
- The exact local path `supabase/migrations/20261119102000_academy_creator_content_lifecycle.sql` has one recorded path-history commit, `d76be6e6b385d039fc747c846f9b499752cafa6d` (2026-11-19 07:55:38 UTC). This establishes the earliest available GitHub path-history record, not the remote-applied SQL body.
- Searching GitHub commits for the remote timestamped name `20261119075448_academy_creator_content_lifecycle` returned no commit.
- The connected Supabase project is `ACTIVE_HEALTHY`; its only listed branch is `main`, reported as `MIGRATIONS_FAILED`. No separate preview branch is available in this project.
- The branch status is consistent with the already observed migration integration failure; it is not proof that any particular local SQL file matches the remote ledger.

### Updated recovery conclusion

The currently connected GitHub/Supabase surfaces do not expose a verified original SQL export, migration checksum set, release bundle, or Actions artifact for the missing/mismatched history. The earliest Git path-history record is useful provenance but cannot certify equivalence to the SQL previously applied to production.

**No migration repair, reset, DDL, grants, Auth configuration, extension changes, or production writes were performed.** Do not create a replacement migration from a name-only match or mark remote versions as applied based on this evidence. The next valid evidence source must be an authoritative database backup/export or the original deployment machine/bundle/log containing the exact SQL payloads.


## Follow-up recovery: original SQL found in remote migration ledger — 2026-12-30

A read-only query of `supabase_migrations.schema_migrations` found that the remote ledger retains the applied SQL statements, even though the standard migration-listing interface only returns versions and names.

Verified aggregate results:

- Remote ledger rows: **258**.
- Rows with non-empty original SQL in `statements`: **258**.
- Rows without SQL statements: **0**.
- Total recorded statement entries: **258** (one per migration row).
- Total retrieved SQL text size: **1,107,364 bytes**.
- Rows with rollback statements: **0**.
- Remote version range: `20261108095124` through `20261230142645`.

The ledger also exposes `created_by`, `idempotency_key`, and `rollback` columns. A reproducible MD5 inventory can be computed from `array_to_string(statements, E'\\n;\\n')`; this digest is calculated from the recovered SQL text and is not a pre-existing Supabase checksum.

### Direct SQL comparison proof

The remote migration `20261119075448 / academy_creator_content_lifecycle` was compared against the repository file `supabase/migrations/20261119102000_academy_creator_content_lifecycle.sql`. The recovered remote SQL and local file contents are **exactly equal after normalizing CRLF to LF and trimming surrounding whitespace** (both 13,919 characters).

This proves that at least one important timestamp-drift entry is a filename/version mismatch rather than a SQL-body mismatch. It does not yet prove equivalence for all 258 rows.

### Revised recovery conclusion and safe next steps

The earlier conclusion that the connected sources did not expose original applied SQL is superseded. The original SQL bodies are recoverable from the production migration ledger. The blocker is now a complete, deterministic reconciliation of all remote SQL bodies against the 238 local migration files, including renamed files, remote-only SQL, local-only files, and duplicate local timestamp prefixes.

1. Export and preserve all 258 remote SQL bodies and their computed digests as read-only evidence.
2. Compare each remote SQL body against every plausible local migration file by normalized content, not only by filename or timestamp.
3. Classify exact matches, modified bodies, remote-only bodies, local-only files, and duplicate-prefix collisions. Preserve a one-to-many mapping where appropriate.
4. Review the full mapping and any unmatched SQL before proposing a local-history repair.
5. Validate any eventual reconciliation in an isolated database. Do not replay remote-applied DDL.
6. Keep Marketplace disabled until migration reconciliation and the separate escrow/payment safety gates are complete.

**No production migration repair, reset, DDL, grants, Auth changes, or other database writes were performed during this recovery inspection.**
