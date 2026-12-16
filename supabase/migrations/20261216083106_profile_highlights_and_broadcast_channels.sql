-- Creator Highlights and broadcast/community channels.
-- Membership ownership is assigned by a database trigger; clients cannot self-assign owner roles.

create table if not exists public.profile_highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 40),
  cover_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_highlights_user on public.profile_highlights(user_id, created_at desc);

create table if not exists public.highlight_items (
  id uuid primary key default gen_random_uuid(),
  highlight_id uuid not null references public.profile_highlights(id) on delete cascade,
  post_id uuid references public.user_media_posts(id) on delete set null,
  media_url text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  thumbnail_url text,
  media_storage_provider text check (media_storage_provider in ('supabase', 'r2')),
  media_storage_key text,
  thumbnail_storage_provider text check (thumbnail_storage_provider in ('supabase', 'r2')),
  thumbnail_storage_key text,
  caption text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_highlight_items_parent on public.highlight_items(highlight_id, sort_order asc);

create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  avatar_url text,
  is_public boolean not null default true,
  allow_member_replies boolean not null default false,
  invite_code text not null default replace(gen_random_uuid()::text, '-', '') unique,
  created_at timestamptz not null default now()
);
create index if not exists idx_channels_owner on public.channels(owner_id, created_at desc);
create index if not exists idx_channels_public on public.channels(created_at desc) where is_public = true;

create table if not exists public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'moderator', 'member')),
  joined_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index if not exists idx_channel_members_user on public.channel_members(user_id, joined_at desc);

create table if not exists public.channel_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  media_url text,
  created_at timestamptz not null default now()
);
create index if not exists idx_channel_messages_room on public.channel_messages(channel_id, created_at asc);

alter table public.profile_highlights enable row level security;
alter table public.highlight_items enable row level security;
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.channel_messages enable row level security;

create or replace function public.can_view_profile_highlights(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $can_view$
  select exists (
    select 1 from public.profiles p
    where p.id = p_owner_id
      and (
        coalesce(p.private_profile, false) = false
        or p.id = auth.uid()
        or exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid() and f.following_id = p.id
        )
      )
  );
$can_view$;
revoke all on function public.can_view_profile_highlights(uuid) from public;
grant execute on function public.can_view_profile_highlights(uuid) to anon, authenticated;

drop policy if exists "Highlights are publicly readable" on public.profile_highlights;
create policy "Highlights are publicly readable" on public.profile_highlights
  for select to anon, authenticated using (public.can_view_profile_highlights(user_id));
drop policy if exists "Owners manage their highlights" on public.profile_highlights;
create policy "Owners manage their highlights" on public.profile_highlights
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Highlight items follow parent visibility" on public.highlight_items;
create policy "Highlight items follow parent visibility" on public.highlight_items
  for select to anon, authenticated using (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and public.can_view_profile_highlights(h.user_id))
  );
drop policy if exists "Owners manage highlight items" on public.highlight_items;
create policy "Owners manage highlight items" on public.highlight_items
  for all to authenticated
  using (exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and (
      post_id is null
      or exists (select 1 from public.user_media_posts p where p.id = post_id and p.user_id = (select auth.uid()))
    )
  );

drop policy if exists "Read public or joined channels" on public.channels;
create policy "Read public or joined channels" on public.channels
  for select to anon, authenticated using (
    is_public = true
    or owner_id = (select auth.uid())
    or exists (select 1 from public.channel_members m where m.channel_id = id and m.user_id = (select auth.uid()))
  );
drop policy if exists "Authenticated users create their channels" on public.channels;
create policy "Authenticated users create their channels" on public.channels
  for insert to authenticated with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners update channels" on public.channels;
create policy "Owners update channels" on public.channels
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners delete channels" on public.channels;
create policy "Owners delete channels" on public.channels
  for delete to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists "Members read channel memberships" on public.channel_members;
create policy "Members read their own channel membership" on public.channel_members
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Join public channels as a member" on public.channel_members;
-- Memberships are created only through the validated join RPC or the owner trigger.
drop policy if exists "Members leave channels" on public.channel_members;
create policy "Members leave channels" on public.channel_members
  for delete to authenticated using (
    user_id = (select auth.uid()) and role <> 'owner'
  );

