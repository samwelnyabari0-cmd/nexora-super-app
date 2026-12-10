-- Squad profile cover art and nested subgroups.
alter table public.clubs add column if not exists cover_url text;

create table if not exists public.club_subgroups (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.clubs(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  avatar_url text,
  cover_url text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists club_subgroups_club_idx on public.club_subgroups(club_id, created_at);

create table if not exists public.club_subgroup_memberships (
  subgroup_id uuid not null references public.club_subgroups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('creator','member')),
  joined_at timestamptz not null default now(),
  primary key (subgroup_id,user_id)
);
create index if not exists club_subgroup_members_user_idx on public.club_subgroup_memberships(user_id);

alter table public.club_subgroups enable row level security;
alter table public.club_subgroup_memberships enable row level security;
grant select,insert,update,delete on public.club_subgroups to authenticated;
grant select,insert,delete on public.club_subgroup_memberships to authenticated;

drop policy if exists "Squad members can view subgroups" on public.club_subgroups;
create policy "Squad members can view subgroups" on public.club_subgroups
for select to authenticated using (private.is_club_member(club_id));
drop policy if exists "Squad admins create subgroups" on public.club_subgroups;
create policy "Squad admins create subgroups" on public.club_subgroups
for insert to authenticated with check (private.is_club_admin(club_id) and created_by=(select auth.uid()));
drop policy if exists "Squad admins update subgroups" on public.club_subgroups;
create policy "Squad admins update subgroups" on public.club_subgroups
for update to authenticated using (private.is_club_admin(club_id))
with check (private.is_club_admin(club_id));
drop policy if exists "Squad admins delete subgroups" on public.club_subgroups;
create policy "Squad admins delete subgroups" on public.club_subgroups
for delete to authenticated using (private.is_club_admin(club_id));

drop policy if exists "Squad members can view subgroup rosters" on public.club_subgroup_memberships;
create policy "Squad members can view subgroup rosters" on public.club_subgroup_memberships
for select to authenticated using (
  exists (select 1 from public.club_subgroups s where s.id=subgroup_id and private.is_club_member(s.club_id))
);
drop policy if exists "Squad members can join subgroups" on public.club_subgroup_memberships;
create policy "Squad members can join subgroups" on public.club_subgroup_memberships
for insert to authenticated with check (
  user_id=(select auth.uid()) and role='member'
  and exists (select 1 from public.club_subgroups s where s.id=subgroup_id and private.is_club_member(s.club_id))
);
drop policy if exists "Members can leave subgroup or admins remove them" on public.club_subgroup_memberships;
create policy "Members can leave subgroup or admins remove them" on public.club_subgroup_memberships
for delete to authenticated using (
  user_id=(select auth.uid())
  or exists (select 1 from public.club_subgroups s where s.id=subgroup_id and private.is_club_admin(s.club_id))
);

create or replace function private.add_subgroup_creator_membership()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.club_subgroup_memberships(subgroup_id,user_id,role)
  values (new.id,new.created_by,'creator') on conflict (subgroup_id,user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists club_subgroup_add_creator on public.club_subgroups;
create trigger club_subgroup_add_creator after insert on public.club_subgroups
for each row execute function private.add_subgroup_creator_membership();

create or replace function public.get_club_subgroup_member_profiles(p_subgroup_id uuid)
returns table (id uuid,display_name text,handle text,avatar_url text,role text)
language sql stable security definer set search_path=''
as $$
  select p.id,p.display_name,p.handle,p.avatar_url,sm.role
  from public.club_subgroup_memberships sm
  join public.club_subgroups s on s.id=sm.subgroup_id
  join public.profiles p on p.id=sm.user_id
  where sm.subgroup_id=p_subgroup_id and private.is_club_member(s.club_id)
  order by sm.role desc,p.display_name;
$$;
revoke all on function public.get_club_subgroup_member_profiles(uuid) from public,anon;
grant execute on function public.get_club_subgroup_member_profiles(uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('club-subgroup-assets','club-subgroup-assets',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists "Subgroup assets are publicly readable" on storage.objects;
create policy "Subgroup assets are publicly readable" on storage.objects
for select to public using (bucket_id='club-subgroup-assets');
drop policy if exists "Squad admins upload subgroup assets" on storage.objects;
create policy "Squad admins upload subgroup assets" on storage.objects
for insert to authenticated with check (
  bucket_id='club-subgroup-assets' and (storage.foldername(name))[1] is not null
  and private.is_club_admin((storage.foldername(name))[1])
);
drop policy if exists "Squad admins update subgroup assets" on storage.objects;
create policy "Squad admins update subgroup assets" on storage.objects
for update to authenticated using (
  bucket_id='club-subgroup-assets' and private.is_club_admin((storage.foldername(name))[1])
) with check (
  bucket_id='club-subgroup-assets' and private.is_club_admin((storage.foldername(name))[1])
);
drop policy if exists "Squad admins delete subgroup assets" on storage.objects;
create policy "Squad admins delete subgroup assets" on storage.objects
for delete to authenticated using (
  bucket_id='club-subgroup-assets' and private.is_club_admin((storage.foldername(name))[1])
);

create or replace function public.get_club_directory()
returns table (
  id text,name text,kind text,city text,venue text,blurb text,
  latitude double precision,longitude double precision,active_member_count bigint,
  visibility text,my_role text,my_status text,avatar_url text,cover_url text
)
language sql stable security definer set search_path=''
as $$
  select c.id,c.name,c.kind,c.city,c.venue,c.blurb,c.latitude,c.longitude,
    (select count(*) from public.club_memberships m where m.club_id=c.id and m.status='active'),
    c.visibility,own.role,own.status,c.avatar_url,c.cover_url
  from public.clubs c
  left join public.club_memberships own on own.club_id=c.id and own.user_id=(select auth.uid())
  where c.visibility='public' or private.is_club_member(c.id)
  order by c.name;
$$;
revoke all on function public.get_club_directory() from public;
grant execute on function public.get_club_directory() to anon,authenticated;
