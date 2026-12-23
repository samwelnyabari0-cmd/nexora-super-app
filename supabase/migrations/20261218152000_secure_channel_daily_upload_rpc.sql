-- Restrict the provider-aware channel upload reservation overload to signed-in users.
REVOKE ALL ON FUNCTION public.reserve_daily_media_upload(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_daily_media_upload(text, text) TO authenticated;
