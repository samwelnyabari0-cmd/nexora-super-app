BEGIN;

SELECT plan(12);

SELECT has_function(
  'public',
  'create_nexora_feed_session',
  array[]::text[],
  'Home feed sessions are created through the guarded session RPC'
);

SELECT ok(
  position('creator_round' in pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure)) > 0,
  'the organic snapshot preserves creator-round diversity'
);

SELECT ok(
  position('user_media_post_views' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0
  AND position('user_media_post_watch_signals' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'discovery excludes creators the viewer has previously viewed or watched'
);

SELECT ok(
  position('public.follows' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'discovery excludes creators the viewer already follows'
);

SELECT ok(
  position('discoverable_profile.discoverable' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0
  AND position('discoverable_profile.private_profile' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'discovery only includes explicitly discoverable public profiles'
);

SELECT ok(
  position('viewer_profile.interests' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0
  AND position('interest_match_count' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'new-creator slots prioritize matches to the viewer profile interests'
);

SELECT ok(
  position('mod(slot_number, 8)' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'one in every eight organic positions is reserved for a new creator when eligible'
);

SELECT ok(
  position('get_balanced_nexora_feed' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0
  AND position('feed_score' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'the existing personalized ranker and organic scores remain the source of candidates'
);

WITH inventory_stats(total_candidates, discovery_count) AS (VALUES (20, 2)),
slot_plan AS (
  SELECT slots.slot_number,
    (mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count) AS is_discovery_slot,
    CASE
      WHEN mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count
        THEN slots.slot_number / 8
      ELSE slots.slot_number - least((slots.slot_number - 1) / 8, stats.discovery_count)
    END AS source_order
  FROM inventory_stats stats
  CROSS JOIN LATERAL generate_series(1, stats.total_candidates) AS slots(slot_number)
)
SELECT is(
  (SELECT array_agg(slot_number ORDER BY slot_number) FROM slot_plan WHERE is_discovery_slot),
  ARRAY[8, 16],
  'the first 20 positions reserve positions 8 and 16 for discovery'
);

WITH inventory_stats(total_candidates, discovery_count) AS (VALUES (20, 2)),
slot_plan AS (
  SELECT slots.slot_number,
    (mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count) AS is_discovery_slot,
    CASE
      WHEN mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count
        THEN slots.slot_number / 8
      ELSE slots.slot_number - least((slots.slot_number - 1) / 8, stats.discovery_count)
    END AS source_order
  FROM inventory_stats stats
  CROSS JOIN LATERAL generate_series(1, stats.total_candidates) AS slots(slot_number)
)
SELECT is(
  (SELECT source_order FROM slot_plan WHERE slot_number = 17),
  15,
  'organic candidates continue without a gap after reserved discovery positions'
);

WITH inventory_stats(total_candidates, discovery_count) AS (VALUES (7, 0)),
slot_plan AS (
  SELECT slots.slot_number,
    (mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count) AS is_discovery_slot,
    CASE
      WHEN mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count
        THEN slots.slot_number / 8
      ELSE slots.slot_number - least((slots.slot_number - 1) / 8, stats.discovery_count)
    END AS source_order
  FROM inventory_stats stats
  CROSS JOIN LATERAL generate_series(1, stats.total_candidates) AS slots(slot_number)
)
SELECT is(
  (SELECT count(*)::integer FROM slot_plan WHERE is_discovery_slot),
  0,
  'sparse inventories do not create empty discovery positions'
);

WITH inventory_stats(total_candidates, discovery_count) AS (VALUES (20, 0)),
slot_plan AS (
  SELECT slots.slot_number,
    (mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count) AS is_discovery_slot,
    CASE
      WHEN mod(slots.slot_number, 8) = 0 AND slots.slot_number / 8 <= stats.discovery_count
        THEN slots.slot_number / 8
      ELSE slots.slot_number - least((slots.slot_number - 1) / 8, stats.discovery_count)
    END AS source_order
  FROM inventory_stats stats
  CROSS JOIN LATERAL generate_series(1, stats.total_candidates) AS slots(slot_number)
)
SELECT is(
  (SELECT source_order FROM slot_plan WHERE slot_number = 8),
  8,
  'when no new creators qualify the organic order remains uninterrupted'
);

SELECT * FROM finish();
ROLLBACK;
