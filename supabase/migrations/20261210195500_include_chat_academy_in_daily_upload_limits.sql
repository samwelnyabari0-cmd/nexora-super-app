create or replace function public.reserve_daily_media_upload(p_object_key text,p_provider text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare v_user uuid:=auth.uid(); v_day date:=(now() at time zone 'utc')::date; v_limit integer; v_used integer; v_valid boolean:=false;
begin
 if v_user is null then raise exception 'Sign in to upload media.'; end if;
 v_valid:=case
  when p_provider in ('r2','supabase') then p_object_key like v_user::text||'/posts/%'
  when p_provider in ('chat-media','academy-videos','academy-resources') and p_provider<>'chat-media' then p_object_key like v_user::text||'/%'
  when p_provider='chat-media' then p_object_key like v_user::text||'/%' or (split_part(p_object_key,'/',1)='groups' and split_part(p_object_key,'/',3)=v_user::text)
  else false end;
 if not v_valid or p_object_key is null or position('..' in p_object_key)>0 then raise exception 'Invalid daily upload reservation.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_user::text||':'||v_day::text,0));
 delete from private.daily_media_uploads where user_id=v_user and status='reserved' and created_at<=now()-interval '2 hours';
 v_limit:=private.daily_media_upload_limit(v_user);
 select count(*)::integer into v_used from private.daily_media_uploads
  where user_id=v_user and upload_date=v_day and (status='completed' or (status='reserved' and created_at>now()-interval '2 hours'));
 if v_used>=v_limit then raise exception 'Daily upload limit reached. Your plan allows % media uploads per day.',v_limit; end if;
 insert into private.daily_media_uploads(user_id,upload_date,provider,object_key,status)
 values(v_user,v_day,p_provider,p_object_key,'reserved');
 return jsonb_build_object('reserved',true,'daily_limit',v_limit,'used_today',v_used+1);
end $$;

create or replace function public.complete_daily_media_upload(p_object_key text,p_provider text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare v_user uuid:=auth.uid(); v_updated integer;
begin
 if v_user is null then raise exception 'Sign in to complete this upload.'; end if;
 update private.daily_media_uploads set status='completed',completed_at=now()
 where user_id=v_user and provider=p_provider and object_key=p_object_key and status='reserved';
 get diagnostics v_updated=row_count;
 if v_updated=0 then
  if exists(select 1 from private.daily_media_uploads where user_id=v_user and provider=p_provider and object_key=p_object_key and status='completed') then return jsonb_build_object('completed',true,'already_completed',true); end if;
  raise exception 'Daily upload reservation expired or was not found. Please retry.';
 end if;
 return jsonb_build_object('completed',true);
end $$;

create or replace function public.release_daily_media_upload(p_object_key text,p_provider text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare v_user uuid:=auth.uid(); v_deleted integer;
begin
 if v_user is null then raise exception 'Sign in to release this upload.'; end if;
 delete from private.daily_media_uploads where user_id=v_user and provider=p_provider and object_key=p_object_key and status='reserved';
 get diagnostics v_deleted=row_count;
 return jsonb_build_object('released',v_deleted>0);
end $$;

create or replace function private.has_active_daily_media_upload(p_user uuid,p_provider text,p_key text)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from private.daily_media_uploads d where d.user_id=p_user and d.provider=p_provider and d.object_key=p_key and d.status='reserved' and d.created_at>now()-interval '2 hours');
$$;

drop policy if exists post_media_insert on storage.objects;
create policy post_media_insert on storage.objects for insert to authenticated
with check(bucket_id='post-media'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name)
 and private.has_active_daily_media_upload((select auth.uid()),'supabase',name));

drop policy if exists "Chat media upload own folder" on storage.objects;
create policy "Chat media upload own folder" on storage.objects for insert to authenticated
with check(bucket_id='chat-media' and (
 ((storage.foldername(name))[1]=(select auth.uid())::text)
 or ((storage.foldername(name))[1]='groups' and exists(select 1 from public.chat_group_members gm where gm.group_id::text=(storage.foldername(name))[2] and gm.user_id=(select auth.uid())))
) and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name)
 and private.has_active_daily_media_upload((select auth.uid()),'chat-media',name));

drop policy if exists academy_video_upload_own_course on storage.objects;
create policy academy_video_upload_own_course on storage.objects for insert to authenticated
with check(bucket_id='academy-videos' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.edu_courses c where c.id::text=(storage.foldername(name))[2] and c.instructor_id=(select auth.uid()))
 and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name)
 and private.has_active_daily_media_upload((select auth.uid()),'academy-videos',name));

drop policy if exists academy_resource_upload_own_course on storage.objects;
create policy academy_resource_upload_own_course on storage.objects for insert to authenticated
with check(bucket_id='academy-resources' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.edu_courses c where c.id::text=(storage.foldername(name))[2] and c.instructor_id=(select auth.uid()))
 and private.has_active_account_storage_reservation((select auth.uid()),bucket_id,name)
 and private.has_active_daily_media_upload((select auth.uid()),'academy-resources',name));

revoke all on function public.reserve_daily_media_upload(text,text) from public,anon;
revoke all on function public.complete_daily_media_upload(text,text) from public,anon;
revoke all on function public.release_daily_media_upload(text,text) from public,anon;
revoke all on function private.has_active_daily_media_upload(uuid,text,text) from public,anon;
grant execute on function public.reserve_daily_media_upload(text,text) to authenticated;
grant execute on function public.complete_daily_media_upload(text,text) to authenticated;
grant execute on function public.release_daily_media_upload(text,text) to authenticated;
grant execute on function private.has_active_daily_media_upload(uuid,text,text) to authenticated;
