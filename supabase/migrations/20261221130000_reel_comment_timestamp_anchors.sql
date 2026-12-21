ALTER TABLE public.user_media_post_comments
  ADD COLUMN IF NOT EXISTS timestamp_seconds integer;

ALTER TABLE public.user_media_post_comments
  DROP CONSTRAINT IF EXISTS user_media_post_comments_timestamp_seconds_check;

ALTER TABLE public.user_media_post_comments
  ADD CONSTRAINT user_media_post_comments_timestamp_seconds_check
  CHECK (timestamp_seconds IS NULL OR timestamp_seconds BETWEEN 0 AND 86400);

CREATE OR REPLACE FUNCTION public.add_user_media_post_comment_with_timestamp(
  target_post_id uuid,
  comment_text text,
  comment_timestamp_seconds integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  current_user_id uuid := auth.uid();
  new_comment_id uuid;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF comment_text IS NULL OR char_length(btrim(comment_text)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Comment must contain between 1 and 2000 characters';
  END IF;
  IF comment_timestamp_seconds IS NOT NULL
     AND comment_timestamp_seconds NOT BETWEEN 0 AND 86400 THEN
    RAISE EXCEPTION 'Comment timestamp is outside the supported range';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_media_posts p
    WHERE p.id = target_post_id
      AND (
        p.user_id = current_user_id
        OR (
          p.audience = 'public'
          AND (
            NOT COALESCE((SELECT pr.private_profile FROM public.profiles pr WHERE pr.id = p.user_id), false)
            OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = current_user_id AND f.following_id = p.user_id)
          )
        )
        OR (
          p.audience = 'subscribers'
          AND public.is_active_creator_subscriber(p.user_id)
          AND (
            NOT COALESCE((SELECT pr.private_profile FROM public.profiles pr WHERE pr.id = p.user_id), false)
            OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = current_user_id AND f.following_id = p.user_id)
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'Post not found or not available';
  END IF;
  INSERT INTO public.user_media_post_comments(post_id, user_id, text, timestamp_seconds)
  VALUES (target_post_id, current_user_id, btrim(comment_text), comment_timestamp_seconds)
  RETURNING id INTO new_comment_id;
  UPDATE public.user_media_posts
  SET comment_count = COALESCE(comment_count, 0) + 1
  WHERE id = target_post_id;
  RETURN new_comment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_user_media_post_comment_with_timestamp(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_user_media_post_comment_with_timestamp(uuid, text, integer) TO authenticated;