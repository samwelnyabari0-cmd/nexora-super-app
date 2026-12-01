-- Keep the single profile-visit event attributed to the latest verified
-- referral click without allowing duplicate profile-visit rows to accumulate.
create or replace function public.record_sponsored_pin_attributed_event(
  p_campaign_id uuid,
  p_visitor_user_id uuid,
  p_event_type text,
  p_event_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_click public.sponsored_pin_attribution_clicks%rowtype;
  v_event_id uuid;
  v_created_at timestamptz;
  v_inserted boolean := false;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Trusted server event recording required.';
  end if;
  if p_event_type not in ('profile_visit','follow','enquiry','genuine_view','like','comment','share')
    or p_event_reference is null
    or length(trim(p_event_reference)) < 1
    or length(p_event_reference) > 200 then
    raise exception 'Invalid Sponsored Pin event details.';
  end if;

  select * into v_campaign from public.promotion_campaigns where id = p_campaign_id;
  if not found or v_campaign.campaign_type <> 'sponsored_pin'
    or v_campaign.status <> 'active'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.ends_at <= now() then
    return jsonb_build_object('attributed', false, 'reason', 'campaign_closed');
  end if;

  if p_visitor_user_id is null or p_visitor_user_id = v_campaign.owner_id then
    return jsonb_build_object('attributed', false, 'reason', 'self_activity');
  end if;

  select created_at into v_created_at from auth.users where id = p_visitor_user_id;
  if v_created_at is null or v_created_at > now() - interval '24 hours' then
    return jsonb_build_object('attributed', false, 'reason', 'account_too_new');
  end if;

  select click_row.* into v_click
  from public.sponsored_pin_attribution_clicks click_row
  join public.sponsored_pin_participants participant
    on participant.id = click_row.participant_id
  where click_row.campaign_id = p_campaign_id
    and click_row.visitor_user_id = p_visitor_user_id
    and click_row.clicked_at <= now()
    and click_row.clicked_at >= now() - interval '24 hours'
    and participant.status = 'active'
    and participant.promoter_id <> p_visitor_user_id
  order by click_row.clicked_at desc, click_row.id asc
  limit 1;

  if not found then
    return jsonb_build_object('attributed', false, 'reason', 'no_eligible_last_click');
  end if;

  insert into public.sponsored_pin_attribution_events(
    campaign_id, participant_id, source_click_id, visitor_user_id,
    event_type, event_reference
  ) values (
    p_campaign_id, v_click.participant_id, v_click.id, p_visitor_user_id,
    p_event_type, p_event_reference
  )
  on conflict (campaign_id, event_type, event_reference) do nothing
  returning id into v_event_id;

  v_inserted := v_event_id is not null;
  if not v_inserted then
    if p_event_type = 'profile_visit' then
      -- A profile visit is emitted by each verified referral click. Keep one
      -- visit per visitor/campaign, but move it to the latest eligible click.
      update public.sponsored_pin_attribution_events
      set participant_id = v_click.participant_id,
          source_click_id = v_click.id,
          created_at = now()
      where campaign_id = p_campaign_id
        and event_type = p_event_type
        and event_reference = p_event_reference
      returning id into v_event_id;
    else
      select id into v_event_id
      from public.sponsored_pin_attribution_events
      where campaign_id = p_campaign_id
        and event_type = p_event_type
        and event_reference = p_event_reference;
    end if;
  end if;

  return jsonb_build_object(
    'attributed', true,
    'inserted', v_inserted,
    'event_id', v_event_id,
    'participant_id', v_click.participant_id,
    'promoter_id', (select promoter_id from public.sponsored_pin_participants where id = v_click.participant_id),
    'source_click_id', v_click.id
  );
end;
$$;
revoke all on function public.record_sponsored_pin_attributed_event(uuid,uuid,text,text) from public, anon, authenticated;
