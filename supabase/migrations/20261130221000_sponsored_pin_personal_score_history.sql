-- A promoter can inspect their own immutable score history for a campaign.
create or replace function public.get_my_sponsored_pin_score_history_v2(
  p_campaign_id uuid,
  p_limit integer default 20
)
returns table (
  score numeric,
  verified_result_score numeric,
  genuine_view_score numeric,
  engagement_score numeric,
  verified_results bigint,
  genuine_views bigint,
  engagements bigint,
  achieved_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to view your score history.'; end if;
  if p_limit < 1 or p_limit > 100 then raise exception 'Invalid score history page size.'; end if;
  if not exists (
    select 1 from public.sponsored_pin_participants p
    where p.campaign_id = p_campaign_id and p.promoter_id = v_user
  ) then
    return;
  end if;

  perform public.refresh_sponsored_pin_campaign_scores_v2(p_campaign_id);

  return query
  select h.score,h.verified_result_score,h.genuine_view_score,h.engagement_score,
    h.verified_results,h.genuine_views,h.engagements,h.achieved_at
  from public.sponsored_pin_score_history_v2 h
  join public.sponsored_pin_participants p on p.id=h.participant_id
  where h.campaign_id=p_campaign_id and p.promoter_id=v_user
  order by h.achieved_at desc,h.id desc
  limit p_limit;
end;
$$;
revoke all on function public.get_my_sponsored_pin_score_history_v2(uuid,integer)
  from public, anon;
grant execute on function public.get_my_sponsored_pin_score_history_v2(uuid,integer)
  to authenticated;
