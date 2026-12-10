-- Squad community controls: privacy, message moderation and safe ownership transfer.
-- All sensitive changes are authorized in Postgres, not trusted to client UI.

create or replace function private.prevent_club_owner_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.owner_user_id is distinct from new.owner_user_id
     and current_setting('nexora.club_owner_transfer', true) is distinct from old.id then
    raise exception 'Transfer club ownership through the approved ownership transfer action';
  end if;
  return new;
end;
$$;

create or replace function private.guard_club_membership_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer boolean := coalesce(current_setting('nexora.club_owner_transfer', true), '') = coalesce(old.club_id, new.club_id);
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

create or replace function public.set_club_visibility(p_club_id text, p_visibility text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to change squad privacy'; end if;
  if p_visibility not in ('public','private') then raise exception 'Choose public or private visibility'; end if;
  if not exists (
    select 1 from public.clubs c
    join public.club_memberships m on m.club_id=c.id
    where c.id=p_club_id and c.owner_user_id=auth.uid()
      and m.user_id=auth.uid() and m.role='creator' and m.status='active'
  ) then
    raise exception 'Only the active squad creator can change privacy settings';
  end if;

  update public.clubs set visibility=p_visibility, updated_at=now()
  where id=p_club_id and visibility is distinct from p_visibility;

  insert into public.club_membership_activity(club_id,actor_user_id,event_type,details)
  values (p_club_id,auth.uid(),'club_visibility_changed',jsonb_build_object('visibility',p_visibility));
end;
$$;
revoke all on function public.set_club_visibility(text,text) from public,anon;
grant execute on function public.set_club_visibility(text,text) to authenticated;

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
  if not exists (
    select 1 from public.clubs c
    join public.club_memberships m on m.club_id=c.id
    where c.id=p_club_id and c.owner_user_id=v_old_owner_id
      and m.user_id=v_old_owner_id and m.role='creator' and m.status='active'
  ) then
    raise exception 'Only the active squad creator can transfer ownership';
  end if;
  if not exists (
    select 1 from public.club_memberships
    where club_id=p_club_id and user_id=p_new_owner_id and status='active'
      and role in ('member','moderator','admin')
  ) then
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

create or replace function public.delete_club_message(p_message_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_club_id text;
  v_sender_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to delete a squad message'; end if;
  select club_id,sender_id into v_club_id,v_sender_id
  from public.club_messages where id=p_message_id;
  if v_club_id is null then return false; end if;
  if v_sender_id <> auth.uid() and not private.can_manage_club_events(v_club_id) then
    raise exception 'You can delete only your own messages unless you are a squad moderator or administrator';
  end if;
  delete from public.club_messages where id=p_message_id;
  return found;
end;
$$;
revoke all on function public.delete_club_message(uuid) from public,anon;
grant execute on function public.delete_club_message(uuid) to authenticated;
