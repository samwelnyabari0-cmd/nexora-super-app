alter table public.user_media_posts
  add column if not exists is_pinned boolean not null default false,
  add column if not exists hide_likes boolean not null default false,
  add column if not exists hide_shares boolean not null default false,
  add column if not exists comments_disabled boolean not null default false,
  add column if not exists downloads_disabled boolean not null default false,
  add column if not exists is_archived boolean not null default false,
  add column if not exists partnership_label_enabled boolean not null default false;

create index if not exists user_media_posts_owner_pinned_created_idx
  on public.user_media_posts (user_id, is_pinned desc, created_at desc)
  where is_archived = false;

drop policy if exists "Owners can update their media posts" on public.user_media_posts;
create policy "Owners can update their media posts"
  on public.user_media_posts
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
