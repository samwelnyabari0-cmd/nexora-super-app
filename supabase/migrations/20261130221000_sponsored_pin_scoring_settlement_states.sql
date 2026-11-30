-- Keep Sponsored Pin scores and the leaderboard available during the
-- settlement window and after completed settlement.
create or replace function public.refresh_sponsored_pin_campaign_scores_internal(
  p_campaign_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
begin
  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id
  for update;

  if not found or v_campaign.campaign_type <> 'sponsored_pin'
    or v_campaign.status not in ('active','ended_settling','completed') then
    return;
  end if;

  with metric_counts as (
    select
      participant.id as participant_id,
      participant.joined_at,
      count(event_row.id) filter (
        where event_row.event_type in ('profile_visit','follow','enquiry')
      )::bigint as verified_results,
      count(event_row.id) filter (
        where event_row.event_type = 'genuine_view'
      )::bigint as genuine_views,
      count(event_row.id) filter (
        where event_row.event_type in ('like','comment','share')
      )::bigint as engagement
    from public.sponsored_pin_participants participant
    left join public.sponsored_pin_attribution_events event_row
      on event_row.participant_id = participant.id
     and event_row.campaign_id = participant.campaign_id
    where participant.campaign_id = p_campaign_id
      and participant.status = 'active'
    group by participant.id, participant.joined_at
  ),
  eligible as (
    select *
    from metric_counts
    where verified_results > 0
    -- No reward for joining alone or for engagement/views without a verified result.
  ),
  maxima as (
    select
      coalesce(max(verified_results),0)::numeric as max_verified,
      coalesce(max(genuine_views),0)::numeric as max_views,
      coalesce(max(engagement),0)::numeric as max_engagement
    from eligible
  ),
  scored as (
    select
      eligible.*,
      round(
        0.40 * case when maxima.max_verified > 0
          then eligible.verified_results * 100 / maxima.max_verified else 0 end
        + 0.35 * case when maxima.max_views > 0
          then eligible.genuine_views * 100 / maxima.max_views else 0 end
        + 0.25 * case when maxima.max_engagement > 0
          then eligible.engagement * 100 / maxima.max_engagement else 0 end,
        6
      )::numeric(12,6) as score,
      round(case when maxima.max_verified > 0
        then eligible.verified_results * 100 / maxima.max_verified else 0 end,6)::numeric(12,6) as verified_component,
      round(case when maxima.max_views > 0
        then eligible.genuine_views * 100 / maxima.max_views else 0 end,6)::numeric(12,6) as views_component,
      round(case when maxima.max_engagement > 0
        then eligible.engagement * 100 / maxima.max_engagement else 0 end,6)::numeric(12,6) as engagement_component
    from eligible cross join maxima
  )
  insert into public.sponsored_pin_score_history(
    campaign_id, participant_id, score,
    verified_results, genuine_views, engagement
  )
  select p_campaign_id, participant_id, score,
    verified_results, genuine_views, engagement
  from scored
  on conflict (campaign_id, participant_id, score) do nothing;

  with metric_counts as (
    select
      participant.id as participant_id,
      count(event_row.id) filter (
        where event_row.event_type in ('profile_visit','follow','enquiry')
      )::bigint as verified_results,
      count(event_row.id) filter (
        where event_row.event_type = 'genuine_view'
      )::bigint as genuine_views,
      count(event_row.id) filter (
        where event_row.event_type in ('like','comment','share')
      )::bigint as engagement
    from public.sponsored_pin_participants participant
    left join public.sponsored_pin_attribution_events event_row
      on event_row.participant_id = participant.id
     and event_row.campaign_id = participant.campaign_id
    where participant.campaign_id = p_campaign_id
      and participant.status = 'active'
    group by participant.id
  ),
  eligible as (
    select * from metric_counts where verified_results > 0
  ),
  maxima as (
    select
      coalesce(max(verified_results),0)::numeric as max_verified,
      coalesce(max(genuine_views),0)::numeric as max_views,
      coalesce(max(engagement),0)::numeric as max_engagement
    from eligible
  ),
  scored as (
    select
      eligible.*,
      round(
        0.40 * case when maxima.max_verified > 0 then eligible.verified_results * 100 / maxima.max_verified else 0 end
        + 0.35 * case when maxima.max_views > 0 then eligible.genuine_views * 100 / maxima.max_views else 0 end
        + 0.25 * case when maxima.max_engagement > 0 then eligible.engagement * 100 / maxima.max_engagement else 0 end,
        6
      )::numeric(12,6) as score,
      round(case when maxima.max_verified > 0 then eligible.verified_results * 100 / maxima.max_verified else 0 end,6)::numeric(12,6) as verified_component,
      round(case when maxima.max_views > 0 then eligible.genuine_views * 100 / maxima.max_views else 0 end,6)::numeric(12,6) as views_component,
      round(case when maxima.max_engagement > 0 then eligible.engagement * 100 / maxima.max_engagement else 0 end,6)::numeric(12,6) as engagement_component
    from eligible cross join maxima
  )
  insert into public.sponsored_pin_participant_scores(
    campaign_id, participant_id, verified_results, genuine_views,
    engagement, verified_component, views_component, engagement_component,
    score, first_achieved_at, updated_at
  )
  select
    p_campaign_id, scored.participant_id, scored.verified_results,
    scored.genuine_views, scored.engagement, scored.verified_component,
    scored.views_component, scored.engagement_component, scored.score,
    (select min(history.achieved_at)
     from public.sponsored_pin_score_history history
     where history.campaign_id = p_campaign_id
       and history.participant_id = scored.participant_id
       and history.score = scored.score),
    now()
  from scored
  on conflict (campaign_id, participant_id) do update
  set verified_results = excluded.verified_results,
      genuine_views = excluded.genuine_views,
      engagement = excluded.engagement,
      verified_component = excluded.verified_component,
      views_component = excluded.views_component,
      engagement_component = excluded.engagement_component,
      score = excluded.score,
      first_achieved_at = excluded.first_achieved_at,
      updated_at = now();

  -- Participants without a verified result remain visible in internal stats
  -- with score zero, but never appear in the public ranked leaderboard.
  insert into public.sponsored_pin_participant_scores(
    campaign_id, participant_id, verified_results, genuine_views,
    engagement, verified_component, views_component, engagement_component,
    score, first_achieved_at, updated_at
  )
  select p_campaign_id, participant.id, 0, 0, 0, 0, 0, 0, 0, null, now()
  from public.sponsored_pin_participants participant
  where participant.campaign_id = p_campaign_id
    and participant.status = 'active'
    and not exists (
      select 1 from public.sponsored_pin_participant_scores existing
      where existing.campaign_id = p_campaign_id
        and existing.participant_id = participant.id
    )
  on conflict (campaign_id, participant_id) do nothing;
end;
$$;

create or replace function public.get_sponsored_pin_leaderboard(
  p_campaign_id uuid,
  p_limit integer default 20
)
returns table (
  rank bigint,
  promoter_id uuid,
  display_name text,
  handle text,
  verified_results bigint,
  genuine_views bigint,
  engagement bigint,
  score numeric,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit < 1 or p_limit > 50 then
    raise exception 'Invalid leaderboard page size.';
  end if;
  if not exists (
    select 1 from public.promotion_campaigns campaign
    where campaign.id = p_campaign_id
      and campaign.campaign_type = 'sponsored_pin'
      and campaign.status in ('active','ended_settling','completed')
  ) then
    return;
  end if;

  return query
  select
    row_number() over (
      order by scores.score desc,
        scores.first_achieved_at asc nulls last,
        participant.joined_at asc,
        participant.id asc
    ) as rank,
    participant.promoter_id,
    coalesce(to_jsonb(profile)->>'display_name', to_jsonb(profile)->>'handle', 'Nexora Creator')::text,
    to_jsonb(profile)->>'handle',
    scores.verified_results,
    scores.genuine_views,
    scores.engagement,
    scores.score,
    participant.joined_at
  from public.sponsored_pin_participant_scores scores
  join public.sponsored_pin_participants participant
    on participant.id = scores.participant_id
  left join public.profiles profile
    on profile.id = participant.promoter_id
  where scores.campaign_id = p_campaign_id
    and scores.score > 0
    and scores.verified_results > 0
    and participant.status = 'active'
  order by scores.score desc,
    scores.first_achieved_at asc nulls last,
    participant.joined_at asc,
    participant.id asc
  limit p_limit;
end;
$$;

