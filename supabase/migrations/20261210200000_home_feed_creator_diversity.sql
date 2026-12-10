-- Interleave creators across the complete organic Home-feed snapshot.
-- The ranker still decides each creator's best posts; this only changes the
-- snapshot sequence so every creator's first eligible post is considered
-- before any creator's second post, and so on. Sparse inventories naturally
-- relax the rule as creator rounds become shorter.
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
  values (v_user, 'balanced_v1_creator_diversity')
  returning id into v_session_id;

  -- Fetch up to 5,000 candidates from the existing organic ranker in one
  -- statement. Compute each creator's ordinal within that ranked inventory,
  -- then emit round 1 for all creators, round 2 for all creators, etc.
  -- This is global across content pillars and does not change feed_score.
  with ranked_candidates as materialized (
    select
      feed.id,
      feed.user_id,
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
      id,
      feed_score,
      original_position,
      row_number() over (
        partition by user_id
        order by original_position
      ) as creator_round
    from ranked_candidates
  )
  insert into public.nexora_feed_session_items(
    session_id, owner_id, post_id, position, feed_score
  )
  select
    v_session_id,
    v_user,
    id,
    row_number() over (
      order by creator_round, original_position
    )::integer,
    feed_score
  from creator_ordered
  order by creator_round, original_position;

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
