-- Add server-keyed anti-fraud fingerprints and make join retries explicit.

alter table public.sponsored_pin_attribution_clicks
  add column if not exists device_fingerprint_hash text
    check (device_fingerprint_hash is null or device_fingerprint_hash ~ '^[0-9a-f]{64}$'),
  add column if not exists ip_hash text
    check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  add column if not exists risk_review_required boolean not null default false;

create index if not exists sponsored_pin_clicks_device_hash_idx
  on public.sponsored_pin_attribution_clicks(campaign_id, device_fingerprint_hash)
  where device_fingerprint_hash is not null;
create index if not exists sponsored_pin_clicks_ip_hash_idx
  on public.sponsored_pin_attribution_clicks(campaign_id, ip_hash)
  where ip_hash is not null;

create or replace function public.join_sponsored_pin_campaign(
  p_campaign_id uuid,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campaign public.promotion_campaigns%rowtype;
  v_participant public.sponsored_pin_participants%rowtype;
  v_already_joined boolean;
begin
  if v_user is null then raise exception 'Sign in to join a Sponsored Pin campaign.'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid attribution token.';
  end if;

  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id
  for update;
  if not found or v_campaign.campaign_type <> 'sponsored_pin'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.status <> 'active'
    or v_campaign.starts_at > now()
    or v_campaign.ends_at <= now() then
    raise exception 'This Sponsored Pin campaign is no longer open.';
  end if;
  if v_campaign.owner_id = v_user then
    raise exception 'Campaign owners cannot promote their own Sponsored Pin.';
  end if;

  select exists (
    select 1 from public.sponsored_pin_participants
    where campaign_id = p_campaign_id and promoter_id = v_user
  ) into v_already_joined;

  insert into public.sponsored_pin_participants(
    campaign_id, promoter_id, attribution_token_hash
  ) values (p_campaign_id, v_user, p_token_hash)
  on conflict (campaign_id, promoter_id) do nothing;

  select * into v_participant
  from public.sponsored_pin_participants
  where campaign_id = p_campaign_id and promoter_id = v_user
  for update;
  if not found or v_participant.status <> 'active' then
    raise exception 'Your Sponsored Pin participation is not active.';
  end if;

  insert into public.sponsored_pin_attribution_tokens(participant_id, token_hash)
  values (v_participant.id, p_token_hash)
  on conflict (token_hash) do nothing;

  return jsonb_build_object(
    'participant_id', v_participant.id,
    'campaign_id', p_campaign_id,
    'joined_at', v_participant.joined_at,
    'already_joined', v_already_joined
  );
end;
$$;

drop function if exists public.record_sponsored_pin_attribution_click(text);
create or replace function public.record_sponsored_pin_attribution_click(
  p_token_hash text,
  p_device_fingerprint_hash text default null,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token public.sponsored_pin_attribution_tokens%rowtype;
  v_participant public.sponsored_pin_participants%rowtype;
  v_campaign public.promotion_campaigns%rowtype;
  v_click_id uuid;
begin
  if v_user is null then raise exception 'Sign in to register a verified campaign visit.'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid attribution token.';
  end if;
  if p_device_fingerprint_hash is not null and p_device_fingerprint_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid device fingerprint.';
  end if;
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid network fingerprint.';
  end if;

  select * into v_token
  from public.sponsored_pin_attribution_tokens
  where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'This promoter link is invalid or expired.'; end if;

  select * into v_participant
  from public.sponsored_pin_participants
  where id = v_token.participant_id and status = 'active';
  if not found then raise exception 'This promoter link is no longer active.'; end if;

  select * into v_campaign
  from public.promotion_campaigns
  where id = v_participant.campaign_id;
  if not found or v_campaign.status <> 'active'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.starts_at > now()
    or v_campaign.ends_at <= now() then
    raise exception 'This Sponsored Pin campaign has ended.';
  end if;

  if v_user = v_campaign.owner_id or v_user = v_participant.promoter_id then
    raise exception 'Self-clicks are not eligible for attribution.';
  end if;

  insert into public.sponsored_pin_attribution_clicks(
    campaign_id, participant_id, visitor_user_id,
    device_fingerprint_hash, ip_hash
  ) values (
    v_campaign.id, v_participant.id, v_user,
    p_device_fingerprint_hash, p_ip_hash
  )
  on conflict (campaign_id, participant_id, visitor_user_id)
  do update set
    clicked_at = excluded.clicked_at,
    device_fingerprint_hash = coalesce(excluded.device_fingerprint_hash, sponsored_pin_attribution_clicks.device_fingerprint_hash),
    ip_hash = coalesce(excluded.ip_hash, sponsored_pin_attribution_clicks.ip_hash)
  returning id into v_click_id;

  return jsonb_build_object(
    'click_id', v_click_id,
    'campaign_id', v_campaign.id,
    'owner_id', v_campaign.owner_id,
    'post_preview', jsonb_build_object(
      'caption', coalesce(v_campaign.post_snapshot->>'caption',''),
      'content_type', coalesce(v_campaign.post_snapshot->>'content_type',''),
      'thumbnail_url', v_campaign.post_snapshot->>'thumbnail_url',
      'media_url', v_campaign.post_snapshot->>'media_url'
    )
  );
end;
$$;
revoke all on function public.record_sponsored_pin_attribution_click(text,text,text) from public, anon;
grant execute on function public.record_sponsored_pin_attribution_click(text,text,text) to authenticated;
