-- Squad community controls: message moderation and safe ownership transfer.
-- Privacy updates use the existing creator-only clubs UPDATE RLS policy.
-- Message deletion uses row-level security rather than a client-trusted RPC.

drop policy if exists "Squad members delete own messages and managers moderate" on public.club_messages;
create policy "Squad members delete own messages and managers moderate"
  on public.club_messages for delete to authenticated
  using (
    sender_id = (select auth.uid())
    or private.can_manage_club_events(club_id)
  );
grant delete on public.club_messages to authenticated;

drop policy if exists "Squad managers remove other members" on public.club_memberships;
create policy "Squad managers remove other members"
  on public.club_memberships for delete to authenticated
  using (
    user_id <> (select auth.uid())
    and role <> 'creator'
    and (
      private.is_club_creator(club_id)
      or (private.is_club_admin(club_id) and role = 'member')
    )
  );

-- Allow the immutable owner field to change only inside the ownership-transfer RPC.
create or replace function private.prevent_club_owner_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.owner_user_id is distinct from new.owner_user_id
     and coalesce(current_setting('nexora.club_owner_transfer', true), '') <> old.id then
    raise exception 'Transfer club ownership through the approved ownership transfer action';
  end if;
  return new;
end;
$$;

-- Permit the old creator role to be changed only during the same controlled transfer.
create or replace function private.guard_club_membership_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer boolean := coalesce(current_setting('nexora.club_owner_transfer', true), '') = old.club_id;
begin
  if tg_op = 'UPDATE' then
    if old.user_id is distinct from new.user_id or old.club_id is distinct from new.club_id then
      raise exception 'Membership identity cannot be changed';
    end if;
    if old.role = 'creator' and (new.role <> 'creator' or new.status <> 'active') and not v_transfer then
      raise exception 'Transfer club ownership before changing the creator membership';
    end if;
    if old.user_id = (select auth.uid())
       and (old.role is distinct from new.role or old.status is distinct from new.status)
       and not v_transfer then
      raise exception 'You cannot change your own club role or status';
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.role = 'creator' then
      raise exception 'Transfer club ownership before removing the creator';
    end if;
    return old;
  end if;
  return null;
end;
$$;

create or replace function public.transfer_club_ownership(p_club_id text, p_new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_owner_id uuid := auth.uid();
begin
  if v_old_owner_id is null then raise exception 'Sign in to transfer squad ownership'; end if;
  if p_new_owner_id is null or p_new_owner_id = v_old_owner_id then raise exception 'Choose another active squad member'; end if;
  perform 1 from public.clubs
    where id=p_club_id and owner_user_id=v_old_owner_id
    for update;
  if not found then
    raise exception 'Only the active squad creator can transfer ownership';
  end if;
  perform 1 from public.club_memberships
    where club_id=p_club_id and user_id=v_old_owner_id
      and role='creator' and status='active'
    for update;
  if not found then
    raise exception 'Only the active squad creator can transfer ownership';
  end if;
  perform 1 from public.club_memberships
    where club_id=p_club_id and user_id=p_new_owner_id and status='active'
      and role in ('member','moderator','admin')
    for update;
  if not found then
    raise exception 'The new creator must be an active squad member';
  end if;

  perform set_config('nexora.club_owner_transfer',p_club_id,true);
  update public.clubs set owner_user_id=p_new_owner_id, updated_at=now() where id=p_club_id;
  update public.club_memberships set role='admin'
    where club_id=p_club_id and user_id=v_old_owner_id and role='creator';
  update public.club_memberships set role='creator'
    where club_id=p_club_id and user_id=p_new_owner_id and status='active';

  insert into public.club_membership_activity(club_id,actor_user_id,target_user_id,event_type,details)
  values (p_club_id,v_old_owner_id,p_new_owner_id,'club_ownership_transferred','{}'::jsonb);
end;
$$;
revoke all on function public.transfer_club_ownership(text,uuid) from public,anon;
grant execute on function public.transfer_club_ownership(text,uuid) to authenticated;
