-- Snapshot the personalized Home-feed order for a viewer so later pages
-- cannot shift when ranking signals or newly published posts change.
create table if not exists public.nexora_feed_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  ranking_version text not null default 'balanced_v1',
  item_count integer not null default 0 check (item_count >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours')
);

create index if not exists nexora_feed_sessions_owner_expiry_idx
  on public.nexora_feed_sessions(owner_id, expires_at desc);

create table if not exists public.nexora_feed_session_items (
  session_id uuid not null references public.nexora_feed_sessions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.user_media_posts(id) on delete cascade,
  position integer not null check (position > 0),
  feed_score numeric not null default 0,
  created_at timestamptz not null default now(),
  primary key (session_id, position),
  unique (session_id, post_id)
);

create index if not exists nexora_feed_session_items_owner_position_idx
  on public.nexora_feed_session_items(owner_id, session_id, position);

alter table public.nexora_feed_sessions enable row level security;
alter table public.nexora_feed_session_items enable row level security;

drop policy if exists nexora_feed_sessions_owner_read on public.nexora_feed_sessions;
create policy nexora_feed_sessions_owner_read
  on public.nexora_feed_sessions
  for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists nexora_feed_session_items_owner_read on public.nexora_feed_session_items;
create policy nexora_feed_session_items_owner_read
  on public.nexora_feed_session_items
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Session internals are accessible only through the guarded RPCs below.
revoke all on public.nexora_feed_sessions from public, anon, authenticated;
revoke all on public.nexora_feed_session_items from public, anon, authenticated;
grant all on public.nexora_feed_sessions to service_role;
grant all on public.nexora_feed_session_items to service_role;

create or replace function public.create_nexora_feed_session()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_session_id uuid;
begin
  if v_user is null then
    raise exception using errcode = 'P0001', message = 'Sign in to load your Home feed.';
  end if;

  -- Remove this viewer's expired snapshots before allocating a fresh one.
  delete from public.nexora_feed_sessions
  where owner_id = v_user
    and expires_at <= now();

  insert into public.nexora_feed_sessions(owner_id, ranking_version)
  values (v_user, 'balanced_v1')
  returning id into v_session_id;

  -- Capture up to 5,000 ranked candidates in one SQL statement. Each batch
  -- uses the existing balanced-feed RPC, so all batches share this statement's
  -- database snapshot and retain its exact pillar/interleaving order.
  insert into public.nexora_feed_session_items(
    session_id, owner_id, post_id, position, feed_score
  )
  select
    v_session_id,
    v_user,
    feed.id,
    (batch.batch_index * 500 + feed.ordinality)::integer,
    coalesce(feed.feed_score, 0)
  from generate_series(0, 9) as batch(batch_index)
  cross join lateral public.get_balanced_nexora_feed(
    500,
    batch.batch_index * 500
  ) with ordinality as feed
  order by batch.batch_index, feed.ordinality;

  update public.nexora_feed_sessions
  set item_count = (
    select count(*)::integer
    from public.nexora_feed_session_items
    where session_id = v_session_id
  )
  where id = v_session_id;

  return v_session_id;
end;
$function$;

revoke all on function public.create_nexora_feed_session() from public, anon;
grant execute on function public.create_nexora_feed_session() to authenticated;

create or replace function public.get_nexora_feed_session_page(
  p_session_id uuid,
  p_after_position integer default 0,
  p_limit integer default 40
)
returns table(
  id uuid,
  user_id uuid,
  caption text,
  media_url text,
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

revoke all on function public.get_nexora_feed_session_page(uuid, integer, integer)
  from public, anon;
grant execute on function public.get_nexora_feed_session_page(uuid, integer, integer)
  to authenticated;
