BEGIN;

SELECT plan(18);

SELECT has_table('public', 'user_media_post_watch_signals',
  'daily watch-time and replay signals are stored separately');
SELECT has_function('public', 'record_nexora_post_watch', array['uuid','integer','integer','boolean'],
  'authenticated clients record bounded watch signals');
SELECT ok(
  has_table_privilege('authenticated', 'public.user_media_post_watch_signals', 'select')
  AND NOT has_table_privilege('authenticated', 'public.user_media_post_watch_signals', 'insert')
  AND NOT has_table_privilege('authenticated', 'public.user_media_post_watch_signals', 'update'),
  'users can read only their own signals and cannot write signal rows directly'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.record_nexora_post_watch(uuid,integer,integer,boolean)', 'execute'),
  'anonymous users cannot submit watch signals'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.record_nexora_post_watch(uuid,integer,integer,boolean)', 'execute'),
  'authenticated users can submit watch signals through the guarded RPC'
);
SELECT ok(
  position('viewer_watch_seconds' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'feed ranking uses the current viewer watch-time signal'
);
SELECT ok(
  position('viewer_watch_ratio' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'feed ranking normalizes watch time against each video duration'
);
SELECT ok(
  position('creator_is_followed' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'feed ranking includes followed-creator affinity'
);
SELECT ok(
  position('user_media_post_not_interested' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'not-interested feedback continues to exclude unwanted posts'
);

SELECT ok(
  position('interval ''8 seconds''' in pg_get_functiondef('public.record_nexora_post_watch(uuid,integer,integer,boolean)'::regprocedure)) > 0,
  'watch-time updates are rate-limited to reduce repeated client inflation'
);
SELECT ok(
  position('p.view_count' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) = 0,
  'raw view counts are not used as recommendation ranking signals'
);

SELECT has_table('private', 'creator_feed_exposure_daily',
  'creator exposure is tracked in a non-public aggregate table');
SELECT has_function('private', 'record_creator_feed_exposure', array[]::text[],
  'post views update creator exposure without exposing viewer-level rows');
SELECT has_function('private', 'get_creator_exposure_bonus', array['uuid[]'],
  'feed ranking reads a bounded creator exposure adjustment');
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.creator_feed_exposure_daily'::regclass)
  AND NOT has_table_privilege('authenticated', 'private.creator_feed_exposure_daily', 'select')
  AND NOT has_table_privilege('authenticated', 'private.creator_feed_exposure_daily', 'insert'),
  'creator exposure rows remain inaccessible to client roles'
);
SELECT ok(
  position('get_creator_exposure_bonus' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'organic ranking applies a bounded creator exposure fairness adjustment'
);

SELECT has_trigger('public', 'user_media_post_views', 'capture_creator_feed_exposure',
  'verified post views are captured for creator exposure fairness');
SELECT ok(
  position('8.0 / sqrt' in pg_get_functiondef('private.get_creator_exposure_bonus(uuid[])'::regprocedure)) > 0,
  'creator exposure bonus is capped at eight points and decays with recent unique reach'
);

SELECT * FROM finish();
ROLLBACK;
