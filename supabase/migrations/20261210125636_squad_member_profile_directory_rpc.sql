-- Expose only the minimal profile fields needed by an active squad member directory.
-- The function bypasses profiles_own_select only after verifying active membership
-- in the requested squad; it never exposes email, bio, settings, or other profile data.
create or replace function public.get_club_member_profiles(p_club_id text)
returns table (
  id uuid,
  display_name text,
  handle text,
  avatar_url text
)
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select p.id, p.display_name, p.handle, p.avatar_url
  from public.profiles p
  where exists (
    select 1
    from public.club_memberships viewer
    where viewer.club_id = p_club_id
      and viewer.user_id = auth.uid()
      and viewer.status = 'active'
  )
  and exists (
    select 1
    from public.club_memberships listed
    where listed.club_id = p_club_id
      and listed.user_id = p.id
  );
$$;

revoke all on function public.get_club_member_profiles(text) from public;
revoke all on function public.get_club_member_profiles(text) from anon;
grant execute on function public.get_club_member_profiles(text) to authenticated;
