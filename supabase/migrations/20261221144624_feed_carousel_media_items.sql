-- Return ordered per-slide media metadata through the stable Home feed RPC.
drop function if exists public.get_nexora_feed_session_page(uuid, integer, integer);
create function public.get_nexora_feed_session_page(
  p_session_id uuid,
  p_after_position integer default 0,
  p_limit integer default 40
)
returns table(
  id uuid,
  user_id uuid,
  caption text,
  media_url text,
  media_items jsonb,
  media_type character varying,
  audience text,
  tags text[],
  content_type text,
  aspect_ratio text,
  framing_aspect_ratio text,
  focal_x double precision,
  focal_y double precision,
  zoom double precision,
  dominant_color text,
  duration_seconds integer,
  thumbnail_url text,
  media_storage_provider text,
  media_storage_key text,
  thumbnail_storage_provider text,
  thumbnail_storage_key text,
  created_at timestamptz,
  like_count integer,
  share_count integer,
  repost_count integer,
  comment_count integer,
  view_count integer,
  pillar public.content_pillar,
  feed_score numeric,
  session_position integer,
  has_more boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception using errcode = 'P0001', message = 'Sign in to load your Home feed.';
  end if;

  if not exists (
    select 1
    from public.nexora_feed_sessions s
    where s.id = p_session_id
      and s.owner_id = v_user
      and s.expires_at > now()
  ) then
    raise exception using errcode = 'P0001',
      message = 'Feed session expired or unavailable. Refresh your Home feed.';
  end if;

  return query
  with eligible as materialized (
    select
      i.position,
      i.feed_score,
      p.*
    from public.nexora_feed_session_items i
    join public.user_media_posts p on p.id = i.post_id
    left join public.profiles profile on profile.id = p.user_id
    where i.session_id = p_session_id
      and i.owner_id = v_user
      and i.position > greatest(coalesce(p_after_position, 0), 0)
      -- Re-check visibility at read time. A post made private or an account
      -- made private after snapshot creation must not leak from the snapshot.
      and (
        p.user_id = v_user
        or (p.audience = 'public' and not coalesce(profile.private_profile, false))
      )
      -- Feedback may change while the session is open; respect it immediately.
      and not exists (
        select 1
        from public.user_media_post_not_interested ni
        where ni.post_id = p.id
          and ni.user_id = v_user
      )
  ),
  page as (
    select *
    from eligible
    order by position
    limit greatest(1, least(coalesce(p_limit, 40), 100))
  ),
  page_boundary as (
    select max(position) as last_position from page
  )
  select
    page.id,
    page.user_id,
    page.caption,
    page.media_url,
    page.media_items,
    page.media_type,
    page.audience,
    page.tags,
    page.content_type,
    page.aspect_ratio,
    page.framing_aspect_ratio,
    page.focal_x,
    page.focal_y,
    page.zoom,
    page.dominant_color,
    page.duration_seconds,
    page.thumbnail_url,
    page.media_storage_provider,
    page.media_storage_key,
    page.thumbnail_storage_provider,
    page.thumbnail_storage_key,
    page.created_at,
    page.like_count,
    page.share_count,
    page.repost_count,
    page.comment_count,
    page.view_count,
    page.pillar,
    page.feed_score,
    page.position,
    exists (
      select 1
      from eligible remaining
      where remaining.position > coalesce(
        page_boundary.last_position,
        greatest(coalesce(p_after_position, 0), 0)
      )
    ) as has_more
  from page
  cross join page_boundary
  order by page.position;
end;
$function$;
revoke all on function public.get_nexora_feed_session_page(uuid, integer, integer) from public, anon;
grant execute on function public.get_nexora_feed_session_page(uuid, integer, integer) to authenticated;
