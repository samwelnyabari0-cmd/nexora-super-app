-- Keep video cover uploads subject to account storage reservations while excluding
-- generated poster files from the daily media-upload allowance.
drop policy if exists post_media_insert on storage.objects;

create policy post_media_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'post-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and private.has_active_account_storage_reservation((select auth.uid()), bucket_id, name)
  and (
    name like '%-poster.jpg'
    or name like '%-poster.webp'
    or private.has_active_daily_media_upload((select auth.uid()), 'supabase', name)
  )
);
