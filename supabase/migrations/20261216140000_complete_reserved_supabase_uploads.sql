create or replace function private.enforce_supabase_daily_media_upload_limit()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_user_id uuid;
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
  v_has_reservation boolean := false;
begin
  if new.bucket_id <> 'post-media' or new.name like '%-poster.%' then
    return new;
  end if;

  v_user_id := coalesce(nullif(new.owner_id, '')::uuid, new.owner);
  if v_user_id is null then
    raise exception 'A signed-in owner is required for post media uploads.';
  end if;
  if new.name not like v_user_id::text || '/%' or position('..' in new.name) > 0 then
    raise exception 'Post media must be stored in the uploading user folder.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_day::text, 0));
  v_limit := private.daily_media_upload_limit(v_user_id);

  -- Complete the client's reservation instead of inserting a duplicate key.
  select exists (
    select 1
    from private.daily_media_uploads
    where user_id = v_user_id
      and upload_date = v_day
      and provider = 'supabase'
      and object_key = new.name
      and status = 'reserved'
      and created_at > now() - interval '2 hours'
  ) into v_has_reservation;

  if v_has_reservation then
    update private.daily_media_uploads
       set status = 'completed', completed_at = now()
     where user_id = v_user_id
       and upload_date = v_day
       and provider = 'supabase'
       and object_key = new.name
       and status = 'reserved';
    return new;
  end if;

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
$function$;
