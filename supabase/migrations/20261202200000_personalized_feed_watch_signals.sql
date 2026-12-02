-- Capture meaningful per-viewer watch signals and use them in the existing
-- balanced feed ranker. Raw view counts are deliberately not ranking inputs.

CREATE TABLE IF NOT EXISTS public.user_media_post_watch_signals (
  post_id uuid NOT NULL REFERENCES public.user_media_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  watched_on date NOT NULL DEFAULT (timezone('utc', now())::date),
  watch_seconds integer NOT NULL DEFAULT 0 CHECK (watch_seconds BETWEEN 0 AND 3600),
  replay_count integer NOT NULL DEFAULT 0 CHECK (replay_count BETWEEN 0 AND 20),
  completion_count integer NOT NULL DEFAULT 0 CHECK (completion_count BETWEEN 0 AND 10),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id, watched_on)
);

CREATE INDEX IF NOT EXISTS user_media_post_watch_user_date_idx
  ON public.user_media_post_watch_signals (user_id, watched_on DESC, post_id);

ALTER TABLE public.user_media_post_watch_signals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read their own watch signals" ON public.user_media_post_watch_signals;
CREATE POLICY "Users can read their own watch signals"
  ON public.user_media_post_watch_signals FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.user_media_post_watch_signals FROM anon, authenticated;
GRANT SELECT ON public.user_media_post_watch_signals TO authenticated;
GRANT ALL ON public.user_media_post_watch_signals TO service_role;

