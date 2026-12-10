create or replace function public.update_club_profile(
  p_club_id text,p_name text,p_kind text,p_city text,p_venue text,p_blurb text,p_avatar_url text,p_cover_url text
) returns void language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Sign in to edit this squad'; end if;
  if not exists (
    select 1 from public.clubs c join public.club_memberships m on m.club_id=c.id
    where c.id=p_club_id and c.owner_user_id=v_user_id
      and m.user_id=v_user_id and m.role='creator' and m.status='active'
  ) then raise exception 'Only the active squad creator can edit this squad'; end if;
  if length(trim(coalesce(p_name,''))) not between 3 and 60 then raise exception 'Squad name must be 3 to 60 characters'; end if;
  if p_kind not in ('football','gaming','tech') then raise exception 'Choose a valid squad category'; end if;
  if length(coalesce(p_city,'')) > 80 or length(coalesce(p_venue,'')) > 120 or length(coalesce(p_blurb,'')) > 240 then
    raise exception 'Location or bio is too long';
  end if;
  if p_avatar_url is not null and length(p_avatar_url)>2048 then raise exception 'Profile image URL is too long'; end if;
  if p_cover_url is not null and length(p_cover_url)>2048 then raise exception 'Cover image URL is too long'; end if;
  update public.clubs set name=trim(p_name),kind=p_kind,
    city=coalesce(nullif(trim(p_city),''),'Online'),
    venue=coalesce(nullif(trim(p_venue),''),'Online'),
    blurb=coalesce(trim(p_blurb),''),avatar_url=nullif(trim(coalesce(p_avatar_url,'')),''),
    cover_url=nullif(trim(coalesce(p_cover_url,'')),''),updated_at=now()
  where id=p_club_id;
end;
$$;
revoke all on function public.update_club_profile(text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.update_club_profile(text,text,text,text,text,text,text,text) to authenticated;