-- Approved Sponsored Pin score normalization and leaderboard.
-- 40% verified results, 35% genuine views, 25% engagement.
-- Scores are campaign-relative, persisted as append-only score history, and
-- never used for cash settlement until the campaign has closed and review ends.

create table if not exists public.sponsored_pin_participant_scores (
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  verified_results bigint not null default 0 check (verified_results >= 0),
  genuine_views bigint not null default 0 check (genuine_views >= 0),
  engagement bigint not null default 0 check (engagement >= 0),
  verified_component numeric(12,6) not null default 0,
  views_component numeric(12,6) not null default 0,
  engagement_component numeric(12,6) not null default 0,
  score numeric(12,6) not null default 0 check (score >= 0 and score <= 100),
  first_achieved_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (campaign_id, participant_id)
);

create table if not exists public.sponsored_pin_score_history (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  score numeric(12,6) not null check (score >= 0 and score <= 100),
  verified_results bigint not null check (verified_results >= 0),
  genuine_views bigint not null check (genuine_views >= 0),
  engagement bigint not null check (engagement >= 0),
  achieved_at timestamptz not null default now(),
  unique (campaign_id, participant_id, score)
);

create index if not exists sponsored_pin_scores_leaderboard_idx
  on public.sponsored_pin_participant_scores(campaign_id, score desc, first_achieved_at asc);
create index if not exists sponsored_pin_score_history_lookup_idx
  on public.sponsored_pin_score_history(campaign_id, participant_id, score, achieved_at);

alter table public.sponsored_pin_participant_scores enable row level security;
alter table public.sponsored_pin_score_history enable row level security;
revoke all on public.sponsored_pin_participant_scores,
  public.sponsored_pin_score_history from public, anon, authenticated;
grant all on public.sponsored_pin_participant_scores,
  public.sponsored_pin_score_history to service_role;

create or replace function public.reject_sponsored_pin_score_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Sponsored Pin score history is append-only.';
end;
$$;
revoke all on function public.reject_sponsored_pin_score_history_mutation() from public, anon, authenticated, service_role;

drop trigger if exists sponsored_pin_score_history_immutable
  on public.sponsored_pin_score_history;
create trigger sponsored_pin_score_history_immutable
before update or delete on public.sponsored_pin_score_history
for each row execute function public.reject_sponsored_pin_score_history_mutation();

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
    or v_campaign.status not in ('active','ended') then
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
revoke all on function public.refresh_sponsored_pin_campaign_scores_internal(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.refresh_sponsored_pin_campaign_scores(
  p_campaign_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required to refresh Sponsored Pin scores.';
  end if;
  perform public.refresh_sponsored_pin_campaign_scores_internal(p_campaign_id);
  return jsonb_build_object('refreshed', true, 'campaign_id', p_campaign_id);
end;
$$;
revoke all on function public.refresh_sponsored_pin_campaign_scores(uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_sponsored_pin_campaign_scores(uuid) to service_role;

create or replace function public.capture_sponsored_pin_score_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_sponsored_pin_campaign_scores_internal(new.campaign_id);
  return new;
end;
$$;
revoke all on function public.capture_sponsored_pin_score_refresh()
  from public, anon, authenticated, service_role;

drop trigger if exists sponsored_pin_attribution_score_refresh
  on public.sponsored_pin_attribution_events;
create trigger sponsored_pin_attribution_score_refresh
after insert on public.sponsored_pin_attribution_events
for each row execute function public.capture_sponsored_pin_score_refresh();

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
      and campaign.status in ('active','ended')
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
revoke all on function public.get_sponsored_pin_leaderboard(uuid,integer) from public;
grant execute on function public.get_sponsored_pin_leaderboard(uuid,integer) to anon, authenticated;

-- Backfill existing attributed activity on isolated/preview databases.
do $$
declare v_campaign_id uuid;
begin
  for v_campaign_id in
    select distinct campaign_id from public.sponsored_pin_attribution_events
  loop
    perform public.refresh_sponsored_pin_campaign_scores_internal(v_campaign_id);
  end loop;
end;
$$;
