CREATE TABLE IF NOT EXISTS public.reel_retention_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.user_media_posts(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  bucket_second integer NOT NULL CHECK (bucket_second BETWEEN 0 AND 86400 AND bucket_second % 5 = 0),
  sampled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, session_id, bucket_second)
);
CREATE INDEX IF NOT EXISTS reel_retention_samples_creator_post_time_idx
  ON public.reel_retention_samples (creator_id, post_id, sampled_at DESC);
ALTER TABLE public.reel_retention_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reel_retention_samples FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_reel_retention_sample(
  p_post_id uuid,
  p_session_id uuid,
  p_bucket_second integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_viewer uuid := auth.uid();
  v_creator uuid;
  v_audience text;
  v_private boolean;
BEGIN
  IF v_viewer IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF public.is_my_account_suspended() THEN RAISE EXCEPTION 'Account suspended'; END IF;
  IF p_session_id IS NULL OR p_bucket_second IS NULL
     OR p_bucket_second NOT BETWEEN 0 AND 86400 OR p_bucket_second % 5 <> 0 THEN
    RAISE EXCEPTION 'Invalid retention sample';
  END IF;

  SELECT p.user_id, p.audience, COALESCE(pr.private_profile, false)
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
    RAISE EXCEPTION 'Not authorized to record retention for this content';
  END IF;

  INSERT INTO public.reel_retention_samples(post_id, creator_id, viewer_id, session_id, bucket_second)
  VALUES (p_post_id, v_creator, v_viewer, p_session_id, p_bucket_second)
  ON CONFLICT (post_id, session_id, bucket_second) DO NOTHING;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_reel_retention_sample(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_reel_retention_sample(uuid, uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_reel_retention_curve(
  p_post_id uuid,
  p_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_creator uuid := auth.uid();
  v_started bigint;
  v_curve jsonb;
BEGIN
  IF v_creator IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'Invalid retention range'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_media_posts p
    WHERE p.id = p_post_id AND p.user_id = v_creator AND p.content_type = 'reel'
  ) THEN RAISE EXCEPTION 'Reel not found or not owned by current user'; END IF;

  SELECT count(DISTINCT session_id) INTO v_started
  FROM public.reel_retention_samples
  WHERE post_id = p_post_id
    AND creator_id = v_creator
    AND bucket_second = 0
    AND sampled_at >= now() - make_interval(days => p_days);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'second', bucket_second,
    'viewers', viewers,
    'retention_percent', CASE WHEN v_started > 0 THEN round(100.0 * viewers / v_started, 1) ELSE 0 END
  ) ORDER BY bucket_second), '[]'::jsonb)
  INTO v_curve
  FROM (
    SELECT bucket_second, count(DISTINCT session_id)::bigint AS viewers
    FROM public.reel_retention_samples
    WHERE post_id = p_post_id
      AND creator_id = v_creator
      AND sampled_at >= now() - make_interval(days => p_days)
    GROUP BY bucket_second
  ) buckets;

  RETURN jsonb_build_object('started_sessions', v_started, 'buckets', v_curve);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_reel_retention_curve(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reel_retention_curve(uuid, integer) TO authenticated;