BEGIN;

SELECT plan(8);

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
  position('creator_is_followed' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'feed ranking includes followed-creator affinity'
);
SELECT ok(
  position('user_media_post_not_interested' in pg_get_functiondef('public.get_balanced_nexora_feed(integer,integer)'::regprocedure)) > 0,
  'not-interested feedback continues to exclude unwanted posts'
);

SELECT * FROM finish();
ROLLBACK;
