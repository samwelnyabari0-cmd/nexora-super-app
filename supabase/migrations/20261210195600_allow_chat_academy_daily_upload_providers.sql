alter table private.daily_media_uploads drop constraint if exists daily_media_uploads_provider_check;
alter table private.daily_media_uploads add constraint daily_media_uploads_provider_check
check (provider = any (array['r2','supabase','chat-media','academy-videos','academy-resources']::text[]));