-- Capture attributed Sponsored Pin results and engagement from trusted
-- application writes. Trigger functions are SECURITY DEFINER; clients cannot
-- invoke the internal recorder directly.

create or replace function public.record_sponsored_pin_attribution_event_internal(
  p_campaign_id uuid,
  p_visitor_user_id uuid,
  p_event_type text,
  p_event_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_click public.sponsored_pin_attribution_clicks%rowtype;
  v_created_at timestamptz;
  v_event_id uuid;
begin
  if p_event_type not in ('profile_visit','follow','enquiry','genuine_view','like','comment','share')
    or p_event_reference is null or length(trim(p_event_reference)) < 1
    or length(p_event_reference) > 200 then
    return null;
  end if;

  select * into v_campaign from public.promotion_campaigns where id = p_campaign_id;
  if not found or v_campaign.campaign_type <> 'sponsored_pin'
    or v_campaign.status <> 'active'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.ends_at <= now()
    or p_visitor_user_id is null
    or p_visitor_user_id = v_campaign.owner_id then
    return null;
  end if;

  select created_at into v_created_at from auth.users where id = p_visitor_user_id;
  if v_created_at is null or v_created_at > now() - interval '24 hours' then
    return null;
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

  if not found then return null; end if;

  insert into public.sponsored_pin_attribution_events(
    campaign_id, participant_id, source_click_id, visitor_user_id,
    event_type, event_reference
  ) values (
    p_campaign_id, v_click.participant_id, v_click.id, p_visitor_user_id,
    p_event_type, p_event_reference
  )
  on conflict (campaign_id, event_type, event_reference) do nothing
  returning id into v_event_id;

  return v_event_id;
end;
$$;
revoke all on function public.record_sponsored_pin_attribution_event_internal(uuid,uuid,text,text)
  from public, anon, authenticated, service_role;

create or replace function public.capture_sponsored_pin_post_interaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
  v_type text;
begin
  if new.kind = 'like' then v_type := 'like';
  elsif new.kind = 'share' then v_type := 'share';
  else return new;
  end if;

  for v_campaign in
    select id from public.promotion_campaigns
    where post_id = new.post_id
      and campaign_type = 'sponsored_pin'
      and status = 'active'
      and ends_at > now()
  loop
    perform public.record_sponsored_pin_attribution_event_internal(
      v_campaign.id, new.actor_id, v_type,
      v_type || ':' || new.post_id::text || ':' || new.actor_id::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.capture_sponsored_pin_post_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_campaign record;
begin
  for v_campaign in
    select id from public.promotion_campaigns
    where post_id = new.post_id
      and campaign_type = 'sponsored_pin'
      and status = 'active'
      and ends_at > now()
  loop
    perform public.record_sponsored_pin_attribution_event_internal(
      v_campaign.id, new.user_id, 'comment',
      'comment:' || new.post_id::text || ':' || new.user_id::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.capture_sponsored_pin_post_view()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_campaign record;
begin
  for v_campaign in
    select id from public.promotion_campaigns
    where post_id = new.post_id
      and campaign_type = 'sponsored_pin'
      and status = 'active'
      and ends_at > now()
  loop
    perform public.record_sponsored_pin_attribution_event_internal(
      v_campaign.id, new.viewer_id, 'genuine_view',
      'view:' || new.post_id::text || ':' || new.viewer_id::text || ':' || new.viewed_on::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.capture_sponsored_pin_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_campaign record;
begin
  for v_campaign in
    select id from public.promotion_campaigns
    where owner_id = new.following_id
      and campaign_type = 'sponsored_pin'
      and status = 'active'
      and ends_at > now()
  loop
    perform public.record_sponsored_pin_attribution_event_internal(
      v_campaign.id, new.follower_id, 'follow',
      'follow:' || new.follower_id::text || ':' || new.following_id::text
    );
  end loop;
  return new;
end;
$$;

create or replace function public.capture_sponsored_pin_enquiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_campaign record;
begin
  for v_campaign in
    select id from public.promotion_campaigns
    where owner_id = new.recipient_id
      and campaign_type = 'sponsored_pin'
      and status = 'active'
      and ends_at > now()
  loop
    perform public.record_sponsored_pin_attribution_event_internal(
      v_campaign.id, new.sender_id, 'enquiry',
      'enquiry:' || new.sender_id::text || ':' || new.recipient_id::text
    );
  end loop;
  return new;
end;
$$;

revoke all on function public.capture_sponsored_pin_post_interaction() from public, anon, authenticated;
revoke all on function public.capture_sponsored_pin_post_comment() from public, anon, authenticated;
revoke all on function public.capture_sponsored_pin_post_view() from public, anon, authenticated;
revoke all on function public.capture_sponsored_pin_follow() from public, anon, authenticated;
revoke all on function public.capture_sponsored_pin_enquiry() from public, anon, authenticated;

-- The isolated test project does not contain Nexora's social tables. Install
-- only the triggers for tables present in each target database.
do $$
begin
  if to_regclass('public.post_interactions') is not null then
    execute 'drop trigger if exists sponsored_pin_post_interaction_attribution on public.post_interactions';
    execute 'create trigger sponsored_pin_post_interaction_attribution after insert on public.post_interactions for each row execute function public.capture_sponsored_pin_post_interaction()';
  end if;
  if to_regclass('public.post_comments') is not null then
    execute 'drop trigger if exists sponsored_pin_post_comment_attribution on public.post_comments';
    execute 'create trigger sponsored_pin_post_comment_attribution after insert on public.post_comments for each row execute function public.capture_sponsored_pin_post_comment()';
  end if;
  if to_regclass('public.user_media_post_views') is not null then
    execute 'drop trigger if exists sponsored_pin_post_view_attribution on public.user_media_post_views';
    execute 'create trigger sponsored_pin_post_view_attribution after insert on public.user_media_post_views for each row execute function public.capture_sponsored_pin_post_view()';
  end if;
  if to_regclass('public.follows') is not null then
    execute 'drop trigger if exists sponsored_pin_follow_attribution on public.follows';
    execute 'create trigger sponsored_pin_follow_attribution after insert on public.follows for each row execute function public.capture_sponsored_pin_follow()';
  end if;
  if to_regclass('public.direct_messages') is not null then
    execute 'drop trigger if exists sponsored_pin_enquiry_attribution on public.direct_messages';
    execute 'create trigger sponsored_pin_enquiry_attribution after insert on public.direct_messages for each row execute function public.capture_sponsored_pin_enquiry()';
  end if;
end;
$$;

create or replace view public.sponsored_pin_click_risk_review
with (security_invoker = true)
as
select
  campaign_id,
  'device'::text as signal_type,
  device_fingerprint_hash as signal_hash,
  count(distinct visitor_user_id) as distinct_accounts,
  count(*) as click_rows,
  min(clicked_at) as first_seen_at,
  max(clicked_at) as last_seen_at
from public.sponsored_pin_attribution_clicks
where device_fingerprint_hash is not null
group by campaign_id, device_fingerprint_hash
having count(distinct visitor_user_id) > 1
union all
select
  campaign_id,
  'network'::text as signal_type,
  ip_hash as signal_hash,
  count(distinct visitor_user_id) as distinct_accounts,
  count(*) as click_rows,
  min(clicked_at) as first_seen_at,
  max(clicked_at) as last_seen_at
from public.sponsored_pin_attribution_clicks
where ip_hash is not null
group by campaign_id, ip_hash
having count(distinct visitor_user_id) > 1;

alter view public.sponsored_pin_click_risk_review owner to postgres;
revoke all on public.sponsored_pin_click_risk_review from public, anon, authenticated;
grant select on public.sponsored_pin_click_risk_review to service_role;
