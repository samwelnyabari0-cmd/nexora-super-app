-- Record both cleared and disqualified Sponsored Pin risk decisions in the
-- immutable campaign audit history. The review row and history entry commit
-- atomically in this function's transaction.

CREATE OR REPLACE FUNCTION public.review_sponsored_pin_risk_v2(
  p_click_id uuid,
  p_decision text,
  p_reason text,
  p_reviewer_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_review public.sponsored_pin_risk_reviews_v2%rowtype;
  v_participant public.sponsored_pin_participants%rowtype;
  v_previous_status text;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Trusted admin review required.';
  end if;
  if p_decision not in ('cleared','disqualified')
    or p_reviewer_id is null
    or p_reason is null or length(trim(p_reason)) < 5
    or length(p_reason) > 1000 then
    raise exception 'A review decision, reviewer and reason are required.';
  end if;

  select * into v_review
  from public.sponsored_pin_risk_reviews_v2
  where click_id = p_click_id
  for update;
  if not found then raise exception 'Risk review item not found.'; end if;
  if v_review.status <> 'pending' then
    if v_review.status = p_decision
      and v_review.reviewer_id = p_reviewer_id
      and v_review.reason = p_reason then
      return jsonb_build_object('reviewed',true,'replayed',true,'status',v_review.status);
    end if;
    raise exception 'This risk review has already been decided.';
  end if;

  update public.sponsored_pin_risk_reviews_v2
  set status = p_decision, reason = trim(p_reason),
      reviewer_id = p_reviewer_id, reviewed_at = now()
  where click_id = p_click_id;

  if p_decision = 'disqualified' then
    select status into v_previous_status
    from public.sponsored_pin_participants
    where id = v_review.participant_id
    for update;
    update public.sponsored_pin_participants
    set status = 'disqualified'
    where id = v_review.participant_id and status = 'active';
    perform public.refresh_sponsored_pin_campaign_scores_v2(v_review.campaign_id);
    insert into public.promotion_campaign_audit_log(
      campaign_id, actor_id, previous_state, new_state, reason, metadata
    ) values (
      v_review.campaign_id, p_reviewer_id, coalesce(v_previous_status,'active'),
      'disqualified', 'sponsored_pin_fraud_review',
      jsonb_build_object('participant_id',v_review.participant_id,'click_id',p_click_id,'review_reason',trim(p_reason))
    );
  else
    insert into public.promotion_campaign_audit_log(
      campaign_id, actor_id, previous_state, new_state, reason, metadata
    ) values (
      v_review.campaign_id, p_reviewer_id, 'risk_review_pending',
      'risk_review_cleared', 'sponsored_pin_risk_review',
      jsonb_build_object(
        'event_type','sponsored_pin_risk_review_cleared',
        'participant_id',v_review.participant_id,
        'click_id',p_click_id,
        'decision',p_decision,
        'review_reason',trim(p_reason)
      )
    );
  end if;

  return jsonb_build_object('reviewed',true,'replayed',false,'status',p_decision);
end;
$function$;

REVOKE ALL ON FUNCTION public.review_sponsored_pin_risk_v2(uuid,text,text,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_sponsored_pin_risk_v2(uuid,text,text,uuid)
  TO service_role;
