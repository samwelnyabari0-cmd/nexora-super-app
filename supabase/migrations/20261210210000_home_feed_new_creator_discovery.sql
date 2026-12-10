-- Reserve a modest share of the organic Home feed for relevant creators
-- the viewer has neither watched nor followed. Candidate relevance and scores
-- still come from get_balanced_nexora_feed; discovery only controls placement.
-- One slot in each eight is reserved when enough eligible creators exist.
-- Discovery candidates are limited to each new creator's first post in the
-- ranked inventory; all remaining posts retain creator-round ordering.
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

  delete from public.nexora_feed_sessions
  where owner_id = v_user
    and expires_at <= now();

  insert into public.nexora_feed_sessions(owner_id, ranking_version)
  values (v_user, 'balanced_v1_creator_discovery')
  returning id into v_session_id;

  with ranked_candidates as materialized (
    select
      feed.id,
      feed.user_id,
      feed.caption,
      feed.tags,
      coalesce(feed.feed_score, 0) as feed_score,
      (batch.batch_index * 500 + feed.ordinality)::integer as original_position
    from generate_series(0, 9) as batch(batch_index)
    cross join lateral public.get_balanced_nexora_feed(
      500,
      batch.batch_index * 500
    ) with ordinality as feed
  ),
  creator_ordered as materialized (
    select
      candidate.id,
      candidate.user_id,
      candidate.caption,
      candidate.tags,
      candidate.feed_score,
      candidate.original_position,
      row_number() over (
        partition by candidate.user_id
        order by candidate.original_position
      ) as creator_round
    from ranked_candidates candidate
  ),
  discovery_candidates as materialized (
    select
      candidate.id,
      candidate.feed_score,
      candidate.original_position,
      coalesce(interest_match.match_count, 0)::integer as interest_match_count,
      row_number() over (
        order by coalesce(interest_match.match_count, 0) desc,
                 candidate.original_position, candidate.id
      ) as discovery_order
    from creator_ordered candidate
    left join lateral (
      select count(*)::integer as match_count
      from public.profiles viewer_profile
      cross join lateral unnest(coalesce(viewer_profile.interests, array[]::text[])) as interest(value)
      where viewer_profile.id = v_user
        and nullif(btrim(interest.value), '') is not null
        and (
          position(lower(btrim(interest.value)) in lower(coalesce(candidate.caption, ''))) > 0
          or exists (
            select 1
            from unnest(coalesce(candidate.tags, array[]::text[])) as candidate_tag(value)
            where position(lower(btrim(interest.value)) in lower(candidate_tag.value)) > 0
          )
        )
    ) interest_match on true
    where candidate.creator_round = 1
      and candidate.user_id <> v_user
      and exists (
        select 1
        from public.profiles discoverable_profile
        where discoverable_profile.id = candidate.user_id
          and discoverable_profile.discoverable = true
          and not coalesce(discoverable_profile.private_profile, false)
      )
      and not exists (
        select 1
        from public.follows followed
        where followed.follower_id = v_user
          and followed.following_id = candidate.user_id
      )
      and not exists (
        select 1
        from public.user_media_post_views viewed
        where viewed.viewer_id = v_user
          and viewed.creator_id = candidate.user_id
      )
      and not exists (
        select 1
        from public.user_media_post_watch_signals watched
        join public.user_media_posts watched_post
          on watched_post.id = watched.post_id
        where watched.user_id = v_user
          and watched_post.user_id = candidate.user_id
      )
  ),
  inventory_stats as materialized (
    select
      count(*)::integer as total_candidates,
      least(
        count(*)::integer,
        (select count(*)::integer from discovery_candidates),
        floor(count(*)::numeric / 8)::integer
      ) as discovery_count
    from creator_ordered
  ),
  selected_discovery as materialized (
    select
      discovery.id,
      discovery.feed_score,
      discovery.discovery_order
    from discovery_candidates discovery
    cross join inventory_stats stats
    where discovery.discovery_order <= stats.discovery_count
  ),
  organic_candidates as materialized (
    select
      candidate.id,
      candidate.feed_score,
      candidate.creator_round,
      candidate.original_position
    from creator_ordered candidate
    where not exists (
      select 1
      from selected_discovery discovery
      where discovery.id = candidate.id
    )
  ),
  organic_ordered as materialized (
    select
      candidate.id,
      candidate.feed_score,
      row_number() over (
        order by candidate.creator_round, candidate.original_position
      ) as organic_order
    from organic_candidates candidate
  ),
  slot_plan as (
    select
      slots.slot_number,
      (
        mod(slots.slot_number, 8) = 0
        and slots.slot_number / 8 <= stats.discovery_count
      ) as is_discovery_slot,
      case
        when mod(slots.slot_number, 8) = 0
          and slots.slot_number / 8 <= stats.discovery_count
          then slots.slot_number / 8
        else slots.slot_number
          - least((slots.slot_number - 1) / 8, stats.discovery_count)
      end as source_order
    from inventory_stats stats
    cross join lateral generate_series(1, stats.total_candidates) as slots(slot_number)
  ),
  ordered_items as (
    select
      slots.slot_number as position,
      case
        when slots.is_discovery_slot then discovery.id
        else organic.id
      end as post_id,
      case
        when slots.is_discovery_slot then discovery.feed_score
        else organic.feed_score
      end as feed_score
    from slot_plan slots
    left join selected_discovery discovery
      on slots.is_discovery_slot
     and discovery.discovery_order = slots.source_order
    left join organic_ordered organic
      on not slots.is_discovery_slot
     and organic.organic_order = slots.source_order
  )
  insert into public.nexora_feed_session_items(
    session_id, owner_id, post_id, position, feed_score
  )
  select
    v_session_id,
    v_user,
    items.post_id,
    items.position,
    items.feed_score
  from ordered_items items
  where items.post_id is not null
  order by items.position;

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
