-- Expired reservations must not permanently block retries for the same object key.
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
  delete from private.account_storage_reservations
   where user_id=v_user and status='reserved'
     and created_at <= now() - interval '2 hours';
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
revoke all on function public.reserve_account_storage(text,text,text,bigint) from public, anon;
grant execute on function public.reserve_account_storage(text,text,text,bigint) to authenticated;
