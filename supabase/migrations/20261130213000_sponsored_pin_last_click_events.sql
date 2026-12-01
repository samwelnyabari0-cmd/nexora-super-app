-- Attribute trusted server-side conversion and engagement events to the last
-- eligible promoter click in the 24-hour window. This RPC is service-role only.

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

  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id;
  if not found
    or v_campaign.campaign_type <> 'sponsored_pin'
    or v_campaign.status <> 'active'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.ends_at <= now() then
    return jsonb_build_object('attributed', false, 'reason', 'campaign_closed');
  end if;

  if p_visitor_user_id is null or p_visitor_user_id = v_campaign.owner_id then
    return jsonb_build_object('attributed', false, 'reason', 'self_activity');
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
    select id into v_event_id
    from public.sponsored_pin_attribution_events
    where campaign_id = p_campaign_id
      and event_type = p_event_type
      and event_reference = p_event_reference;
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
grant execute on function public.record_sponsored_pin_attributed_event(uuid,uuid,text,text) to service_role;
