-- Nexora account-wide storage quotas for post media in Supabase Storage and Cloudflare R2.
create schema if not exists private;

create table if not exists private.account_storage_objects (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('supabase','r2')),
  bucket_id text not null,
  object_key text not null,
  bytes bigint not null check (bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (provider, bucket_id, object_key)
);
create index if not exists account_storage_objects_user_idx
  on private.account_storage_objects(user_id);

create table if not exists private.account_storage_reservations (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('supabase','r2')),
  bucket_id text not null,
  object_key text not null,
  reserved_bytes bigint not null check (reserved_bytes > 0),
  status text not null default 'reserved' check (status in ('reserved','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (provider, bucket_id, object_key)
);
create index if not exists account_storage_reservations_user_idx
  on private.account_storage_reservations(user_id, status);

create or replace function private.account_storage_quota_bytes(p_user_id uuid)
returns bigint language plpgsql stable security definer set search_path = pg_catalog
as $$
declare v_tier text;
begin
  select lower(coalesce(
    u.raw_app_meta_data->>'account_tier',
    active_sub.tier,
    case when p.account_type = 'creator' then 'creator' else null end,
    'personal'
  ))
  into v_tier
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join lateral (
    select s.tier from public.subscriptions s
    where s.user_id = u.id and s.status in ('active','trialing')
      and (s.current_period_end is null or s.current_period_end > now())
    order by s.updated_at desc limit 1
  ) active_sub on true
  where u.id = p_user_id;

  if v_tier in ('studio_vip','vip','studio') then return 250::bigint * 1024^3; end if;
  if v_tier in ('creator_pro','pro') then return 50::bigint * 1024^3; end if;
  if v_tier = 'creator' then return 10::bigint * 1024^3; end if;
  return 2::bigint * 1024^3;
end;
$$;

create or replace function public.reserve_account_storage(
  p_provider text, p_bucket_id text, p_object_key text, p_bytes bigint
) returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_user uuid := auth.uid();
  v_used bigint;
  v_reserved bigint;
  v_quota bigint;
begin
  if v_user is null then raise exception 'Sign in to upload media.'; end if;
  if p_provider not in ('supabase','r2') or p_bytes is null or p_bytes <= 0 then
    raise exception 'Invalid storage reservation.';
  end if;
  if (p_provider = 'supabase' and p_bucket_id <> 'post-media')
     or (p_provider = 'r2' and p_bucket_id <> 'nexora-media')
     or p_object_key is null or p_object_key not like v_user::text || '/%'
     or position('..' in p_object_key) > 0 then
    raise exception 'Invalid media storage path.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':storage', 0));
  if exists (select 1 from private.account_storage_objects
             where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key) then
    raise exception 'This media object is already counted in your storage.';
  end if;
  if exists (select 1 from private.account_storage_reservations
             where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id
               and object_key=p_object_key and status='reserved') then
    raise exception 'This media upload already has an active storage reservation.';
  end if;

  select coalesce(sum(bytes),0) into v_used
    from private.account_storage_objects where user_id=v_user;
  select coalesce(sum(reserved_bytes),0) into v_reserved
    from private.account_storage_reservations
    where user_id=v_user and status='reserved' and created_at > now() - interval '2 hours';
  v_quota := private.account_storage_quota_bytes(v_user);
  if v_used + v_reserved + p_bytes > v_quota then
    raise exception 'Storage limit reached. You are using % bytes of % bytes. Delete media or upgrade your plan.',
      v_used + v_reserved, v_quota;
  end if;

  insert into private.account_storage_reservations(user_id,provider,bucket_id,object_key,reserved_bytes)
  values (v_user,p_provider,p_bucket_id,p_object_key,p_bytes);
  return jsonb_build_object('reserved',true,'used_bytes',v_used,'reserved_bytes',v_reserved+p_bytes,'quota_bytes',v_quota);
end;
$$;

create or replace function public.complete_account_storage_upload(
  p_provider text, p_bucket_id text, p_object_key text, p_actual_bytes bigint
) returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user uuid := auth.uid(); v_expected bigint; v_used bigint; v_quota bigint;
begin
  if v_user is null then raise exception 'Sign in to complete this upload.'; end if;
  if p_actual_bytes is null or p_actual_bytes <= 0 then raise exception 'Invalid uploaded media size.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':storage', 0));
  select reserved_bytes into v_expected from private.account_storage_reservations
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id
     and object_key=p_object_key and status='reserved' for update;
  if v_expected is null then
    if exists(select 1 from private.account_storage_objects where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key) then
      return jsonb_build_object('completed',true,'already_counted',true);
    end if;
    raise exception 'Storage reservation expired or was not found. Please retry.';
  end if;
  if p_actual_bytes > v_expected then raise exception 'Uploaded file exceeded its reserved size.'; end if;
  insert into private.account_storage_objects(user_id,provider,bucket_id,object_key,bytes)
  values(v_user,p_provider,p_bucket_id,p_object_key,p_actual_bytes)
  on conflict(provider,bucket_id,object_key) do update
    set bytes=excluded.bytes, updated_at=now()
    where private.account_storage_objects.user_id=excluded.user_id;
  update private.account_storage_reservations set status='completed', completed_at=now(), reserved_bytes=0
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key;
  select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user;
  v_quota := private.account_storage_quota_bytes(v_user);
  return jsonb_build_object('completed',true,'used_bytes',v_used,'quota_bytes',v_quota);
end;
$$;

create or replace function public.release_account_storage_reservation(
  p_provider text, p_bucket_id text, p_object_key text
) returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user uuid := auth.uid(); v_deleted integer;
begin
  if v_user is null then raise exception 'Sign in to release this upload.'; end if;
  delete from private.account_storage_reservations
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id
     and object_key=p_object_key and status='reserved';
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('released',v_deleted > 0);
end;
$$;

create or replace function public.release_account_storage_object(
  p_provider text, p_bucket_id text, p_object_key text
) returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user uuid := auth.uid(); v_deleted integer;
begin
  if v_user is null then raise exception 'Sign in to update storage usage.'; end if;
  delete from private.account_storage_objects
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('released',v_deleted > 0);
end;
$$;

create or replace function public.register_legacy_r2_storage_object(p_object_key text, p_bytes bigint)
returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user uuid := auth.uid(); v_used bigint; v_quota bigint;
begin
  if v_user is null then raise exception 'Sign in to read storage usage.'; end if;
  if p_object_key is null or p_object_key not like v_user::text || '/posts/%'
     or position('..' in p_object_key)>0 or p_bytes is null or p_bytes<=0 then
    raise exception 'Invalid legacy media reference.';
  end if;
  insert into private.account_storage_objects(user_id,provider,bucket_id,object_key,bytes)
  values(v_user,'r2','nexora-media',p_object_key,p_bytes)
  on conflict(provider,bucket_id,object_key) do update
    set bytes=excluded.bytes, updated_at=now()
    where private.account_storage_objects.user_id=excluded.user_id;
  select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user;
  v_quota := private.account_storage_quota_bytes(v_user);
  return jsonb_build_object('registered',true,'used_bytes',v_used,'quota_bytes',v_quota);
end;
$$;

create or replace function public.get_my_account_storage_usage()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
declare v_user uuid := auth.uid(); v_used bigint; v_reserved bigint; v_quota bigint;
begin
  if v_user is null then raise exception 'Sign in to view storage usage.'; end if;
  select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user;
  select coalesce(sum(reserved_bytes),0) into v_reserved from private.account_storage_reservations
    where user_id=v_user and status='reserved' and created_at > now()-interval '2 hours';
  v_quota := private.account_storage_quota_bytes(v_user);
  return jsonb_build_object('used_bytes',v_used,'reserved_bytes',v_reserved,'quota_bytes',v_quota,
    'available_bytes',greatest(0,v_quota-v_used-v_reserved));
end;
$$;

-- Backfill all existing post-media objects, including media and poster files.
insert into private.account_storage_objects(user_id,provider,bucket_id,object_key,bytes)
select
  coalesce(nullif(o.owner_id,'')::uuid, nullif(split_part(o.name,'/',1),'')::uuid),
  'supabase','post-media',o.name,
  greatest(0,coalesce(nullif(o.metadata->>'size','')::bigint,0))
from storage.objects o
where o.bucket_id='post-media'
  and coalesce(o.owner_id, split_part(o.name,'/',1)) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
on conflict(provider,bucket_id,object_key) do update
  set bytes=excluded.bytes, user_id=excluded.user_id, updated_at=now();

alter table private.account_storage_objects enable row level security;
alter table private.account_storage_reservations enable row level security;
revoke all on private.account_storage_objects from anon, authenticated;
revoke all on private.account_storage_reservations from anon, authenticated;
revoke all on function private.account_storage_quota_bytes(uuid) from public, anon, authenticated;
revoke all on function public.reserve_account_storage(text,text,text,bigint) from public, anon;
revoke all on function public.complete_account_storage_upload(text,text,text,bigint) from public, anon;
revoke all on function public.release_account_storage_reservation(text,text,text) from public, anon;
revoke all on function public.release_account_storage_object(text,text,text) from public, anon;
revoke all on function public.register_legacy_r2_storage_object(text,bigint) from public, anon;
revoke all on function public.get_my_account_storage_usage() from public, anon;
grant execute on function public.reserve_account_storage(text,text,text,bigint) to authenticated;
grant execute on function public.complete_account_storage_upload(text,text,text,bigint) to authenticated;
grant execute on function public.release_account_storage_reservation(text,text,text) to authenticated;
grant execute on function public.release_account_storage_object(text,text,text) to authenticated;
grant execute on function public.register_legacy_r2_storage_object(text,bigint) to authenticated;
grant execute on function public.get_my_account_storage_usage() to authenticated;

-- Signed Supabase uploads must have a matching, unexpired reservation.
create or replace function private.has_active_account_storage_reservation(p_user uuid, p_bucket text, p_key text)
returns boolean language sql stable security definer set search_path = pg_catalog
as $$
  select exists (
    select 1 from private.account_storage_reservations r
    where r.user_id=p_user and r.provider='supabase' and r.bucket_id=p_bucket
      and r.object_key=p_key and r.status='reserved'
      and r.created_at > now()-interval '2 hours'
  );
$$;
revoke all on function private.has_active_account_storage_reservation(uuid,text,text) from public, anon;
grant execute on function private.has_active_account_storage_reservation(uuid,text,text) to authenticated;
drop policy if exists post_media_insert on storage.objects;
create policy post_media_insert on storage.objects
for insert to authenticated
with check (
  bucket_id='post-media'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name)
);
