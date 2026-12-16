-- Private Story media bucket so audience rules protect the actual photo/video bytes,
-- not only the Story database row.
insert into storage.buckets (id, name, public, file_size_limit)
values ('story-media', 'story-media', false, 262144000)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

alter table public.stories
  add column if not exists media_storage_bucket text not null default 'post-media';

alter table public.stories
  drop constraint if exists stories_media_storage_bucket_check,
  add constraint stories_media_storage_bucket_check
    check (media_storage_bucket in ('post-media','story-media','r2'));

drop policy if exists story_media_read_authorized on storage.objects;
create policy story_media_read_authorized on storage.objects
  for select to authenticated
  using (
    bucket_id = 'story-media'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.stories s
        where s.media_storage_bucket = 'story-media'
          and s.media_storage_key = name
          and public.can_view_story(s.id, (select auth.uid()))
      )
    )
  );

drop policy if exists story_media_insert_own on storage.objects;
create policy story_media_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'story-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists story_media_update_own on storage.objects;
create policy story_media_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'story-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'story-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists story_media_delete_own on storage.objects;
create policy story_media_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'story-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
