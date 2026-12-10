create or replace function public.reserve_account_storage(p_provider text,p_bucket_id text,p_object_key text,p_bytes bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare v_user uuid:=auth.uid(); v_used bigint; v_reserved bigint; v_quota bigint; v_owned boolean;
begin
 if v_user is null then raise exception 'Sign in to upload media.'; end if;
 if p_provider<>'supabase' or p_bucket_id not in ('post-media','chat-media','academy-videos','academy-resources') or p_bytes is null or p_bytes<=0 or p_object_key is null or position('..' in p_object_key)>0 then raise exception 'Invalid storage reservation.'; end if;
 v_owned:=case when p_bucket_id in ('post-media','academy-videos','academy-resources') then split_part(p_object_key,'/',1)=v_user::text
   when p_bucket_id='chat-media' then split_part(p_object_key,'/',1)=v_user::text or (split_part(p_object_key,'/',1)='groups' and split_part(p_object_key,'/',3)=v_user::text) else false end;
 if not v_owned then raise exception 'You can only reserve storage for your own files.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user::text||':storage',0));
 delete from private.account_storage_reservations where user_id=v_user and status='reserved' and created_at<=now()-interval '2 hours';
 if exists(select 1 from private.account_storage_objects where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key) then raise exception 'This media object is already counted in your storage.'; end if;
 if exists(select 1 from private.account_storage_reservations where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key and status='reserved') then raise exception 'This media upload already has an active storage reservation.'; end if;
 select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user;
 select coalesce(sum(reserved_bytes),0) into v_reserved from private.account_storage_reservations where user_id=v_user and status='reserved' and created_at>now()-interval '2 hours';
 v_quota:=private.account_storage_quota_bytes(v_user);
 if v_used+v_reserved+p_bytes>v_quota then raise exception 'Storage limit reached. You are using % bytes of % bytes. Delete media or upgrade your plan.',v_used+v_reserved,v_quota; end if;
 insert into private.account_storage_reservations(user_id,provider,bucket_id,object_key,reserved_bytes) values(v_user,p_provider,p_bucket_id,p_object_key,p_bytes);
 return jsonb_build_object('reserved',true,'used_bytes',v_used,'reserved_bytes',v_reserved+p_bytes,'quota_bytes',v_quota);
end $$;

create or replace function public.complete_account_storage_upload(p_provider text,p_bucket_id text,p_object_key text,p_actual_bytes bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare v_user uuid:=auth.uid(); v_expected bigint; v_used bigint; v_quota bigint;
begin
 if v_user is null then raise exception 'Sign in to complete this upload.'; end if;
 if p_provider<>'supabase' or p_bucket_id not in ('post-media','chat-media','academy-videos','academy-resources') or p_actual_bytes is null or p_actual_bytes<=0 then raise exception 'Invalid uploaded media size.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user::text||':storage',0));
 select reserved_bytes into v_expected from private.account_storage_reservations where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key and status='reserved' for update;
 if v_expected is null then
  if exists(select 1 from private.account_storage_objects where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key) then return jsonb_build_object('completed',true,'already_counted',true); end if;
  raise exception 'Storage reservation expired or was not found. Please retry.';
 end if;
 if p_actual_bytes>v_expected then raise exception 'Uploaded file exceeded its reserved size.'; end if;
 insert into private.account_storage_objects(user_id,provider,bucket_id,object_key,bytes) values(v_user,p_provider,p_bucket_id,p_object_key,p_actual_bytes)
 on conflict(provider,bucket_id,object_key) do update set bytes=excluded.bytes,updated_at=now() where private.account_storage_objects.user_id=excluded.user_id;
 update private.account_storage_reservations set status='completed',completed_at=now(),reserved_bytes=0 where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key;
 select coalesce(sum(bytes),0) into v_used from private.account_storage_objects where user_id=v_user; v_quota:=private.account_storage_quota_bytes(v_user);
 return jsonb_build_object('completed',true,'used_bytes',v_used,'quota_bytes',v_quota);
end $$;

create or replace function private.has_active_account_storage_reservation(p_user uuid,p_bucket text,p_key text)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from private.account_storage_reservations r where r.user_id=p_user and r.provider='supabase' and r.bucket_id=p_bucket and r.object_key=p_key and r.status='reserved' and r.created_at>now()-interval '2 hours');
$$;

insert into private.account_storage_objects(user_id,provider,bucket_id,object_key,bytes)
select owner.id,'supabase',o.bucket_id,o.name,greatest(0,coalesce(nullif(o.metadata->>'size','')::bigint,0))
from storage.objects o
cross join lateral (
 select u.id from auth.users u
 where u.id::text=coalesce(
   case when o.owner_id ~* '^[0-9a-f-]{36}$' then o.owner_id end,
   case when split_part(o.name,'/',1) ~* '^[0-9a-f-]{36}$' then split_part(o.name,'/',1) end,
   case when o.bucket_id='chat-media' and split_part(o.name,'/',3) ~* '^[0-9a-f-]{36}$' then split_part(o.name,'/',3) end
 )
 limit 1
) owner
where o.bucket_id in ('chat-media','academy-videos','academy-resources')
on conflict(provider,bucket_id,object_key) do update set bytes=excluded.bytes,user_id=excluded.user_id,updated_at=now();

drop policy if exists "Chat media upload own folder" on storage.objects;
create policy "Chat media upload own folder" on storage.objects for insert to authenticated
with check(bucket_id='chat-media' and (
 ((storage.foldername(name))[1]=(select auth.uid())::text)
 or ((storage.foldername(name))[1]='groups' and exists(select 1 from public.chat_group_members gm where gm.group_id::text=(storage.foldername(name))[2] and gm.user_id=(select auth.uid())))
) and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name));

drop policy if exists academy_video_upload_own_course on storage.objects;
create policy academy_video_upload_own_course on storage.objects for insert to authenticated
with check(bucket_id='academy-videos' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.edu_courses c where c.id::text=(storage.foldername(name))[2] and c.instructor_id=(select auth.uid()))
 and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name));

drop policy if exists academy_resource_upload_own_course on storage.objects;
create policy academy_resource_upload_own_course on storage.objects for insert to authenticated
with check(bucket_id='academy-resources' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.edu_courses c where c.id::text=(storage.foldername(name))[2] and c.instructor_id=(select auth.uid()))
 and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name));

drop policy if exists "Chat group members view group media" on storage.objects;
create policy "Chat group members view group media" on storage.objects for select to authenticated
using(bucket_id='chat-media' and (storage.foldername(name))[1]='groups'
 and exists(select 1 from public.chat_group_members gm where gm.group_id::text=(storage.foldername(name))[2] and gm.user_id=(select auth.uid())));

revoke all on function public.reserve_account_storage(text,text,text,bigint) from public,anon;
revoke all on function public.complete_account_storage_upload(text,text,text,bigint) from public,anon;
revoke all on function private.has_active_account_storage_reservation(uuid,text,text) from public,anon;
grant execute on function public.reserve_account_storage(text,text,text,bigint) to authenticated;
grant execute on function public.complete_account_storage_upload(text,text,text,bigint) to authenticated;
grant execute on function private.has_active_account_storage_reservation(uuid,text,text) to authenticated;
