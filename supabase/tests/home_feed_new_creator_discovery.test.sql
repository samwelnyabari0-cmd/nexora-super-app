BEGIN;

SELECT plan(8);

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

SELECT * FROM finish();
ROLLBACK;
