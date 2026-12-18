-- Allow the existing R2 daily-upload quota to reserve channel media keys.
-- Preserve the existing plan limits and all other provider/path rules.
CREATE OR REPLACE FUNCTION public.reserve_daily_media_upload(p_object_key text, p_provider text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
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
  delete from private.daily_media_uploads
   where user_id=v_user and status='reserved' and created_at<=now()-interval '2 hours';

  v_limit := private.daily_media_upload_limit(v_user);
  select count(*)::integer into v_used from private.daily_media_uploads
   where user_id=v_user and upload_date=v_day
     and (status='completed' or (status='reserved' and created_at>now()-interval '2 hours'));

  if v_used>=v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media uploads per day.',v_limit;
  end if;

  insert into private.daily_media_uploads(user_id,upload_date,provider,object_key,status)
  values(v_user,v_day,p_provider,p_object_key,'reserved');

  return jsonb_build_object('reserved',true,'daily_limit',v_limit,'used_today',v_used+1);
end
$function$;
