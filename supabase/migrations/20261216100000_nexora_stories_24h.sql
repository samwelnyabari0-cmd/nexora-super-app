-- NEXORA Stories: 24-hour visibility, view tracking, replies and Highlight archive support.
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  media_url text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  duration_ms integer not null default 5000 check (duration_ms between 1000 and 60000),
  caption text,
  media_storage_provider text check (media_storage_provider in ('supabase', 'r2')),
  media_storage_key text,
  thumbnail_url text,
  thumbnail_storage_provider text check (thumbnail_storage_provider in ('supabase', 'r2')),
  thumbnail_storage_key text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint stories_expiration_after_creation check (expires_at > created_at)
);
create index if not exists idx_stories_active_by_creator on public.stories(user_id, expires_at desc, created_at asc);
create index if not exists idx_stories_expiry on public.stories(expires_at);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index if not exists idx_story_views_viewer on public.story_views(viewer_id, story_id);

create table if not exists public.story_replies (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists idx_story_replies_recipient on public.story_replies(recipient_id, created_at desc);

alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.story_replies enable row level security;

drop policy if exists "Read active stories or own archived stories" on public.stories;
drop policy if exists "Users create own stories" on public.stories;
drop policy if exists "Users delete own stories" on public.stories;
create policy "Read active stories or own archived stories" on public.stories for select using (
  user_id = auth.uid()
  or (
    expires_at > now()
    and exists (
      select 1 from public.profiles p
      where p.id = stories.user_id
        and (
          coalesce(p.private_profile, false) = false
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid() and f.following_id = stories.user_id
          )
        )
    )
  )
);
create policy "Users create own stories" on public.stories for insert with check (
  auth.uid() = user_id and expires_at > now() and expires_at <= now() + interval '24 hours 5 minutes'
);
create policy "Users delete own stories" on public.stories for delete using (auth.uid() = user_id);

drop policy if exists "Record own story view" on public.story_views;
drop policy if exists "Read own views or views on own stories" on public.story_views;
create policy "Record own story view" on public.story_views for insert with check (
  auth.uid() = viewer_id and exists (
    select 1 from public.stories s where s.id = story_id and s.user_id <> auth.uid() and s.expires_at > now()
  )
);
create policy "Read own views or views on own stories" on public.story_views for select using (
  viewer_id = auth.uid()
  or exists (select 1 from public.stories s where s.id = story_id and s.user_id = auth.uid())
);

drop policy if exists "Read story replies" on public.story_replies;
drop policy if exists "Send story replies" on public.story_replies;
create policy "Read story replies" on public.story_replies for select using (
  sender_id = auth.uid() or recipient_id = auth.uid()
);
create policy "Send story replies" on public.story_replies for insert with check (
  sender_id = auth.uid()
  and sender_id <> recipient_id
  and exists (
    select 1 from public.stories s
    where s.id = story_id and s.user_id = recipient_id and s.expires_at > now()
  )
);

alter table public.highlight_items add column if not exists story_id uuid references public.stories(id) on delete set null;
create index if not exists idx_highlight_items_story on public.highlight_items(story_id) where story_id is not null;

grant select, insert, delete on public.stories to authenticated;
grant select, insert on public.story_views to authenticated;
grant select, insert on public.story_replies to authenticated;

-- Only allow a Highlight owner to attach their own archived Stories.
drop policy if exists "Owners create highlight items" on public.highlight_items;
create policy "Owners create highlight items" on public.highlight_items
  for insert to authenticated with check (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and (post_id is null or exists (select 1 from public.user_media_posts p where p.id = post_id and p.user_id = (select auth.uid())))
    and (story_id is null or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid())))
  );
drop policy if exists "Owners update highlight items" on public.highlight_items;
create policy "Owners update highlight items" on public.highlight_items
  for update to authenticated
  using (exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and (post_id is null or exists (select 1 from public.user_media_posts p where p.id = post_id and p.user_id = (select auth.uid())))
    and (story_id is null or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid())))
  );

-- Expose only the author fields needed by the tray without weakening profiles RLS.
create or replace function public.get_active_stories_tray()
returns table (
  id uuid,
  user_id uuid,
  media_url text,
  media_type text,
  duration_ms integer,
  caption text,
  created_at timestamptz,
  expires_at timestamptz,
  author jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $stories$
  select s.id, s.user_id, s.media_url, s.media_type, s.duration_ms,
    s.caption, s.created_at, s.expires_at,
    jsonb_build_object('id', p.id, 'handle', p.handle, 'avatar_url', p.avatar_url)
  from public.stories s
  join public.profiles p on p.id = s.user_id
  where s.expires_at > now()
    and (
      s.user_id = auth.uid()
      or coalesce(p.private_profile, false) = false
      or exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.following_id = s.user_id
      )
    )
  order by s.created_at asc;
$stories$;
revoke all on function public.get_active_stories_tray() from public, anon;
grant execute on function public.get_active_stories_tray() to authenticated;

create or replace function public.get_story_viewers(p_story_id uuid)
returns table (viewer_id uuid, handle text, avatar_url text, viewed_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $viewers$
  select v.viewer_id, p.handle, p.avatar_url, v.viewed_at
  from public.story_views v
  join public.stories s on s.id = v.story_id
  join public.profiles p on p.id = v.viewer_id
  where v.story_id = p_story_id and s.user_id = auth.uid()
  order by v.viewed_at desc;
$viewers$;
revoke all on function public.get_story_viewers(uuid) from public, anon;
grant execute on function public.get_story_viewers(uuid) to authenticated;

-- Prevent guessed Story IDs from bypassing private-account visibility through views or replies.
drop policy if exists "Record own story view" on public.story_views;
create policy "Record own story view" on public.story_views for insert with check (
  auth.uid() = viewer_id and exists (
    select 1 from public.stories s
    join public.profiles p on p.id = s.user_id
    where s.id = story_id and s.user_id <> auth.uid() and s.expires_at > now()
      and (
        coalesce(p.private_profile, false) = false
        or exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = s.user_id)
      )
  )
);
drop policy if exists "Send story replies" on public.story_replies;
create policy "Send story replies" on public.story_replies for insert with check (
  sender_id = auth.uid() and sender_id <> recipient_id
  and exists (
    select 1 from public.stories s
    join public.profiles p on p.id = s.user_id
    where s.id = story_id and s.user_id = recipient_id and s.expires_at > now()
      and (
        coalesce(p.private_profile, false) = false
        or exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = s.user_id)
      )
  )
);
