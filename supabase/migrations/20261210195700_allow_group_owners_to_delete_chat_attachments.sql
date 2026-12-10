drop policy if exists "Chat media delete own files" on storage.objects;
create policy "Chat media delete own files" on storage.objects for delete to authenticated
using(bucket_id='chat-media' and (
 (storage.foldername(name))[1]=(select auth.uid())::text
 or ((storage.foldername(name))[1]='groups'
   and (storage.foldername(name))[3]=(select auth.uid())::text
   and exists(select 1 from public.chat_group_members gm where gm.group_id::text=(storage.foldername(name))[2] and gm.user_id=(select auth.uid())))
));