create schema if not exists private;

create table if not exists private.daily_media_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  upload_date date not null,
  provider text not null check (provider in ('r2','supabase')),
  object_key text not null,
  status text not null check (status in ('reserved','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (provider, object_key)
);

create index if not exists daily_media_uploads_user_day_idx
  on private.daily_media_uploads (user_id, upload_date, status);

alter table private.daily_media_uploads enable row level security;
revoke all on private.daily_media_uploads from public, anon, authenticated;

create or replace function private.daily_media_upload_limit(p_user_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_meta jsonb;
  v_tier text;
  v_expiry timestamptz;
begin
  select coalesce(raw_app_meta_data, '{}'::jsonb)
    into v_meta
    from auth.users
    where id = p_user_id;

  v_tier := coalesce(v_meta->>'account_tier', v_meta->>'account_type', 'personal');
  v_expiry := nullif(v_meta->>'subscription_expires_at', '')::timestamptz;

  if v_tier = 'creator' then return 7; end if;
  if v_tier in ('creator_pro', 'pro') and v_expiry > now() then return 15; end if;
  if v_tier in ('studio_vip', 'vip') and v_expiry > now() then return 30; end if;
  return 3;
end;
$$;

create or replace function public.reserve_daily_media_upload(p_object_key text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
begin
  if v_user_id is null then
    raise exception 'Sign in to upload media.';
  end if;
  if p_object_key is null
     or p_object_key not like v_user_id::text || '/posts/%'
     or position('..' in p_object_key) > 0 then
    raise exception 'Invalid media upload key.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_day::text, 0));
  v_limit := private.daily_media_upload_limit(v_user_id);

  select count(*)::integer into v_used
  from private.daily_media_uploads
  where user_id = v_user_id
    and upload_date = v_day
    and (status = 'completed' or (status = 'reserved' and created_at > now() - interval '2 hours'));

  if v_used >= v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media files per day.', v_limit;
  end if;

  insert into private.daily_media_uploads(user_id, upload_date, provider, object_key, status)
  values (v_user_id, v_day, 'r2', p_object_key, 'reserved');

  return jsonb_build_object('reserved', true, 'daily_limit', v_limit, 'used_today', v_used + 1);
end;
$$;

create or replace function public.complete_daily_media_upload(p_object_key text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_updated integer;
begin
  if v_user_id is null then raise exception 'Sign in to complete this upload.'; end if;

  update private.daily_media_uploads
     set status = 'completed', completed_at = now()
   where user_id = v_user_id
     and provider = 'r2'
     and object_key = p_object_key
     and status = 'reserved';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    if exists (
      select 1 from private.daily_media_uploads
      where user_id = v_user_id and provider = 'r2'
        and object_key = p_object_key and status = 'completed'
    ) then
      return jsonb_build_object('completed', true, 'already_completed', true);
    end if;
    raise exception 'Upload reservation expired or was not found. Please retry.';
  end if;

  return jsonb_build_object('completed', true);
end;
$$;

create or replace function public.release_daily_media_upload(p_object_key text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_deleted integer;
begin
  if v_user_id is null then raise exception 'Sign in to release this upload.'; end if;

  delete from private.daily_media_uploads
   where user_id = v_user_id
     and provider = 'r2'
     and object_key = p_object_key
     and status = 'reserved';

  get diagnostics v_deleted = row_count;
  return jsonb_build_object('released', v_deleted > 0);
end;
$$;

create or replace function private.enforce_supabase_daily_media_upload_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid;
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
begin
  if new.bucket_id <> 'post-media' or new.name like '%-poster.%' then return new; end if;

  v_user_id := coalesce(nullif(new.owner_id, '')::uuid, new.owner);
  if v_user_id is null then
    raise exception 'A signed-in owner is required for post media uploads.';
  end if;
  if new.name not like v_user_id::text || '/%' or position('..' in new.name) > 0 then
    raise exception 'Post media must be stored in the uploading user folder.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_day::text, 0));
  v_limit := private.daily_media_upload_limit(v_user_id);

  select count(*)::integer into v_used
  from private.daily_media_uploads
  where user_id = v_user_id
    and upload_date = v_day
    and (status = 'completed' or (status = 'reserved' and created_at > now() - interval '2 hours'));

  if v_used >= v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media files per day.', v_limit;
  end if;

  insert into private.daily_media_uploads(user_id, upload_date, provider, object_key, status, completed_at)
  values (v_user_id, v_day, 'supabase', new.name, 'completed', now());

  return new;
end;
$$;

drop trigger if exists enforce_daily_media_upload_limit on storage.objects;
create trigger enforce_daily_media_upload_limit
before insert on storage.objects
for each row execute function private.enforce_supabase_daily_media_upload_limit();

revoke all on function public.reserve_daily_media_upload(text) from public, anon;
revoke all on function public.complete_daily_media_upload(text) from public, anon;
revoke all on function public.release_daily_media_upload(text) from public, anon;
grant execute on function public.reserve_daily_media_upload(text) to authenticated;
grant execute on function public.complete_daily_media_upload(text) to authenticated;
grant execute on function public.release_daily_media_upload(text) to authenticated;
