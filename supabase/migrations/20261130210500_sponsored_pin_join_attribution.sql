-- Public discovery and private participation/attribution for Sponsored Pins.
-- Raw share tokens are never stored; only SHA-256 hashes are persisted.

create table if not exists public.sponsored_pin_attribution_tokens (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists sponsored_pin_tokens_participant_idx
  on public.sponsored_pin_attribution_tokens(participant_id)
  where revoked_at is null;

create table if not exists public.sponsored_pin_attribution_clicks (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  visitor_user_id uuid not null references auth.users(id) on delete restrict,
  clicked_at timestamptz not null default now(),
  unique (campaign_id, participant_id, visitor_user_id)
);
create index if not exists sponsored_pin_clicks_campaign_time_idx
  on public.sponsored_pin_attribution_clicks(campaign_id, clicked_at desc);
create index if not exists sponsored_pin_clicks_visitor_time_idx
  on public.sponsored_pin_attribution_clicks(visitor_user_id, clicked_at desc);

create table if not exists public.sponsored_pin_attribution_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  source_click_id uuid not null references public.sponsored_pin_attribution_clicks(id) on delete restrict,
  visitor_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in ('profile_visit','follow','enquiry','genuine_view','like','comment','share')),
  event_reference text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (campaign_id, event_type, event_reference)
);
create index if not exists sponsored_pin_events_campaign_type_idx
  on public.sponsored_pin_attribution_events(campaign_id, event_type, occurred_at desc);

alter table public.sponsored_pin_attribution_tokens enable row level security;
alter table public.sponsored_pin_attribution_clicks enable row level security;
alter table public.sponsored_pin_attribution_events enable row level security;
revoke all on public.sponsored_pin_attribution_tokens,
  public.sponsored_pin_attribution_clicks,
  public.sponsored_pin_attribution_events from anon, authenticated;
grant all on public.sponsored_pin_attribution_tokens,
  public.sponsored_pin_attribution_clicks,
  public.sponsored_pin_attribution_events to service_role;

create or replace function public.get_open_sponsored_pin_campaigns(
  p_sort text default 'highest_pool',
  p_category text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  campaign_id uuid,
  owner_id uuid,
  post_preview jsonb,
  pin_tier text,
  gross_budget_minor bigint,
  reward_pool_minor bigint,
  participant_count bigint,
  category text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_sort not in ('highest_pool','ending_soon','least_competition') then
    raise exception 'Unsupported Sponsored Pin sort.';
  end if;
  if p_limit < 1 or p_limit > 50 or p_offset < 0 then
    raise exception 'Invalid discovery page size.';
  end if;

  return query
  select
    c.id,
    c.owner_id,
    jsonb_build_object(
      'caption', coalesce(c.post_snapshot->>'caption',''),
      'content_type', coalesce(c.post_snapshot->>'content_type',''),
      'thumbnail_url', c.post_snapshot->>'thumbnail_url',
      'media_url', c.post_snapshot->>'media_url'
    ),
    c.pin_tier,
    c.total_budget_minor,
    p.reward_pool_minor,
    count(sp.id) filter (where sp.status = 'active'),
    coalesce(c.targeting->>'interest','all'),
    c.starts_at,
    c.ends_at
  from public.promotion_campaigns c
  join public.sponsored_pin_reward_pools p on p.campaign_id = c.id
  left join public.sponsored_pin_participants sp on sp.campaign_id = c.id
  where c.campaign_type = 'sponsored_pin'
    and c.payment_status = 'confirmed'
    and c.status = 'active'
    and c.starts_at <= now()
    and c.ends_at > now()
    and p.status = 'open'
    and (p_category is null or p_category = 'all' or c.targeting->>'interest' = p_category)
  group by c.id, p.reward_pool_minor
  order by
    case when p_sort = 'highest_pool' then p.reward_pool_minor end desc nulls last,
    case when p_sort = 'ending_soon' then c.ends_at end asc nulls last,
    case when p_sort = 'least_competition' then count(sp.id) filter (where sp.status = 'active') end asc nulls last,
    c.created_at asc
  limit p_limit offset p_offset;
end;
$$;
revoke all on function public.get_open_sponsored_pin_campaigns(text,text,integer,integer) from public;
grant execute on function public.get_open_sponsored_pin_campaigns(text,text,integer,integer) to anon, authenticated;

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
  v_already_joined boolean := false;
begin
  if v_user is null then raise exception 'Sign in to join a Sponsored Pin campaign.'; end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid attribution token.'; end if;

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

  v_already_joined := v_participant.joined_at < now() - interval '1 second';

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
revoke all on function public.join_sponsored_pin_campaign(uuid,text) from public, anon;
grant execute on function public.join_sponsored_pin_campaign(uuid,text) to authenticated;

create or replace function public.record_sponsored_pin_attribution_click(p_token_hash text)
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
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid attribution token.'; end if;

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
    campaign_id, participant_id, visitor_user_id
  ) values (v_campaign.id, v_participant.id, v_user)
  on conflict (campaign_id, participant_id, visitor_user_id)
  do update set clicked_at = excluded.clicked_at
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
revoke all on function public.record_sponsored_pin_attribution_click(text) from public, anon;
grant execute on function public.record_sponsored_pin_attribution_click(text) to authenticated;