CREATE OR REPLACE FUNCTION public.record_nexora_post_watch(
  p_post_id uuid,
  p_watch_seconds integer DEFAULT 0,
  p_replay_count integer DEFAULT 0,
  p_completed boolean DEFAULT false
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_owner_id uuid;
  v_audience text;
  v_private boolean;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_watch_seconds IS NULL OR p_watch_seconds < 0 OR p_watch_seconds > 15
    OR p_replay_count IS NULL OR p_replay_count NOT IN (0, 1) THEN
    RAISE EXCEPTION 'Invalid watch signal';
  END IF;

  SELECT p.user_id, p.audience, coalesce(pr.private_profile, false)
    INTO v_owner_id, v_audience, v_private
  FROM public.user_media_posts p
  LEFT JOIN public.profiles pr ON pr.id = p.user_id
  WHERE p.id = p_post_id;

  IF v_owner_id IS NULL THEN RETURN false; END IF;
  IF v_owner_id <> v_user_id AND (
    v_audience <> 'public'
    OR (v_private AND NOT EXISTS (
      SELECT 1 FROM public.user_follows f
      WHERE f.follower_id = v_user_id AND f.following_id = v_owner_id
    ))
  ) THEN
    RETURN false;
  END IF;

  INSERT INTO public.user_media_post_watch_signals
    (post_id, user_id, watched_on, watch_seconds, replay_count, completion_count, updated_at)
  VALUES
    (p_post_id, v_user_id, timezone('utc', now())::date,
      p_watch_seconds, p_replay_count, CASE WHEN p_completed THEN 1 ELSE 0 END, now())
  ON CONFLICT (post_id, user_id, watched_on) DO UPDATE
  SET watch_seconds = least(3600,
        public.user_media_post_watch_signals.watch_seconds
        + CASE WHEN excluded.watch_seconds > 0
          AND now() - public.user_media_post_watch_signals.updated_at >= interval '8 seconds'
          THEN excluded.watch_seconds ELSE 0 END),
      replay_count = least(20,
        public.user_media_post_watch_signals.replay_count
        + CASE WHEN excluded.replay_count > 0
          AND now() - public.user_media_post_watch_signals.updated_at >= interval '2 seconds'
          THEN excluded.replay_count ELSE 0 END),
      completion_count = least(10,
        public.user_media_post_watch_signals.completion_count
        + CASE WHEN excluded.completion_count > 0
          AND now() - public.user_media_post_watch_signals.updated_at >= interval '30 seconds'
          THEN excluded.completion_count ELSE 0 END),
      updated_at = now();

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.record_nexora_post_watch(uuid, integer, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_nexora_post_watch(uuid, integer, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_balanced_nexora_feed(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE (
  id uuid, user_id uuid, caption text, media_url text, media_type varchar, audience text, tags text[],
  content_type text, aspect_ratio text, framing_aspect_ratio text, focal_x double precision, focal_y double precision,
  zoom double precision, dominant_color text, duration_seconds integer, thumbnail_url text,
  media_storage_provider text, media_storage_key text, thumbnail_storage_provider text, thumbnail_storage_key text,
  created_at timestamptz, like_count integer, share_count integer, repost_count integer, comment_count integer,
  view_count integer, pillar public.content_pillar, feed_score numeric
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
WITH user_weights AS (
  SELECT pillar, weight FROM public.user_pillar_affinity WHERE user_id = auth.uid()
),
pillar_quotas AS (
  SELECT v.pillar, v.base_order,
    least(15, greatest(1, round(v.base_quota * 5 * coalesce(uw.weight, 1.0))::integer)) AS quota
  FROM (VALUES
    ('comedy'::public.content_pillar, 1, 2),
    ('football'::public.content_pillar, 2, 1),
    ('education'::public.content_pillar, 3, 1),
    ('gaming'::public.content_pillar, 4, 1),
    ('hustle'::public.content_pillar, 5, 1)
  ) AS v(pillar, base_order, base_quota)
  LEFT JOIN user_weights uw ON uw.pillar = v.pillar
),
schedule AS (
  SELECT pq.pillar, gs.slot_index,
    row_number() OVER (
      ORDER BY (gs.slot_index::numeric - 0.5) / pq.quota, pq.base_order, gs.slot_index
    )::integer AS schedule_position,
    sum(pq.quota) OVER ()::integer AS cycle_length
  FROM pillar_quotas pq
  CROSS JOIN LATERAL generate_series(1, pq.quota) AS gs(slot_index)
),
watch_signals AS (
  SELECT w.post_id,
    least(3600, sum(w.watch_seconds))::numeric AS watch_seconds,
    least(20, sum(w.replay_count))::numeric AS replay_count,
    least(10, sum(w.completion_count))::numeric AS viewer_completions
  FROM public.user_media_post_watch_signals w
  WHERE w.user_id = auth.uid()
    AND w.watched_on >= timezone('utc', now())::date - 30
  GROUP BY w.post_id
),
post_signals AS (
  SELECT p.*,
    coalesce(s.saves_count, 0)::numeric AS saves_count,
    coalesce(ws.watch_seconds, 0)::numeric AS viewer_watch_seconds,
    coalesce(ws.replay_count, 0)::numeric AS viewer_replay_count,
    coalesce(ws.viewer_completions, 0)::numeric AS viewer_completions,
    EXISTS (
      SELECT 1 FROM public.follows f
      WHERE f.follower_id = auth.uid() AND f.following_id = p.user_id
    ) AS creator_is_followed
  FROM public.user_media_posts p
  LEFT JOIN LATERAL (
    SELECT count(*) AS saves_count
    FROM public.user_media_post_bookmarks b
    WHERE b.post_id = p.id
  ) s ON true
  LEFT JOIN watch_signals ws ON ws.post_id = p.id
  WHERE p.created_at > now() - interval '14 days'
    AND (p.audience = 'public' OR p.user_id = auth.uid())
    AND NOT EXISTS (
      SELECT 1 FROM public.user_media_post_not_interested ni
      WHERE ni.post_id = p.id AND ni.user_id = auth.uid()
    )
),
scored_posts AS (
  SELECT p.*,
    ((
      CASE p.pillar
        WHEN 'education' THEN p.like_count * 1.0 + p.saves_count * 4.0
          + p.completion_count * 3.0 + p.share_count * 2.5
        WHEN 'football' THEN p.like_count * 1.5 + p.comment_count * 3.0
          + p.share_count * 2.5 + p.saves_count * 2.0
        ELSE p.like_count * 1.0 + p.comment_count * 2.0
          + p.completion_count * 1.5 + p.share_count * 2.5 + p.saves_count * 2.0
      END
      + least(p.viewer_watch_seconds, 300) * 0.04
      + least(p.viewer_replay_count, 10) * 1.5
      + least(p.viewer_completions, 5) * 2.0
      + p.repost_count * 1.0
      + CASE WHEN p.creator_is_followed THEN 8.0 ELSE 0.0 END
      + 10.0
    ) * coalesce(uw.weight, 1.0))
    / power(extract(epoch FROM (now() - p.created_at)) / 3600.0 + 2.0,
      CASE WHEN p.pillar = 'football' THEN 1.6 ELSE 1.2 END) AS feed_score
  FROM post_signals p
  LEFT JOIN user_weights uw ON uw.pillar = p.pillar
),
ranked AS (
  SELECT s.*,
    row_number() OVER (PARTITION BY s.pillar ORDER BY s.feed_score DESC, s.created_at DESC, s.id) AS pillar_rank
  FROM scored_posts s
),
scheduled_posts AS (
  SELECT r.*, s.schedule_position, s.cycle_length,
    ((r.pillar_rank - 1) / pq.quota)::integer AS cycle_index
  FROM ranked r
  JOIN pillar_quotas pq ON pq.pillar = r.pillar
  JOIN schedule s
    ON s.pillar = r.pillar
   AND s.slot_index = ((r.pillar_rank - 1) % pq.quota) + 1
)
SELECT s.id, s.user_id, s.caption, s.media_url, s.media_type, s.audience, s.tags,
  s.content_type, s.aspect_ratio, s.framing_aspect_ratio, s.focal_x, s.focal_y, s.zoom, s.dominant_color,
  s.duration_seconds, s.thumbnail_url, s.media_storage_provider, s.media_storage_key,
  s.thumbnail_storage_provider, s.thumbnail_storage_key, s.created_at, s.like_count, s.share_count,
  s.repost_count, s.comment_count, s.view_count, s.pillar, round(s.feed_score::numeric, 4)
FROM scheduled_posts s
ORDER BY (s.cycle_index * s.cycle_length + s.schedule_position), s.feed_score DESC
LIMIT greatest(1, least(coalesce(p_limit, 20), 500)) OFFSET greatest(0, coalesce(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.get_balanced_nexora_feed(integer, integer) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_balanced_nexora_feed(integer, integer) TO authenticated;
