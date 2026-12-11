-- Creator analytics: append-only follow history, content attribution and privacy-safe aggregates.
-- Historical metrics begin when this migration is deployed; no backfill is inferred.

CREATE TABLE IF NOT EXISTS public.creator_follow_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  follower_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('follow', 'unfollow')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_follow_events_creator_time_idx
  ON public.creator_follow_events (creator_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS creator_follow_events_follower_idx
  ON public.creator_follow_events (follower_id);
ALTER TABLE public.creator_follow_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_follow_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.capture_creator_follow_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Skip service-role cascades and maintenance deletes (including account deletion).
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN
    IF TG_OP = 'INSERT' THEN RETURN NEW; ELSE RETURN OLD; END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.creator_follow_events (creator_id, follower_id, event_type, occurred_at)
    VALUES (NEW.following_id, NEW.follower_id, 'follow', coalesce(NEW.created_at, now()));
    RETURN NEW;
  END IF;

  INSERT INTO public.creator_follow_events (creator_id, follower_id, event_type, occurred_at)
  VALUES (OLD.following_id, OLD.follower_id, 'unfollow', now());
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.capture_creator_follow_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS creator_follow_events_after_insert ON public.follows;
CREATE TRIGGER creator_follow_events_after_insert
AFTER INSERT ON public.follows
FOR EACH ROW EXECUTE FUNCTION public.capture_creator_follow_event();

DROP TRIGGER IF EXISTS creator_follow_events_after_delete ON public.follows;
CREATE TRIGGER creator_follow_events_after_delete
AFTER DELETE ON public.follows
FOR EACH ROW EXECUTE FUNCTION public.capture_creator_follow_event();

CREATE TABLE IF NOT EXISTS public.creator_content_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key uuid NOT NULL UNIQUE,
  post_id uuid NOT NULL REFERENCES public.user_media_posts(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('impression', 'view')),
  source text NOT NULL CHECK (source IN ('home_feed', 'reels', 'explore', 'search', 'profile', 'external', 'videos', 'unknown')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_content_events_creator_time_idx
  ON public.creator_content_events (creator_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS creator_content_events_post_time_idx
  ON public.creator_content_events (post_id, occurred_at DESC);
ALTER TABLE public.creator_content_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_content_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_creator_content_event(
  p_post_id uuid,
  p_event_type text,
  p_source text,
  p_event_key uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_viewer uuid := auth.uid();
  v_creator uuid;
  v_audience text;
  v_private boolean;
BEGIN
  IF v_viewer IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF public.is_my_account_suspended() THEN RAISE EXCEPTION 'Account suspended'; END IF;
  IF p_event_type NOT IN ('impression', 'view') THEN RAISE EXCEPTION 'Invalid content event type'; END IF;
  IF p_source NOT IN ('home_feed', 'reels', 'explore', 'search', 'profile', 'external', 'videos', 'unknown') THEN
    RAISE EXCEPTION 'Invalid content source';
  END IF;
  IF p_event_key IS NULL THEN RAISE EXCEPTION 'Event key is required'; END IF;

  SELECT p.user_id, p.audience, coalesce(pr.private_profile, false)
    INTO v_creator, v_audience, v_private
  FROM public.user_media_posts p
  LEFT JOIN public.profiles pr ON pr.id = p.user_id
  WHERE p.id = p_post_id;

  IF v_creator IS NULL THEN RAISE EXCEPTION 'Post not found'; END IF;
  IF v_creator = v_viewer THEN RETURN false; END IF;
  IF v_audience = 'private'
     OR (v_audience = 'subscribers' AND NOT public.is_active_creator_subscriber(v_creator))
     OR (v_private AND NOT EXISTS (
       SELECT 1 FROM public.follows f
       WHERE f.follower_id = v_viewer AND f.following_id = v_creator
     )) THEN
    RAISE EXCEPTION 'Not authorized to record analytics for this content';
  END IF;

  INSERT INTO public.creator_content_events (event_key, post_id, creator_id, viewer_id, event_type, source)
  VALUES (p_event_key, p_post_id, v_creator, v_viewer, p_event_type, p_source)
  ON CONFLICT (event_key) DO NOTHING;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.record_creator_content_event(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_creator_content_event(uuid, text, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_creator_analytics_attribution(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_creator uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_creator IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date OR p_end_date - p_start_date > 365 THEN
    RAISE EXCEPTION 'Invalid analytics date range';
  END IF;

  WITH owned AS (
    SELECT id FROM public.user_media_posts WHERE user_id = v_creator
  ),
  follow_totals AS (
    SELECT count(*) FILTER (WHERE event_type = 'follow')::int AS follows,
           count(*) FILTER (WHERE event_type = 'unfollow')::int AS unfollows
    FROM public.creator_follow_events
    WHERE creator_id = v_creator
      AND occurred_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND occurred_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
  ),
  daily_follow AS (
    SELECT (occurred_at AT TIME ZONE 'Africa/Nairobi')::date AS day,
           count(*) FILTER (WHERE event_type = 'follow')::int AS follows,
           count(*) FILTER (WHERE event_type = 'unfollow')::int AS unfollows
    FROM public.creator_follow_events
    WHERE creator_id = v_creator
      AND occurred_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND occurred_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    GROUP BY 1
  ),
  content_events AS (
    SELECT e.* FROM public.creator_content_events e
    JOIN owned o ON o.id = e.post_id
    WHERE e.creator_id = v_creator
      AND e.occurred_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND e.occurred_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
  ),
  source_totals AS (
    SELECT source, count(*)::int AS views
    FROM content_events
    WHERE event_type = 'view'
    GROUP BY source
  ),
  watch_totals AS (
    SELECT coalesce(sum(w.watch_seconds), 0)::bigint AS watch_seconds,
           count(*)::int AS viewer_days,
           count(*) FILTER (WHERE w.completion_count > 0)::int AS completed_viewer_days,
           count(*) FILTER (WHERE w.replay_count > 0)::int AS replay_viewer_days,
           coalesce(sum(w.completion_count), 0)::bigint AS completions,
           coalesce(sum(w.replay_count), 0)::bigint AS replays
    FROM public.user_media_post_watch_signals w
    JOIN owned o ON o.id = w.post_id
    WHERE w.updated_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND w.updated_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
  ),
  content_rollup AS (
    SELECT o.id AS post_id,
           count(*) FILTER (WHERE e.event_type = 'impression')::int AS impressions,
           count(DISTINCT e.viewer_id) FILTER (WHERE e.event_type = 'view')::int AS unique_reach,
           count(*) FILTER (WHERE e.event_type = 'view')::int AS attributed_views
    FROM owned o
    LEFT JOIN content_events e ON e.post_id = o.id
    GROUP BY o.id
  ),
  content_watch AS (
    SELECT w.post_id,
           coalesce(sum(w.watch_seconds), 0)::bigint AS watch_seconds,
           count(*)::int AS viewer_days,
           count(*) FILTER (WHERE w.completion_count > 0)::int AS completed_viewer_days,
           count(*) FILTER (WHERE w.replay_count > 0)::int AS replay_viewer_days
    FROM public.user_media_post_watch_signals w
    JOIN owned o ON o.id = w.post_id
    WHERE w.updated_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
      AND w.updated_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    GROUP BY w.post_id
  )
  SELECT jsonb_build_object(
    'new_follows', (SELECT follows FROM follow_totals),
    'unfollows', (SELECT unfollows FROM follow_totals),
    'net_followers', (SELECT follows - unfollows FROM follow_totals),
    'daily_followers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('date', day, 'follows', follows, 'unfollows', unfollows, 'net', follows - unfollows) ORDER BY day)
      FROM daily_follow
    ), '[]'::jsonb),
    'impressions', (SELECT count(*)::int FROM content_events WHERE event_type = 'impression'),
    'unique_reach', (SELECT count(DISTINCT viewer_id)::int FROM content_events WHERE event_type = 'view'),
    'traffic_sources', coalesce((
      SELECT jsonb_agg(jsonb_build_object('source', source, 'views', views) ORDER BY views DESC, source)
      FROM source_totals
    ), '[]'::jsonb),
    'watch_seconds', (SELECT watch_seconds FROM watch_totals),
    'watch_viewer_days', (SELECT viewer_days FROM watch_totals),
    'average_watch_seconds', CASE WHEN (SELECT viewer_days FROM watch_totals) > 0
      THEN round((SELECT watch_seconds::numeric FROM watch_totals) / (SELECT viewer_days FROM watch_totals), 1) ELSE 0 END,
    'completed_viewer_days', (SELECT completed_viewer_days FROM watch_totals),
    'replay_viewer_days', (SELECT replay_viewer_days FROM watch_totals),
    'completion_rate', CASE WHEN (SELECT viewer_days FROM watch_totals) > 0
      THEN round(100.0 * (SELECT completed_viewer_days FROM watch_totals) / (SELECT viewer_days FROM watch_totals), 1) ELSE 0 END,
    'replay_rate', CASE WHEN (SELECT viewer_days FROM watch_totals) > 0
      THEN round(100.0 * (SELECT replay_viewer_days FROM watch_totals) / (SELECT viewer_days FROM watch_totals), 1) ELSE 0 END,
    'watch_completions', (SELECT completions FROM watch_totals),
    'watch_replays', (SELECT replays FROM watch_totals),
    'content', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'post_id', c.post_id,
        'impressions', c.impressions,
        'unique_reach', c.unique_reach,
        'attributed_views', c.attributed_views,
        'average_watch_seconds', CASE WHEN coalesce(w.viewer_days, 0) > 0 THEN round(w.watch_seconds::numeric / w.viewer_days, 1) ELSE 0 END,
        'completion_rate', CASE WHEN coalesce(w.viewer_days, 0) > 0 THEN round(100.0 * w.completed_viewer_days / w.viewer_days, 1) ELSE 0 END,
        'replay_rate', CASE WHEN coalesce(w.viewer_days, 0) > 0 THEN round(100.0 * w.replay_viewer_days / w.viewer_days, 1) ELSE 0 END,
        'traffic_sources', coalesce((
          SELECT jsonb_agg(jsonb_build_object('source', src.source, 'views', src.views) ORDER BY src.views DESC, src.source)
          FROM (
            SELECT e.source, count(*)::int AS views
            FROM content_events e
            WHERE e.post_id = c.post_id AND e.event_type = 'view'
            GROUP BY e.source
          ) src
        ), '[]'::jsonb)
      ) ORDER BY c.impressions DESC, c.unique_reach DESC)
      FROM content_rollup c LEFT JOIN content_watch w ON w.post_id = c.post_id
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_creator_analytics_attribution(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_analytics_attribution(date, date) TO authenticated;
