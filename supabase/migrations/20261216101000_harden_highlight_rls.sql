-- Keep the SECURITY DEFINER visibility helper outside PostgREST's exposed public schema.
create schema if not exists private;

create or replace function private.can_view_profile_highlights(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $can_view$
  select exists (
    select 1 from public.profiles p
    where p.id = p_owner_id
      and (
        coalesce(p.private_profile, false) = false
        or p.id = auth.uid()
        or exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid() and f.following_id = p.id
        )
      )
  );
$can_view$;
revoke all on function private.can_view_profile_highlights(uuid) from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.can_view_profile_highlights(uuid) to anon, authenticated;

drop policy if exists "Highlights are publicly readable" on public.profile_highlights;
create policy "Highlights are publicly readable" on public.profile_highlights
  for select to anon, authenticated using (private.can_view_profile_highlights(user_id));
drop policy if exists "Owners manage their highlights" on public.profile_highlights;
create policy "Owners create their highlights" on public.profile_highlights
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Owners update their highlights" on public.profile_highlights
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Owners delete their highlights" on public.profile_highlights
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Highlight items follow parent visibility" on public.highlight_items;
create policy "Highlight items follow parent visibility" on public.highlight_items
  for select to anon, authenticated using (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and private.can_view_profile_highlights(h.user_id))
  );
drop policy if exists "Owners manage highlight items" on public.highlight_items;
create policy "Owners create highlight items" on public.highlight_items
  for insert to authenticated with check (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and (post_id is null or exists (select 1 from public.user_media_posts p where p.id = post_id and p.user_id = (select auth.uid())))
  );
create policy "Owners update highlight items" on public.highlight_items
  for update to authenticated
  using (exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and (post_id is null or exists (select 1 from public.user_media_posts p where p.id = post_id and p.user_id = (select auth.uid())))
  );
create policy "Owners delete highlight items" on public.highlight_items
  for delete to authenticated using (
    exists (select 1 from public.profile_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
  );

drop function if exists public.can_view_profile_highlights(uuid);
