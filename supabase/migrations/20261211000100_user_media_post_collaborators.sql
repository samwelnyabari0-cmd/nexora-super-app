-- Multi-author Collabs for canonical Nexora media posts and Reels.
create table if not exists public.user_media_post_collaborators (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.user_media_posts(id) on delete cascade,
  collaborator_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (post_id, collaborator_id),
  check (collaborator_id <> invited_by)
);

create index if not exists user_media_post_collaborators_post_status_idx
  on public.user_media_post_collaborators(post_id, status);
create index if not exists user_media_post_collaborators_user_status_idx
  on public.user_media_post_collaborators(collaborator_id, status);

alter table public.user_media_post_collaborators enable row level security;

drop policy if exists "Collab participants and public coauthors can read" on public.user_media_post_collaborators;
create policy "Collab participants and public coauthors can read"
  on public.user_media_post_collaborators for select to authenticated
  using (
    collaborator_id = (select auth.uid())
    or invited_by = (select auth.uid())
    or (
      status = 'accepted'
      and exists (
        select 1 from public.user_media_posts p
        where p.id = post_id and p.audience = 'public'
      )
    )
  );

drop policy if exists "Original author can invite collaborators" on public.user_media_post_collaborators;
create policy "Original author can invite collaborators"
  on public.user_media_post_collaborators for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and exists (
      select 1 from public.user_media_posts p
      where p.id = post_id and p.user_id = (select auth.uid())
        and p.content_type in ('post', 'reel')
    )
  );

drop policy if exists "Invitee can respond to own pending invite" on public.user_media_post_collaborators;
create policy "Invitee can respond to own pending invite"
  on public.user_media_post_collaborators for update to authenticated
  using (collaborator_id = (select auth.uid()) and status = 'pending')
  with check (
    collaborator_id = (select auth.uid())
    and status in ('accepted', 'declined')
  );

drop policy if exists "Author or collaborator can remove collaboration" on public.user_media_post_collaborators;
create policy "Author or collaborator can remove collaboration"
  on public.user_media_post_collaborators for delete to authenticated
  using (
    collaborator_id = (select auth.uid())
    or invited_by = (select auth.uid())
  );

grant select, insert, update, delete on public.user_media_post_collaborators to authenticated;

create or replace function public.enforce_user_media_collab_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_owner uuid;
  post_kind text;
  active_count integer;
begin
  select p.user_id, p.content_type
    into post_owner, post_kind
  from public.user_media_posts p
  where p.id = new.post_id
  for update;

  if post_owner is null then
    raise exception 'Post not found';
  end if;
  if tg_op = 'INSERT' and new.status <> 'pending' then
    raise exception 'New collaboration invitations must start as pending';
  end if;
  if post_owner <> new.invited_by then
    raise exception 'Only the original creator can invite collaborators';
  end if;
  if post_kind not in ('post', 'reel') then
    raise exception 'Collabs are available for photo/carousel posts and Reels only';
  end if;
  if new.collaborator_id = post_owner then
    raise exception 'The original creator cannot be invited as a collaborator';
  end if;

  select count(*) into active_count
  from public.user_media_post_collaborators c
  where c.post_id = new.post_id
    and c.status in ('pending', 'accepted')
    and (tg_op <> 'UPDATE' or c.id <> new.id);

  if new.status in ('pending', 'accepted') and active_count >= 5 then
    raise exception 'A post can have up to five collaborators';
  end if;

  if tg_op = 'UPDATE' then
    if old.collaborator_id <> new.collaborator_id
      or old.post_id <> new.post_id
      or old.invited_by <> new.invited_by
      or old.status <> 'pending'
      or new.status not in ('accepted', 'declined') then
      raise exception 'Only the invited account can accept or decline a pending invitation';
    end if;
    new.responded_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_user_media_collab_rules() from public, anon, authenticated;

drop trigger if exists enforce_user_media_collab_rules on public.user_media_post_collaborators;
create trigger enforce_user_media_collab_rules
before insert or update on public.user_media_post_collaborators
for each row execute function public.enforce_user_media_collab_rules();

create or replace function public.notify_user_media_collab_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_handle text;
begin
  select p.handle into actor_handle
  from public.profiles p where p.id = new.invited_by;

  insert into public.notifications (recipient_id, actor_id, kind, post_id, body)
  values (
    new.collaborator_id,
    new.invited_by,
    'collab_invite',
    new.post_id,
    coalesce('@' || actor_handle, 'A Nexora creator') || ' invited you to collaborate on a post.'
  );
  return new;
end;
$$;

revoke all on function public.notify_user_media_collab_invite() from public, anon, authenticated;
drop trigger if exists notify_user_media_collab_invite on public.user_media_post_collaborators;
create trigger notify_user_media_collab_invite
after insert on public.user_media_post_collaborators
for each row when (new.status = 'pending')
execute function public.notify_user_media_collab_invite();
