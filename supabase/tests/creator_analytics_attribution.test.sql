BEGIN;
SELECT plan(12);
SELECT has_table('public', 'creator_follow_events', 'append-only creator follow history exists');
SELECT has_table('public', 'creator_content_events', 'content attribution events exist');
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.creator_follow_events'::regclass)
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.creator_content_events'::regclass),
  'analytics event tables have row-level security enabled'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.creator_follow_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.creator_follow_events', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.creator_content_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.creator_content_events', 'SELECT'),
  'event identities are not directly readable by clients'
);
SELECT has_function('public', 'capture_creator_follow_event', ARRAY[]::text[], 'follow history trigger function exists');
SELECT has_trigger('public', 'follows', 'creator_follow_events_after_insert', 'follow inserts are recorded');
SELECT has_trigger('public', 'follows', 'creator_follow_events_after_delete', 'unfollows are recorded');
SELECT ok(
  NOT has_function_privilege('anon', 'public.record_creator_content_event(uuid,text,text,uuid)', 'execute')
  AND has_function_privilege('authenticated', 'public.record_creator_content_event(uuid,text,text,uuid)', 'execute'),
  'content event RPC is authenticated only'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_creator_analytics_attribution(date,date)', 'execute')
  AND has_function_privilege('authenticated', 'public.get_creator_analytics_attribution(date,date)', 'execute'),
  'analytics aggregate RPC is authenticated only'
);
SELECT ok(
  position('auth.uid()' in pg_get_functiondef('public.get_creator_analytics_attribution(date,date)'::regprocedure)) > 0
  AND position('Africa/Nairobi' in pg_get_functiondef('public.get_creator_analytics_attribution(date,date)'::regprocedure)) > 0,
  'analytics aggregates are creator-scoped and use East Africa dates'
);
SELECT ok(
  position('ON CONFLICT (event_key) DO NOTHING' in pg_get_functiondef('public.record_creator_content_event(uuid,text,text,uuid)'::regprocedure)) > 0,
  'content event retries are deduplicated by event key'
);
SELECT ok(
  position('event_type = ''impression''' in pg_get_functiondef('public.get_creator_analytics_attribution(date,date)'::regprocedure)) > 0
  AND position('event_type = ''view''' in pg_get_functiondef('public.get_creator_analytics_attribution(date,date)'::regprocedure)) > 0,
  'impressions and views are reported separately'
);
SELECT * FROM finish();
ROLLBACK;