drop policy if exists "Joined members read channel messages" on public.channel_messages;
create policy "Joined members read channel messages" on public.channel_messages
  for select to authenticated using (
    exists (select 1 from public.channel_members m where m.channel_id = channel_id and m.user_id = (select auth.uid()))
  );
drop policy if exists "Owners and permitted members post channel messages" on public.channel_messages;
create policy "Owners and permitted members post channel messages" on public.channel_messages
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.channels c
      join public.channel_members m on m.channel_id = c.id
      where c.id = channel_id and m.user_id = (select auth.uid())
        and (m.role in ('owner', 'moderator') or c.allow_member_replies = true)
    )
  );
drop policy if exists "Senders and owners delete channel messages" on public.channel_messages;
create policy "Senders and owners delete channel messages" on public.channel_messages
  for delete to authenticated using (
    sender_id = (select auth.uid())
    or exists (select 1 from public.channels c where c.id = channel_id and c.owner_id = (select auth.uid()))
  );

create or replace function public.add_channel_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.channel_members (channel_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict (channel_id, user_id) do update set role = 'owner';
  return new;
end;
$$;
revoke all on function public.add_channel_owner_membership() from public, anon, authenticated;
drop trigger if exists channels_add_owner_membership on public.channels;
create trigger channels_add_owner_membership
  after insert on public.channels
  for each row execute function public.add_channel_owner_membership();

create or replace function public.join_channel_with_invite(p_channel_id uuid, p_invite_code text default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_channel public.channels%rowtype;
begin
  if v_user_id is null then raise exception 'Sign in to join a channel.'; end if;
  select * into v_channel from public.channels where id = p_channel_id;
  if not found then raise exception 'Channel not found.'; end if;
  if not v_channel.is_public and (p_invite_code is null or p_invite_code <> v_channel.invite_code) then
    raise exception 'A valid invitation link is required for this private channel.';
  end if;
  insert into public.channel_members (channel_id, user_id, role)
  values (p_channel_id, v_user_id, 'member')
  on conflict (channel_id, user_id) do nothing;
  return true;
end;
$$;
revoke all on function public.join_channel_with_invite(uuid, text) from public, anon;
grant execute on function public.join_channel_with_invite(uuid, text) to authenticated;

grant select on public.profile_highlights, public.highlight_items to anon, authenticated;
grant insert, update, delete on public.profile_highlights, public.highlight_items to authenticated;
revoke all on public.channels from anon, authenticated;
grant select (id, owner_id, name, description, avatar_url, is_public, allow_member_replies, created_at)
  on public.channels to anon, authenticated;
grant insert (owner_id, name, description, avatar_url, is_public, allow_member_replies)
  on public.channels to authenticated;
grant update (name, description, avatar_url, is_public, allow_member_replies)
  on public.channels to authenticated;
grant delete on public.channels to authenticated;
grant select on public.channel_members to anon, authenticated;
grant delete on public.channel_members to authenticated;
grant select, insert, delete on public.channel_messages to authenticated;

create or replace function public.get_channel_invite_code(p_channel_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Sign in to manage channel invitations.'; end if;
  select invite_code into v_code from public.channels
  where id = p_channel_id and owner_id = auth.uid() and is_public = false;
  if v_code is null then raise exception 'Private channel not found or access denied.'; end if;
  return v_code;
end;
$$;
revoke all on function public.get_channel_invite_code(uuid) from public, anon;
grant execute on function public.get_channel_invite_code(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'channel_messages'
     ) then
    alter publication supabase_realtime add table public.channel_messages;
  end if;
end $$;

create or replace function public.get_channel_by_invite(p_channel_id uuid, p_invite_code text)
returns table (
  id uuid, owner_id uuid, name text, description text, avatar_url text,
  is_public boolean, allow_member_replies boolean, created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, c.owner_id, c.name, c.description, c.avatar_url,
         c.is_public, c.allow_member_replies, c.created_at
  from public.channels c
  where c.id = p_channel_id and c.is_public = false
    and c.invite_code = p_invite_code and auth.uid() is not null;
$$;
revoke all on function public.get_channel_by_invite(uuid, text) from public, anon;
grant execute on function public.get_channel_by_invite(uuid, text) to authenticated;
