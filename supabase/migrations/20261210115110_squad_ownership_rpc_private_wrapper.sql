-- Keep the privileged ownership transfer implementation out of the exposed API schema.
create or replace function private.transfer_club_ownership(p_club_id text, p_new_owner_id uuid)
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
revoke all on function private.transfer_club_ownership(text,uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.transfer_club_ownership(text,uuid) to authenticated;

drop function if exists public.transfer_club_ownership(text,uuid);
create function public.transfer_club_ownership(p_club_id text, p_new_owner_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.transfer_club_ownership(p_club_id,p_new_owner_id);
$$;
revoke all on function public.transfer_club_ownership(text,uuid) from public,anon;
grant execute on function public.transfer_club_ownership(text,uuid) to authenticated;
