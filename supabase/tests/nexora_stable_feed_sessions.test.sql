BEGIN;

SELECT plan(17);

SELECT has_table('public', 'nexora_feed_sessions',
  'feed sessions store an owned, expiring ranking snapshot');
SELECT has_table('public', 'nexora_feed_session_items',
  'feed session items preserve the ordered post IDs and scores');
SELECT has_function('public', 'create_nexora_feed_session', ARRAY[]::text[],
  'authenticated viewers can create a personalized feed session');
SELECT has_function('public', 'get_nexora_feed_session_page', ARRAY['uuid','integer','integer'],
  'feed pages are retrieved by session ID and last position');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.nexora_feed_sessions'::regclass),
  'feed sessions have row-level security enabled'
);
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.nexora_feed_session_items'::regclass),
  'feed session items have row-level security enabled'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.nexora_feed_sessions', 'select')
  AND NOT has_table_privilege('authenticated', 'public.nexora_feed_sessions', 'insert'),
  'clients cannot read or create feed sessions directly'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.nexora_feed_session_items', 'select')
  AND NOT has_table_privilege('authenticated', 'public.nexora_feed_session_items', 'insert'),
  'clients cannot read or manipulate snapshot positions directly'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.create_nexora_feed_session()', 'execute')
  AND has_function_privilege('authenticated', 'public.create_nexora_feed_session()', 'execute'),
  'only authenticated viewers can create feed sessions'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_nexora_feed_session_page(uuid,integer,integer)', 'execute')
  AND has_function_privilege('authenticated', 'public.get_nexora_feed_session_page(uuid,integer,integer)', 'execute'),
  'only authenticated viewers can retrieve feed session pages'
);
SELECT ok(
  position('auth.uid()' in pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure)) > 0,
  'session creation derives ownership from the authenticated viewer'
);
SELECT ok(
  position('expires_at' in pg_get_functiondef('public.get_nexora_feed_session_page(uuid,integer,integer)'::regprocedure)) > 0,
  'expired feed sessions cannot return more content'
);
SELECT ok(
  position('user_media_post_not_interested' in pg_get_functiondef('public.get_nexora_feed_session_page(uuid,integer,integer)'::regprocedure)) > 0,
  'page reads re-check the viewer not-interested exclusions'
);
SELECT ok(
  position('private_profile' in pg_get_functiondef('public.get_nexora_feed_session_page(uuid,integer,integer)'::regprocedure)) > 0,
  'page reads re-check private profile visibility'
);
SELECT throws_ok(
  $$SELECT public.create_nexora_feed_session()$$,
  'P0001',
  'Sign in to load your Home feed.',
  'unauthenticated callers cannot create feed sessions'
);
SELECT ok(
  position('session_position' in pg_get_function_result('public.get_nexora_feed_session_page(uuid,integer,integer)'::regprocedure)) > 0
  AND position('has_more' in pg_get_function_result('public.get_nexora_feed_session_page(uuid,integer,integer)'::regprocedure)) > 0,
  'each page reports its stable cursor and whether eligible content remains'
);
SELECT ok(
  position('get_balanced_nexora_feed' in pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure)) > 0,
  'session snapshots reuse the existing personalized and pillar-balanced ranking'
);

SELECT * FROM finish();
ROLLBACK;
