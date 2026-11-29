-- Optional diagnostics and private screenshot attachments for Help & Support.
alter table public.support_tickets
  add column if not exists diagnostics jsonb,
  add column if not exists attachments text[] not null default '{}';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments',
  'support-attachments',
  false,
  8388608,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 8388608,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Users upload their own support attachments" on storage.objects;
create policy "Users upload their own support attachments"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'support-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users read their own support attachments" on storage.objects;
create policy "Users read their own support attachments"
on storage.objects for select to authenticated
using (
  bucket_id = 'support-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users delete their own support attachments" on storage.objects;
create policy "Users delete their own support attachments"
on storage.objects for delete to authenticated
using (
  bucket_id = 'support-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);
