-- Keep the original reserved byte amount for audit history; completed rows are excluded from reserved totals.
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
  update private.account_storage_reservations set status='completed', completed_at=now()
   where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key;
  select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user;
  v_quota := private.account_storage_quota_bytes(v_user);
  return jsonb_build_object('completed',true,'used_bytes',v_used,'quota_bytes',v_quota);
end;
$$;
revoke all on function public.complete_account_storage_upload(text,text,text,bigint) from public, anon;
grant execute on function public.complete_account_storage_upload(text,text,text,bigint) to authenticated;
