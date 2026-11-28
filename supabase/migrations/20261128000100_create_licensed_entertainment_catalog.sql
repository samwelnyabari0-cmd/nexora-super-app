-- Commercially usable films and episodes only.
-- Catalog writes are intentionally reserved for trusted database operators;
-- never grant public/authenticated INSERT or UPDATE on this table.
create table if not exists public.licensed_entertainment (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  synopsis text,
  content_type text not null check (content_type in ('movie', 'episode')),
  series_title text,
  season_number integer check (season_number is null or season_number > 0),
  episode_number integer check (episode_number is null or episode_number > 0),
  release_year integer check (release_year is null or release_year between 1888 and 2200),
  genres text[] not null default '{}',
  poster_url text,
  playback_url text not null check (playback_url ~ '^https://'),
  playback_type text not null check (playback_type in ('video', 'embed')),
  provider_name text not null,
  provider_url text not null check (provider_url ~ '^https://'),
  subtitle_url text check (subtitle_url is null or subtitle_url ~ '^https://'),
  subtitle_language text,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  license_name text not null,
  license_url text not null check (license_url ~ '^https://'),
  rights_evidence_url text not null check (rights_evidence_url ~ '^https://'),
  commercial_use_allowed boolean not null default false,
  rights_verified_at timestamptz,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint licensed_entertainment_episode_series_required
    check (content_type <> 'episode' or nullif(trim(series_title), '') is not null)
);

create index if not exists licensed_entertainment_published_catalog_idx
  on public.licensed_entertainment (content_type, release_year desc, created_at desc)
  where is_published = true
    and commercial_use_allowed = true
    and rights_verified_at is not null;

create index if not exists licensed_entertainment_series_episode_idx
  on public.licensed_entertainment (series_title, season_number, episode_number)
  where content_type = 'episode' and is_published = true;

alter table public.licensed_entertainment enable row level security;

drop policy if exists "Anyone can view commercially cleared entertainment" on public.licensed_entertainment;
create policy "Anyone can view commercially cleared entertainment"
  on public.licensed_entertainment
  for select
  to anon, authenticated
  using (
    is_published = true
    and commercial_use_allowed = true
    and rights_verified_at is not null
  );

grant select on public.licensed_entertainment to anon, authenticated;
revoke insert, update, delete on public.licensed_entertainment from anon, authenticated;

create table if not exists public.entertainment_watch_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id uuid not null references public.licensed_entertainment(id) on delete cascade,
  position_seconds numeric(12, 2) not null default 0 check (position_seconds >= 0),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, title_id)
);

create index if not exists entertainment_watch_progress_user_updated_idx
  on public.entertainment_watch_progress (user_id, updated_at desc);

alter table public.entertainment_watch_progress enable row level security;

drop policy if exists "Users read their entertainment progress" on public.entertainment_watch_progress;
create policy "Users read their entertainment progress"
  on public.entertainment_watch_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create their entertainment progress" on public.entertainment_watch_progress;
create policy "Users create their entertainment progress"
  on public.entertainment_watch_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update their entertainment progress" on public.entertainment_watch_progress;
create policy "Users update their entertainment progress"
  on public.entertainment_watch_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete their entertainment progress" on public.entertainment_watch_progress;
create policy "Users delete their entertainment progress"
  on public.entertainment_watch_progress
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.entertainment_watch_progress to authenticated;
