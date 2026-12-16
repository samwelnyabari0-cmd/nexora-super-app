-- Story editor metadata and audience controls. Existing Stories retain public/everyone defaults.
alter table public.stories
  add column if not exists editor_state jsonb not null default '{}'::jsonb,
  add column if not exists audience text not null default 'everyone',
  add column if not exists reply_permission text not null default 'everyone';

update public.stories
set editor_state = '{
  "version": 1,
  "filter": "original",
  "adjustments": {"brightness": 0, "contrast": 0, "warmth": 0, "saturation": 0},
  "overlays": [],
  "stickers": [],
  "interactiveStickers": [],
  "music": null,
  "originalAudioVolume": 1,
  "audience": "everyone",
  "replyPermission": "everyone",
  "hiddenUserIds": []
}'::jsonb
where editor_state = '{}'::jsonb;

alter table public.stories
  alter column editor_state set default '{
    "version": 1,
    "filter": "original",
    "adjustments": {"brightness": 0, "contrast": 0, "warmth": 0, "saturation": 0},
    "overlays": [],
    "stickers": [],
    "interactiveStickers": [],
    "music": null,
    "originalAudioVolume": 1,
    "audience": "everyone",
    "replyPermission": "everyone",
    "hiddenUserIds": []
  }'::jsonb;

alter table public.stories
  drop constraint if exists stories_audience_check,
  add constraint stories_audience_check check (audience in ('everyone', 'followers', 'close_friends')),
  drop constraint if exists stories_reply_permission_check,
  add constraint stories_reply_permission_check check (reply_permission in ('everyone', 'followers', 'nobody')),
  drop constraint if exists stories_editor_state_object_check,
  add constraint stories_editor_state_object_check check (jsonb_typeof(editor_state) = 'object');

create table if not exists public.story_close_friends (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  constraint story_close_friends_not_self check (owner_id <> friend_id)
);
create index if not exists story_close_friends_friend_idx on public.story_close_friends(friend_id, owner_id);

create table if not exists public.story_hidden_users (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  hidden_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, hidden_user_id),
  constraint story_hidden_users_not_self check (owner_id <> hidden_user_id)
);

alter table public.story_close_friends enable row level security;
alter table public.story_hidden_users enable row level security;
grant select, insert, delete on public.story_close_friends to authenticated;
grant select, insert, delete on public.story_hidden_users to authenticated;

drop policy if exists story_close_friends_manage_own on public.story_close_friends;
create policy story_close_friends_manage_own on public.story_close_friends
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists story_hidden_users_manage_own on public.story_hidden_users;
create policy story_hidden_users_manage_own on public.story_hidden_users
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Centralized visibility check so direct Story reads, tray results, views and replies
-- all apply the same audience, private-profile, Close Friends and hide-Story rules.
create or replace function public.can_view_story(p_story_id uuid, p_viewer_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $can_view_story$
  select exists (
    select 1
    from public.stories s
    join public.profiles p on p.id = s.user_id
    where s.id = p_story_id
      and s.expires_at > now()
      and (
        s.user_id = p_viewer_id
        or (
          not exists (
            select 1 from public.story_hidden_users h
            where h.owner_id = s.user_id and h.hidden_user_id = p_viewer_id
          )
          and (
            coalesce(p.private_profile, false) = false
            or exists (
              select 1 from public.follows f
              where f.follower_id = p_viewer_id and f.following_id = s.user_id
            )
          )
          and (
            s.audience = 'everyone'
            or (
              s.audience = 'followers'
              and exists (
                select 1 from public.follows f
                where f.follower_id = p_viewer_id and f.following_id = s.user_id
              )
            )
            or (
              s.audience = 'close_friends'
              and exists (
                select 1 from public.story_close_friends c
                where c.owner_id = s.user_id and c.friend_id = p_viewer_id
              )
            )
          )
        )
      )
  );
$can_view_story$;

revoke all on function public.can_view_story(uuid, uuid) from public, anon;
grant execute on function public.can_view_story(uuid, uuid) to authenticated;

drop policy if exists "Read active stories or own archived stories" on public.stories;
create policy "Read active stories or own archived stories" on public.stories
  for select to authenticated
  using (user_id = (select auth.uid()) or public.can_view_story(id, (select auth.uid())));

drop policy if exists "Record own story view" on public.story_views;
create policy "Record own story view" on public.story_views
  for insert to authenticated
  with check (
    viewer_id = (select auth.uid())
    and exists (
      select 1 from public.stories s
      where s.id = story_id and s.user_id <> (select auth.uid())
    )
    and public.can_view_story(story_id, (select auth.uid()))
  );

drop policy if exists "Send story replies" on public.story_replies;
create policy "Send story replies" on public.story_replies
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and sender_id <> recipient_id
    and exists (
      select 1 from public.stories s
      where s.id = story_id
        and s.user_id = recipient_id
        and s.reply_permission <> 'nobody'
        and (
          s.reply_permission = 'everyone'
          or exists (
            select 1 from public.follows f
            where f.follower_id = sender_id and f.following_id = recipient_id
          )
        )
    )
    and public.can_view_story(story_id, (select auth.uid()))
  );

-- Keep the tray RPC's public result shape stable while enforcing the same visibility rules.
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
  where public.can_view_story(s.id, auth.uid())
  order by s.created_at asc;
$stories$;
revoke all on function public.get_active_stories_tray() from public, anon;
grant execute on function public.get_active_stories_tray() to authenticated;
