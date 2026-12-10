-- Creator-controlled squad profile editing, avatar uploads and deletion.
alter table public.clubs add column if not exists avatar_url text;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('club-avatars','club-avatars',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Squad avatars are publicly readable" on storage.objects;
create policy "Squad avatars are publicly readable" on storage.objects
for select to public using (bucket_id='club-avatars');

drop policy if exists "Squad creators upload their avatar" on storage.objects;
create policy "Squad creators upload their avatar" on storage.objects
for insert to authenticated with check (
  bucket_id='club-avatars'
  and (storage.foldername(name))[1] is not null
  and private.is_club_creator((storage.foldername(name))[1])
);

drop policy if exists "Squad creators update their avatar" on storage.objects;
create policy "Squad creators update their avatar" on storage.objects
for update to authenticated using (
  bucket_id='club-avatars'
  and private.is_club_creator((storage.foldername(name))[1])
) with check (
  bucket_id='club-avatars'
  and private.is_club_creator((storage.foldername(name))[1])
);

drop policy if exists "Squad creators delete their avatar" on storage.objects;
create policy "Squad creators delete their avatar" on storage.objects
for delete to authenticated using (
  bucket_id='club-avatars'
  and private.is_club_creator((storage.foldername(name))[1])
);

create or replace function public.update_club_profile(
  p_club_id text,
  p_name text,
  p_kind text,
  p_city text,
  p_venue text,
  p_blurb text,
  p_avatar_url text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Sign in to edit this squad'; end if;
  if not exists (
    select 1 from public.clubs c
    join public.club_memberships m on m.club_id=c.id
    where c.id=p_club_id and c.owner_user_id=v_user_id
      and m.user_id=v_user_id and m.role='creator' and m.status='active'
  ) then raise exception 'Only the active squad creator can edit this squad'; end if;
  if length(trim(coalesce(p_name,''))) not between 3 and 60 then raise exception 'Squad name must be 3 to 60 characters'; end if;
  if p_kind not in ('football','gaming','tech') then raise exception 'Choose a valid squad category'; end if;
  if length(coalesce(p_city,'')) > 80 or length(coalesce(p_venue,'')) > 120 or length(coalesce(p_blurb,'')) > 240 then
    raise exception 'Location or bio is too long';
  end if;
  if p_avatar_url is not null and length(p_avatar_url) > 2048 then raise exception 'Profile image URL is too long'; end if;

  update public.clubs
  set name=trim(p_name),
      kind=p_kind,
      city=coalesce(nullif(trim(p_city),''),'Online'),
      venue=coalesce(nullif(trim(p_venue),''),'Online'),
      blurb=coalesce(trim(p_blurb),''),
      avatar_url=nullif(trim(coalesce(p_avatar_url,'')),''),
      updated_at=now()
  where id=p_club_id;
end;
$$;
revoke all on function public.update_club_profile(text,text,text,text,text,text,text) from public,anon;
grant execute on function public.update_club_profile(text,text,text,text,text,text,text) to authenticated;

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

  -- Several legacy squad tables intentionally use ON DELETE RESTRICT. Remove
  -- all dependent community data in one transaction before deleting the club.
  delete from public.club_invitations where club_id=p_club_id;
  delete from public.club_events where club_id=p_club_id;
  delete from public.club_messages where club_id=p_club_id;
  delete from public.club_memberships where club_id=p_club_id;
  -- Membership deletion triggers audit rows; remove the complete audit history too.
  delete from public.club_membership_activity where club_id=p_club_id;
  delete from public.clubs where id=p_club_id;
end;
$$;
revoke all on function public.delete_club(text) from public,anon;
grant execute on function public.delete_club(text) to authenticated;

drop function if exists public.get_club_directory();
create function public.get_club_directory()
returns table (
  id text,name text,kind text,city text,venue text,blurb text,
  latitude double precision,longitude double precision,active_member_count bigint,
  visibility text,my_role text,my_status text,avatar_url text
)
language sql stable security definer set search_path=''
as $$
  select c.id,c.name,c.kind,c.city,c.venue,c.blurb,c.latitude,c.longitude,
    (select count(*) from public.club_memberships m where m.club_id=c.id and m.status='active'),
    c.visibility,own.role,own.status,c.avatar_url
  from public.clubs c
  left join public.club_memberships own on own.club_id=c.id and own.user_id=(select auth.uid())
  where c.visibility='public' or private.is_club_member(c.id)
  order by c.name;
$$;
revoke all on function public.get_club_directory() from public;
grant execute on function public.get_club_directory() to anon,authenticated;
