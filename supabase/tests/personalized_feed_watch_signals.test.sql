BEGIN;

SELECT plan(11);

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

SELECT * FROM finish();
ROLLBACK;
