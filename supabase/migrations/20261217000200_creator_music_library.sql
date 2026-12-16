-- Creator-owned music library. Public tracks become discoverable immediately after a successful,
-- rights-confirmed upload and metadata insert; the bucket itself remains private.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'creator-music',
  'creator-music',
  false,
  31457280,
  array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/ogg','audio/webm','audio/flac']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.creator_music_tracks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  artist_name text not null default '' check (char_length(artist_name) <= 120),
  storage_key text not null unique,
  mime_type text not null check (mime_type in ('audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/ogg','audio/webm','audio/flac')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 31457280),
  duration_ms integer check (duration_ms is null or duration_ms between 1000 and 300000),
  visibility text not null default 'private' check (visibility in ('private','public')),
  rights_confirmed boolean not null default false,
  status text not null default 'active' check (status in ('active','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_music_storage_owner_path check (split_part(storage_key, '/', 1) = owner_id::text),
  constraint creator_music_public_requires_rights check (visibility <> 'public' or rights_confirmed = true)
);
create index if not exists creator_music_public_discovery_idx
  on public.creator_music_tracks(created_at desc)
  where visibility = 'public' and status = 'active';
create index if not exists creator_music_owner_library_idx
  on public.creator_music_tracks(owner_id, created_at desc);

create table if not exists public.creator_music_reports (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.creator_music_tracks(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  status text not null default 'open' check (status in ('open','reviewed','removed')),
  created_at timestamptz not null default now(),
  unique (track_id, reporter_id)
);

alter table public.creator_music_tracks enable row level security;
alter table public.creator_music_reports enable row level security;
grant select, insert, update, delete on public.creator_music_tracks to authenticated;
grant select, insert on public.creator_music_reports to authenticated;

drop policy if exists creator_music_tracks_read_available on public.creator_music_tracks;
create policy creator_music_tracks_read_available on public.creator_music_tracks
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (visibility = 'public' and status = 'active')
    or exists (
      select 1 from public.stories s
      where s.editor_state -> 'music' ->> 'trackId' = creator_music_tracks.id::text
        and creator_music_tracks.status = 'active'
        and public.can_view_story(s.id, (select auth.uid()))
    )
  );

drop policy if exists creator_music_tracks_insert_own on public.creator_music_tracks;
create policy creator_music_tracks_insert_own on public.creator_music_tracks
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and rights_confirmed = true
    and split_part(storage_key, '/', 1) = (select auth.uid())::text
  );

drop policy if exists creator_music_tracks_update_own on public.creator_music_tracks;
create policy creator_music_tracks_update_own on public.creator_music_tracks
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and split_part(storage_key, '/', 1) = (select auth.uid())::text);

drop policy if exists creator_music_tracks_delete_own on public.creator_music_tracks;
create policy creator_music_tracks_delete_own on public.creator_music_tracks
  for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists creator_music_reports_insert_authenticated on public.creator_music_reports;
create policy creator_music_reports_insert_authenticated on public.creator_music_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and exists (
      select 1 from public.creator_music_tracks t
      where t.id = track_id and t.owner_id <> (select auth.uid())
        and t.visibility = 'public' and t.status = 'active'
    )
  );

drop policy if exists creator_music_reports_read_participants on public.creator_music_reports;
create policy creator_music_reports_read_participants on public.creator_music_reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or exists (
      select 1 from public.creator_music_tracks t
      where t.id = track_id and t.owner_id = (select auth.uid())
    )
  );

-- The storage object remains private; authenticated users can request signed playback URLs
-- only for their own tracks or tracks published in the public creator catalogue.
drop policy if exists creator_music_storage_read_authorized on storage.objects;
create policy creator_music_storage_read_authorized on storage.objects
  for select to authenticated
  using (
    bucket_id = 'creator-music'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.creator_music_tracks t
        where t.storage_key = name and (
          (t.visibility = 'public' and t.status = 'active')
          or exists (
            select 1 from public.stories s
            where s.editor_state -> 'music' ->> 'trackId' = t.id::text
              and t.status = 'active'
              and public.can_view_story(s.id, (select auth.uid()))
          )
        )
      )
    )
  );

drop policy if exists creator_music_storage_insert_own on storage.objects;
create policy creator_music_storage_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'creator-music'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists creator_music_storage_update_own on storage.objects;
create policy creator_music_storage_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'creator-music' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'creator-music' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists creator_music_storage_delete_own on storage.objects;
create policy creator_music_storage_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'creator-music' and (storage.foldername(name))[1] = (select auth.uid())::text);
