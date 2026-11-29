-- Allow authenticated platform administrators to review private support screenshots.
drop policy if exists "Platform admins read support attachments" on storage.objects;
create policy "Platform admins read support attachments"
on storage.objects for select to authenticated
using (
  bucket_id = 'support-attachments'
  and public.my_is_platform_admin()
);
