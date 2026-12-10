-- Permit creator membership deletion only inside the creator-authorized delete_club RPC.
create or replace function private.guard_club_membership_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer boolean := coalesce(current_setting('nexora.club_owner_transfer', true), '') = old.club_id;
  v_delete boolean := coalesce(current_setting('nexora.club_delete', true), '') = old.club_id;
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
    if old.role = 'creator' and not v_delete then
      raise exception 'Transfer club ownership before removing the creator';
    end if;
    return old;
  end if;
  return null;
end;
$$;

create or replace function public.delete_club(p_club_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Sign in to delete this squad'; end if;
  perform 1 from public.clubs c
  join public.club_memberships m on m.club_id=c.id
  where c.id=p_club_id and c.owner_user_id=v_user_id
    and m.user_id=v_user_id and m.role='creator' and m.status='active'
  for update of c;
  if not found then raise exception 'Only the active squad creator can delete this squad'; end if;

  perform set_config('nexora.club_delete',p_club_id,true);
  delete from public.club_invitations where club_id=p_club_id;
  delete from public.club_events where club_id=p_club_id;
  delete from public.club_messages where club_id=p_club_id;
  delete from public.club_memberships where club_id=p_club_id;
  delete from public.club_membership_activity where club_id=p_club_id;
  delete from public.clubs where id=p_club_id;
end;
$$;
revoke all on function public.delete_club(text) from public,anon;
grant execute on function public.delete_club(text) to authenticated;
