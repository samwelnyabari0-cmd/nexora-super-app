-- Fix PL/pgSQL output-column ambiguity in the Sponsored Pin leaderboard.
-- Keep the return shape and authenticated-only access unchanged.

create or replace function public.get_sponsored_pin_leaderboard_v2(
  p_campaign_id uuid,
  p_limit integer default 50
)
returns table (
  rank bigint,
  participant_id uuid,
  promoter_id uuid,
  score numeric,
  verified_results bigint,
  genuine_views bigint,
  engagements bigint,
  risk_review_pending boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to view the Sponsored Pin leaderboard.';
  end if;

  if p_limit < 1 or p_limit > 50 then
    raise exception 'Invalid leaderboard page size.';
  end if;

  if not exists (
    select 1
    from public.promotion_campaigns c
    where c.id = p_campaign_id
      and c.campaign_type = 'sponsored_pin'
      and c.status in ('active', 'ended_settling', 'completed')
  ) then
    raise exception 'Sponsored Pin campaign not found.';
  end if;

  perform public.refresh_sponsored_pin_campaign_scores_v2(p_campaign_id);

  return query
  with latest as (
    select distinct on (h.participant_id)
      h.participant_id,
      h.score,
      h.verified_results,
      h.genuine_views,
      h.engagements,
      h.achieved_at
    from public.sponsored_pin_score_history_v2 h
    where h.campaign_id = p_campaign_id
    order by h.participant_id, h.achieved_at desc, h.id desc
  ),
  ranked as (
    select
      row_number() over (
        order by
          l.score desc,
          (
            select min(h2.achieved_at)
            from public.sponsored_pin_score_history_v2 h2
            where h2.campaign_id = p_campaign_id
              and h2.participant_id = l.participant_id
              and h2.score = l.score
          ) asc,
          p.id asc
      ) as position,
      p.id as participant_id,
      p.promoter_id,
      l.score,
      l.verified_results,
      l.genuine_views,
      l.engagements,
      exists (
        select 1
        from public.sponsored_pin_risk_reviews_v2 r
        where r.participant_id = p.id
          and r.status = 'pending'
      ) as review_pending
    from latest l
    join public.sponsored_pin_participants p
      on p.id = l.participant_id
    where p.campaign_id = p_campaign_id
      and p.status = 'active'
      and l.score > 0
  )
  select
    ranked.position,
    ranked.participant_id,
    ranked.promoter_id,
    ranked.score,
    ranked.verified_results,
    ranked.genuine_views,
    ranked.engagements,
    ranked.review_pending
  from ranked
  order by ranked.position
  limit p_limit;
end;
$$;

revoke all on function public.get_sponsored_pin_leaderboard_v2(uuid, integer)
  from public, anon;
grant execute on function public.get_sponsored_pin_leaderboard_v2(uuid, integer)
  to authenticated;
