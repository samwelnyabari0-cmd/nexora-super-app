-- Privacy-safe creator audience activity and posting-time aggregates.
-- Only the signed-in creator can query their own aggregates; no viewer identities
-- or location/demographic attributes are returned.
CREATE OR REPLACE FUNCTION public.get_creator_audience_insights(
  p_start_date date DEFAULT (timezone('Africa/Nairobi', now())::date - 29),
  p_end_date date DEFAULT timezone('Africa/Nairobi', now())::date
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
  IF v_creator IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL
     OR p_start_date > p_end_date
     OR p_end_date - p_start_date > 365 THEN
    RAISE EXCEPTION 'Invalid analytics date range';
  END IF;

  WITH owned AS (
    SELECT id FROM public.user_media_posts WHERE user_id = v_creator
  ),
  events AS (
    SELECT f.created_at AS event_at, f.follower_id AS actor_id, 'follow'::text AS kind
      FROM public.follows f
     WHERE f.following_id = v_creator
       AND f.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND f.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    UNION ALL
    SELECT v.created_at, v.viewer_id, 'view'\n      FROM public.user_media_post_views v JOIN owned o ON o.id = v.post_id\n     WHERE v.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')\n       AND v.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')\n    UNION ALL\n    SELECT l.created_at, l.user_id, 'like'
      FROM public.user_media_post_likes l JOIN owned o ON o.id = l.post_id
     WHERE l.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND l.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    UNION ALL
    SELECT c.created_at, c.user_id, 'comment'
      FROM public.user_media_post_comments c JOIN owned o ON o.id = c.post_id
     WHERE c.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND c.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    UNION ALL
    SELECT r.created_at, r.user_id, 'share'
      FROM public.user_media_post_reposts r JOIN owned o ON o.id = r.post_id
     WHERE r.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND r.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    UNION ALL
    SELECT s.created_at, s.user_id, 'save'
      FROM public.user_media_post_saves s JOIN owned o ON o.id = s.post_id
     WHERE s.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND s.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
    UNION ALL
    SELECT b.created_at, b.user_id, 'bookmark'
      FROM public.user_media_post_bookmarks b JOIN owned o ON o.id = b.post_id
     WHERE b.created_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND b.created_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
  ),
  daily AS (
    SELECT (event_at AT TIME ZONE 'Africa/Nairobi')::date AS day, count(*)::int AS total
      FROM events GROUP BY 1
  ),
  hourly AS (
    SELECT extract(hour FROM event_at AT TIME ZONE 'Africa/Nairobi')::int AS hour, count(*)::int AS total
      FROM events GROUP BY 1
  ),
  watch AS (
    SELECT coalesce(sum(w.watch_seconds), 0)::bigint AS watch_seconds,
           coalesce(sum(w.completion_count), 0)::bigint AS completions,
           coalesce(sum(w.replay_count), 0)::bigint AS replays,
           count(DISTINCT (w.user_id, w.watched_on))::bigint AS viewer_days
      FROM public.user_media_post_watch_signals w
      JOIN owned o ON o.id = w.post_id
     WHERE w.updated_at >= (p_start_date::timestamp AT TIME ZONE 'Africa/Nairobi')
       AND w.updated_at < ((p_end_date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
  ),
  totals AS (
    SELECT count(*)::int AS event_count,
           count(DISTINCT (event_at AT TIME ZONE 'Africa/Nairobi')::date)::int AS active_days
      FROM events
  ),
  best AS (
    SELECT hour, total FROM hourly ORDER BY total DESC, hour LIMIT 1
  )
  SELECT jsonb_build_object(
    'daily_activity', coalesce((SELECT jsonb_agg(jsonb_build_object('date', day, 'count', total) ORDER BY day) FROM daily), '[]'::jsonb),
    'hourly_activity', coalesce((SELECT jsonb_agg(jsonb_build_object('hour', hour, 'count', total) ORDER BY hour) FROM hourly), '[]'::jsonb),
    'event_count', (SELECT event_count FROM totals),
    'active_days', (SELECT active_days FROM totals),
    'new_follows', (SELECT count(*)::int FROM events WHERE kind = 'follow'),
    'likes', (SELECT count(*)::int FROM events WHERE kind = 'like'),
    'comments', (SELECT count(*)::int FROM events WHERE kind = 'comment'),
    'shares', (SELECT count(*)::int FROM events WHERE kind = 'share'),
    'saves', (SELECT count(*)::int FROM events WHERE kind IN ('save', 'bookmark')),
    'watch_seconds', (SELECT watch_seconds FROM watch),
    'watch_completions', (SELECT completions FROM watch),
    'watch_replays', (SELECT replays FROM watch),
    'watch_viewer_days', (SELECT viewer_days FROM watch),
    'best_hour_eat', CASE WHEN (SELECT event_count FROM totals) >= 20 AND (SELECT active_days FROM totals) >= 5
      THEN (SELECT hour FROM best) ELSE NULL END,
    'best_hour_sample_size', coalesce((SELECT total FROM best), 0),
    'best_hour_ready', ((SELECT event_count FROM totals) >= 20 AND (SELECT active_days FROM totals) >= 5)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_creator_audience_insights(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_audience_insights(date, date) TO authenticated;
