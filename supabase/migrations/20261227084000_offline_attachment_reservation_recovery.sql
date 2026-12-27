-- Make quota reservation retries safe when a storage upload succeeds but the
-- client loses the response or crashes before completing accounting.
create or replace function public.reserve_account_storage(
  p_provider text, p_bucket_id text, p_object_key text, p_bytes bigint
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user uuid := auth.uid();
  v_used bigint;
  v_reserved bigint;
  v_quota bigint;
  v_existing_reserved bigint;
  v_owned boolean := false;
begin
  if v_user is null then raise exception 'Sign in to upload media.'; end if;
  if p_provider is null or p_provider not in ('supabase','r2') then
    raise exception 'Unsupported storage provider.';
  end if;
  if p_bytes is null or p_bytes <= 0 then
    raise exception 'Invalid storage reservation size. Please choose a non-empty file.';
  end if;
  if p_object_key is null or btrim(p_object_key) = '' or position('..' in p_object_key) > 0 then
    raise exception 'Invalid storage object key.';
  end if;

  if p_provider = 'supabase' then
    if p_bucket_id not in ('post-media','chat-media','academy-videos','academy-resources','story-media','creator-drafts') then
      raise exception 'Unsupported Supabase storage bucket.';
    end if;
    v_owned := case
      when p_bucket_id in ('post-media','academy-videos','academy-resources','story-media','creator-drafts')
        then split_part(p_object_key,'/',1) = v_user::text
      when p_bucket_id = 'chat-media'
        then split_part(p_object_key,'/',1) = v_user::text
          or (split_part(p_object_key,'/',1) = 'groups' and split_part(p_object_key,'/',3) = v_user::text)
      else false
    end;
  else
    if p_bucket_id <> 'nexora-media' then raise exception 'Unsupported R2 storage bucket.'; end if;
    v_owned := split_part(p_object_key,'/',1) = v_user::text;
  end if;
  if not v_owned then raise exception 'You can only reserve storage for your own files.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':storage',0));
  delete from private.account_storage_reservations
   where user_id=v_user and status='reserved' and created_at <= now() - interval '2 hours';

  if exists (
    select 1 from private.account_storage_objects
     where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key
  ) then
    return jsonb_build_object('reserved',false,'already_counted',true);
  end if;

  select reserved_bytes into v_existing_reserved
    from private.account_storage_reservations
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id
     and object_key=p_object_key and status='reserved'
   for update;
  if v_existing_reserved is not null then
    return jsonb_build_object('reserved',false,'already_reserved',true,'reserved_bytes',v_existing_reserved);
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
  values(v_user,p_provider,p_bucket_id,p_object_key,p_bytes);
  return jsonb_build_object('reserved',true,'used_bytes',v_used,'reserved_bytes',v_reserved+p_bytes,'quota_bytes',v_quota);
end;
$$;

create or replace function public.reserve_daily_media_upload(p_object_key text, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
  v_valid boolean := false;
begin
  if v_user is null then raise exception 'Sign in to upload media.'; end if;

  v_valid := case
    when p_provider in ('r2','supabase') then
      p_object_key like v_user::text || '/posts/%'
      or (p_provider = 'r2' and p_object_key like v_user::text || '/channels/%')
      or (p_provider = 'supabase' and p_object_key like v_user::text || '/stories/%')
    when p_provider in ('chat-media','academy-videos','academy-resources') and p_provider <> 'chat-media'
      then p_object_key like v_user::text || '/%'
    when p_provider = 'chat-media'
      then p_object_key like v_user::text || '/%'
        or (split_part(p_object_key,'/',1)='groups' and split_part(p_object_key,'/',3)=v_user::text)
    else false
  end;
  if not v_valid or p_object_key is null or position('..' in p_object_key)>0 then
    raise exception 'Invalid daily upload reservation.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || v_day::text,0));
  -- Keep reserved object keys as durable idempotency records. Old reservations
  -- are excluded from the daily count below, but must remain completable after
  -- a device is offline for longer than two hours.

  if exists (
    select 1 from private.daily_media_uploads
     where user_id=v_user and provider=p_provider and object_key=p_object_key and status='completed'
  ) then
    return jsonb_build_object('reserved',false,'already_completed',true);
  end if;
  if exists (
    select 1 from private.daily_media_uploads
     where user_id=v_user and provider=p_provider and object_key=p_object_key and status='reserved'
  ) then
    return jsonb_build_object('reserved',false,'already_reserved',true);
  end if;

  v_limit := private.daily_media_upload_limit(v_user);
  select count(*)::integer into v_used
    from private.daily_media_uploads
   where user_id=v_user and upload_date=v_day
     and (status='completed' or (status='reserved' and created_at>now()-interval '2 hours'));
  if v_used>=v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media uploads per day.',v_limit;
  end if;

  insert into private.daily_media_uploads(user_id,upload_date,provider,object_key,status)
  values(v_user,v_day,p_provider,p_object_key,'reserved');
  return jsonb_build_object('reserved',true,'daily_limit',v_limit,'used_today',v_used+1);
end;
$$;

revoke all on function public.reserve_account_storage(text,text,text,bigint) from public, anon;
revoke all on function public.reserve_daily_media_upload(text,text) from public, anon;
grant execute on function public.reserve_account_storage(text,text,text,bigint) to authenticated;
grant execute on function public.reserve_daily_media_upload(text,text) to authenticated;
