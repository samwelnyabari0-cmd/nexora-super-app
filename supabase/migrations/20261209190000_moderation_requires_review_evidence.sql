-- Require an explicit human review and documented evidence before removing reported content.
CREATE OR REPLACE FUNCTION public.admin_remove_reported_content(
  p_report_id uuid,
  p_moderator_id uuid,
  p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_report public.reports%rowtype;
  v_media_url text;
  v_thumbnail_url text;
  v_deleted boolean := false;
  v_note text;
BEGIN
  v_note := nullif(btrim(coalesce(p_note, '')), '');

  IF p_moderator_id IS NULL THEN
    RAISE EXCEPTION 'Moderator identity is required';
  END IF;

  IF v_note IS NULL OR char_length(v_note) < 10 THEN
    RAISE EXCEPTION 'A documented policy violation and evidence note of at least 10 characters is required';
  END IF;

  SELECT * INTO v_report
  FROM public.reports
  WHERE id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  IF v_report.status <> 'reviewing' THEN
    RAISE EXCEPTION 'Report must be under review before content removal';
  END IF;

  IF v_report.target_type = 'post' THEN
    SELECT media_url, thumbnail_url INTO v_media_url, v_thumbnail_url
    FROM public.user_media_posts WHERE id::text = v_report.target_id;

    IF FOUND THEN
      DELETE FROM public.user_media_post_comments WHERE post_id = v_report.target_id::uuid;
      DELETE FROM public.user_media_post_likes WHERE post_id = v_report.target_id::uuid;
      DELETE FROM public.user_media_post_bookmarks WHERE post_id = v_report.target_id::uuid;
      DELETE FROM public.user_media_post_reposts WHERE post_id = v_report.target_id::uuid;
      DELETE FROM public.user_saved_items WHERE post_id = v_report.target_id::uuid;
      DELETE FROM public.user_media_posts WHERE id = v_report.target_id::uuid;
      v_deleted := true;
    ELSE
      DELETE FROM public.posts WHERE id::text = v_report.target_id
      RETURNING media_url INTO v_media_url;
      v_deleted := FOUND;
    END IF;
  ELSIF v_report.target_type = 'comment' THEN
    DELETE FROM public.user_media_post_comments WHERE id::text = v_report.target_id;
    v_deleted := FOUND;
    IF NOT v_deleted THEN
      DELETE FROM public.post_comments WHERE id::text = v_report.target_id;
      v_deleted := FOUND;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported report target type';
  END IF;

  IF NOT v_deleted THEN
    RAISE EXCEPTION 'Reported content no longer exists';
  END IF;

  UPDATE public.reports
  SET status = 'resolved',
      reviewed_by = p_moderator_id,
      reviewed_at = now(),
      moderator_note = left(v_note, 2000)
  WHERE id = p_report_id;

  INSERT INTO public.moderation_audit_logs
    (report_id, moderator_id, target_type, target_id, action, note)
  VALUES
    (p_report_id, p_moderator_id, v_report.target_type, v_report.target_id,
     'remove_content', left(v_note, 2000));

  RETURN jsonb_build_object(
    'success', true,
    'media_url', v_media_url,
    'thumbnail_url', v_thumbnail_url
  );
END;
$function$;

-- Keep execution restricted to the trusted server-side admin API.
REVOKE ALL ON FUNCTION public.admin_remove_reported_content(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_reported_content(uuid, uuid, text) TO service_role;
