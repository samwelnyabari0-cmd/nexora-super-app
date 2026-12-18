-- Accepted co-authors can view the same public post even when the original
-- creator has a private profile. Keep the lookup behind a private, fixed-path
-- helper to avoid recursive RLS evaluation between posts and collaborator rows.
create or replace function nexora_private.is_post_collab_participant(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.user_media_post_collaborators c
    where c.post_id = p_post_id
      and c.collaborator_id = auth.uid()
      and c.status in ('pending', 'accepted')
  );
$$;

revoke all on function nexora_private.is_post_collab_participant(uuid) from public, anon, authenticated;
grant usage on schema nexora_private to authenticated;
grant execute on function nexora_private.is_post_collab_participant(uuid) to authenticated;

drop policy if exists "Collaboration invitees can view shared posts" on public.user_media_posts;
create policy "Collaboration invitees can view shared posts"
  on public.user_media_posts for select to authenticated
  using (
    audience = 'public'
    and content_type in ('post', 'reel')
    and nexora_private.is_post_collab_participant(id)
  );

-- A collaboration participant can see the full accepted co-author list for
-- that post, including when the creator's profile is private.
drop policy if exists "Collab participants can see accepted coauthors" on public.user_media_post_collaborators;
create policy "Collab participants can see accepted coauthors"
  on public.user_media_post_collaborators for select to authenticated
  using (
    status = 'accepted'
    and nexora_private.is_post_collab_participant(post_id)
  );

-- A private/only-me post cannot be a shared post. Enforce the same rule in
-- the database so direct API calls cannot create unusable invitations.
create or replace function public.enforce_user_media_collab_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_owner uuid;
  post_kind text;
  post_audience text;
  active_count integer;
begin
  select p.user_id, p.content_type, p.audience
    into post_owner, post_kind, post_audience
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
  if (tg_op = 'INSERT' or new.status = 'accepted') and post_audience <> 'public' then
    raise exception 'Collaboration posts must have a public audience';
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
