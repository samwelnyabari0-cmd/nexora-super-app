BEGIN;
SELECT plan(5);
SELECT has_function(
  'public',
  'get_creator_audience_insights',
  ARRAY['date', 'date'],
  'creator audience analytics RPC exists'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_creator_audience_insights(date,date)', 'execute'),
  'anonymous users cannot read creator audience analytics'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.get_creator_audience_insights(date,date)', 'execute'),
  'authenticated creators can read their own aggregate analytics'
);
SELECT ok(
  position('auth.uid()' in pg_get_functiondef('public.get_creator_audience_insights(date,date)'::regprocedure)) > 0,
  'analytics function scopes its results to the authenticated creator'
);
SELECT ok(
  position('Africa/Nairobi' in pg_get_functiondef('public.get_creator_audience_insights(date,date)'::regprocedure)) > 0
  AND position('best_hour_ready' in pg_get_functiondef('public.get_creator_audience_insights(date,date)'::regprocedure)) > 0,
  'hourly analytics use East Africa time and expose the minimum-sample gate'
);
SELECT * FROM finish();
ROLLBACK;
