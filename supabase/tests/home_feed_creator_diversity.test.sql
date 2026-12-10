BEGIN;

SELECT plan(3);

SELECT has_function(
  'public',
  'create_nexora_feed_session',
  array[]::text[],
  'Home feed sessions are created through the guarded session RPC'
);

SELECT ok(
  position('creator_round' in pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure)) > 0,
  'the Home feed snapshot assigns each creator a diversity round'
);

SELECT ok(
  position('order by creator_round' in lower(pg_get_functiondef('public.create_nexora_feed_session()'::regprocedure))) > 0,
  'creator rounds are ordered before the original organic rank within each round'
);

SELECT * FROM finish();
ROLLBACK;
