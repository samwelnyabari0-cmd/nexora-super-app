alter table public.profile_highlights
  add column if not exists cover_post_id uuid references public.user_media_posts(id) on delete set null;

drop policy if exists "Owners create their highlights" on public.profile_highlights;
create policy "Owners create their highlights" on public.profile_highlights
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and (
      cover_post_id is null
      or exists (select 1 from public.user_media_posts p where p.id = cover_post_id and p.user_id = (select auth.uid()))
    )
  );
drop policy if exists "Owners update their highlights" on public.profile_highlights;
create policy "Owners update their highlights" on public.profile_highlights
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      cover_post_id is null
      or exists (select 1 from public.user_media_posts p where p.id = cover_post_id and p.user_id = (select auth.uid()))
    )
  );
