-- Apply the same per-day upload counter to Supabase post-media objects as R2.
create or replace function public.reserve_daily_media_upload(p_object_key text, p_provider text)
returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
begin
  if v_user_id is null then raise exception 'Sign in to upload media.'; end if;
  if p_provider not in ('r2','supabase')
     or p_object_key is null
     or p_object_key not like v_user_id::text || '/posts/%'
     or position('..' in p_object_key) > 0 then
    raise exception 'Invalid media upload key.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_day::text, 0));
  v_limit := private.daily_media_upload_limit(v_user_id);
  select count(*)::integer into v_used
  from private.daily_media_uploads
  where user_id=v_user_id and upload_date=v_day
    and (status='completed' or (status='reserved' and created_at > now()-interval '2 hours'));
  if v_used >= v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media files per day.',v_limit;
  end if;
  insert into private.daily_media_uploads(user_id,upload_date,provider,object_key,status)
  values(v_user_id,v_day,p_provider,p_object_key,'reserved');
  return jsonb_build_object('reserved',true,'daily_limit',v_limit,'used_today',v_used+1);
end;
$$;

create or replace function public.reserve_daily_media_upload(p_object_key text)
returns jsonb language sql security definer set search_path = pg_catalog
as $$ select public.reserve_daily_media_upload(p_object_key,'r2'); $$;

create or replace function public.complete_daily_media_upload(p_object_key text, p_provider text)
returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user_id uuid := auth.uid(); v_updated integer;
begin
  if v_user_id is null then raise exception 'Sign in to complete this upload.'; end if;
  update private.daily_media_uploads set status='completed',completed_at=now()
   where user_id=v_user_id and provider=p_provider and object_key=p_object_key and status='reserved';
  get diagnostics v_updated=row_count;
  if v_updated=0 then
    if exists(select 1 from private.daily_media_uploads where user_id=v_user_id and provider=p_provider and object_key=p_object_key and status='completed') then
      return jsonb_build_object('completed',true,'already_completed',true);
    end if;
    raise exception 'Upload reservation expired or was not found. Please retry.';
  end if;
  return jsonb_build_object('completed',true);
end;
$$;

create or replace function public.complete_daily_media_upload(p_object_key text)
returns jsonb language sql security definer set search_path = pg_catalog
as $$ select public.complete_daily_media_upload(p_object_key,'r2'); $$;

create or replace function public.release_daily_media_upload(p_object_key text, p_provider text)
returns jsonb language plpgsql security definer set search_path = pg_catalog
as $$
declare v_user_id uuid := auth.uid(); v_deleted integer;
begin
  if v_user_id is null then raise exception 'Sign in to release this upload.'; end if;
  delete from private.daily_media_uploads
   where user_id=v_user_id and provider=p_provider and object_key=p_object_key and status='reserved';
  get diagnostics v_deleted=row_count;
  return jsonb_build_object('released',v_deleted>0);
end;
$$;

create or replace function public.release_daily_media_upload(p_object_key text)
returns jsonb language sql security definer set search_path = pg_catalog
as $$ select public.release_daily_media_upload(p_object_key,'r2'); $$;

revoke all on function public.reserve_daily_media_upload(text,text) from public,anon;
revoke all on function public.complete_daily_media_upload(text,text) from public,anon;
revoke all on function public.release_daily_media_upload(text,text) from public,anon;
grant execute on function public.reserve_daily_media_upload(text,text) to authenticated;
grant execute on function public.complete_daily_media_upload(text,text) to authenticated;
grant execute on function public.release_daily_media_upload(text,text) to authenticated;
