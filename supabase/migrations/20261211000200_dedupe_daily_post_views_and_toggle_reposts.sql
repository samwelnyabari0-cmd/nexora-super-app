-- Count one qualified view per signed-in viewer per post per UTC day.
-- Older versions counted every player callback, inflating counts on replays
-- and when a screen mounted more than once.
with duplicate_rows as (
  delete from public.user_media_post_views a
  using public.user_media_post_views b
  where a.post_id = b.post_id
    and a.viewer_id = b.viewer_id
    and a.viewed_on = b.viewed_on
    and a.ctid > b.ctid
  returning a.post_id
), duplicate_counts as (
  select post_id, count(*)::integer as removed_count
  from duplicate_rows
  group by post_id
)
update public.user_media_posts p
set view_count = greatest(0, coalesce(p.view_count, 0) - duplicate_counts.removed_count)
from duplicate_counts
where p.id = duplicate_counts.post_id;

drop index if exists public.user_media_post_views_playback_id_key;
create unique index if not exists user_media_post_views_unique_daily
  on public.user_media_post_views (post_id, viewer_id, viewed_on)
  where viewer_id is not null;

create or replace function public.increment_post_views(target_post_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_viewer uuid := auth.uid();
  post_owner uuid;
  post_audience text;
  owner_is_private boolean;
  resulting_count integer;
  inserted_view_id uuid;
begin
  if current_viewer is null then raise exception 'Authentication required'; end if;

  select p.user_id, p.audience, coalesce(pr.private_profile, false)
    into post_owner, post_audience, owner_is_private
  from public.user_media_posts p
  left join public.profiles pr on pr.id = p.user_id
  where p.id = target_post_id;

  if post_owner is null then raise exception 'Post not found'; end if;

  if post_owner = current_viewer then
    select coalesce(view_count, 0) into resulting_count
    from public.user_media_posts where id = target_post_id;
    return coalesce(resulting_count, 0);
  end if;

  if post_audience = 'private'
    or (post_audience = 'subscribers' and not public.is_active_creator_subscriber(post_owner))
    or (owner_is_private and not exists (
      select 1 from public.follows f
      where f.follower_id = current_viewer and f.following_id = post_owner
    ))
  then raise exception 'Not authorized to record a view for this content'; end if;

  insert into public.user_media_post_views (post_id, creator_id, viewer_id, viewed_on)
  values (target_post_id, post_owner, current_viewer, timezone('utc', now())::date)
  on conflict (post_id, viewer_id, viewed_on) where viewer_id is not null
  do nothing
  returning id into inserted_view_id;

  if inserted_view_id is not null then
    update public.user_media_posts
    set view_count = coalesce(view_count, 0) + 1
    where id = target_post_id
    returning view_count into resulting_count;
  else
    select coalesce(view_count, 0) into resulting_count
    from public.user_media_posts where id = target_post_id;
  end if;

  return coalesce(resulting_count, 0);
end;
$function$;

revoke all on function public.increment_post_views(uuid) from public, anon;
grant execute on function public.increment_post_views(uuid) to authenticated;
