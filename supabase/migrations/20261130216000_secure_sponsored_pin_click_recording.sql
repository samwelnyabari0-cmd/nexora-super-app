-- Prevent clients from bypassing server-keyed fingerprint collection by
-- calling the click RPC directly with missing or fabricated fingerprint hashes.
drop function if exists public.record_sponsored_pin_attribution_click(text,text,text);
create or replace function public.record_sponsored_pin_attribution_click(
  p_visitor_user_id uuid,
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
  v_user uuid := p_visitor_user_id;
  v_token public.sponsored_pin_attribution_tokens%rowtype;
  v_participant public.sponsored_pin_participants%rowtype;
  v_campaign public.promotion_campaigns%rowtype;
  v_click_id uuid;
  v_created_at timestamptz;
  v_risk boolean := false;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Trusted server click recording required.';
  end if;
  if v_user is null then raise exception 'Verified visitor identity is required.'; end if;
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

  select created_at into v_created_at from auth.users where id = v_user;
  v_risk := v_created_at is null or v_created_at > now() - interval '24 hours'
    or exists (
      select 1 from public.sponsored_pin_attribution_clicks old_click
      where old_click.campaign_id = v_campaign.id
        and old_click.visitor_user_id <> v_user
        and (
          (p_device_fingerprint_hash is not null and old_click.device_fingerprint_hash = p_device_fingerprint_hash)
          or (p_ip_hash is not null and old_click.ip_hash = p_ip_hash)
        )
    );

  insert into public.sponsored_pin_attribution_clicks(
    campaign_id, participant_id, visitor_user_id,
    device_fingerprint_hash, ip_hash, risk_review_required
  ) values (
    v_campaign.id, v_participant.id, v_user,
    p_device_fingerprint_hash, p_ip_hash, v_risk
  )
  on conflict (campaign_id, participant_id, visitor_user_id)
  do update set
    clicked_at = excluded.clicked_at,
    device_fingerprint_hash = coalesce(excluded.device_fingerprint_hash, sponsored_pin_attribution_clicks.device_fingerprint_hash),
    ip_hash = coalesce(excluded.ip_hash, sponsored_pin_attribution_clicks.ip_hash),
    risk_review_required = sponsored_pin_attribution_clicks.risk_review_required or excluded.risk_review_required
  returning id into v_click_id;

  if v_risk then
    update public.sponsored_pin_attribution_clicks
    set risk_review_required = true
    where campaign_id = v_campaign.id
      and (
        (p_device_fingerprint_hash is not null and device_fingerprint_hash = p_device_fingerprint_hash)
        or (p_ip_hash is not null and ip_hash = p_ip_hash)
      );
  end if;

  return jsonb_build_object(
    'click_id', v_click_id,
    'campaign_id', v_campaign.id,
    'owner_id', v_campaign.owner_id,
    'post_id', v_campaign.post_id,
    'risk_review_required', v_risk,
    'post_preview', jsonb_build_object(
      'caption', coalesce(v_campaign.post_snapshot->>'caption',''),
      'content_type', coalesce(v_campaign.post_snapshot->>'content_type',''),
      'thumbnail_url', v_campaign.post_snapshot->>'thumbnail_url',
      'media_url', v_campaign.post_snapshot->>'media_url'
    )
  );
end;
$$;
revoke all on function public.record_sponsored_pin_attribution_click(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_sponsored_pin_attribution_click(uuid,text,text,text) to service_role;

