-- Approved Sponsored Pin scoring, risk review, immutable score history and
-- internal reward settlement. This credits Nexora withdrawable earnings only;
-- it never initiates an external payout.
 
create table if not exists public.sponsored_pin_score_history_v2 (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  score numeric(12,6) not null check (score between 0 and 100),
  verified_result_score numeric(12,6) not null check (verified_result_score between 0 and 40),
  genuine_view_score numeric(12,6) not null check (genuine_view_score between 0 and 35),
  engagement_score numeric(12,6) not null check (engagement_score between 0 and 25),
  verified_results bigint not null check (verified_results >= 0),
  genuine_views bigint not null check (genuine_views >= 0),
  engagements bigint not null check (engagements >= 0),
  achieved_at timestamptz not null default now()
);
create index if not exists sponsored_pin_score_history_v2_participant_idx
  on public.sponsored_pin_score_history_v2(campaign_id, participant_id, achieved_at desc);
create index if not exists sponsored_pin_score_history_v2_exact_score_idx
  on public.sponsored_pin_score_history_v2(campaign_id, participant_id, score, achieved_at);

create table if not exists public.sponsored_pin_risk_reviews_v2 (
  click_id uuid primary key references public.sponsored_pin_attribution_clicks(id) on delete restrict,
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','cleared','disqualified')),
  reason text not null default 'Shared device or network signal requires review.',
  reviewer_id uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (status = 'pending' and reviewer_id is null and reviewed_at is null)
    or (status <> 'pending' and reviewer_id is not null and reviewed_at is not null)
  )
);
create index if not exists sponsored_pin_risk_reviews_v2_campaign_status_idx
  on public.sponsored_pin_risk_reviews_v2(campaign_id, status);

create table if not exists public.sponsored_pin_settlements_v2 (
  campaign_id uuid primary key references public.promotion_campaigns(id) on delete restrict,
  reward_pool_minor bigint not null check (reward_pool_minor >= 0),
  allocated_minor bigint not null check (allocated_minor >= 0),
  returned_minor bigint not null check (returned_minor >= 0),
  algorithm_version text not null default 'score-40-35-25-largest-remainder-v1',
  finalized_at timestamptz not null default now(),
  check (allocated_minor + returned_minor = reward_pool_minor)
);

create table if not exists public.sponsored_pin_reward_allocations_v2 (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  promoter_id uuid not null references auth.users(id) on delete restrict,
  rank integer not null check (rank > 0),
  score numeric(12,6) not null check (score > 0 and score <= 100),
  weight integer not null check (weight > 0),
  reward_minor bigint not null check (reward_minor > 0),
  metrics_snapshot jsonb not null check (jsonb_typeof(metrics_snapshot) = 'object'),
  created_at timestamptz not null default now(),
  unique (campaign_id, participant_id),
  unique (campaign_id, rank)
);

alter table public.sponsored_pin_score_history_v2 enable row level security;
alter table public.sponsored_pin_risk_reviews_v2 enable row level security;
alter table public.sponsored_pin_settlements_v2 enable row level security;
alter table public.sponsored_pin_reward_allocations_v2 enable row level security;
revoke all on public.sponsored_pin_score_history_v2, public.sponsored_pin_risk_reviews_v2,
  public.sponsored_pin_settlements_v2, public.sponsored_pin_reward_allocations_v2
  from public, anon, authenticated;
grant all on public.sponsored_pin_score_history_v2, public.sponsored_pin_risk_reviews_v2,
  public.sponsored_pin_settlements_v2, public.sponsored_pin_reward_allocations_v2
  to service_role;

create or replace function public.reject_sponsored_pin_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $pin_history$
begin
  raise exception 'Sponsored Pin financial and score history is append-only.';
end;
$pin_history$;

drop trigger if exists sponsored_pin_score_history_v2_immutable
  on public.sponsored_pin_score_history_v2;
create trigger sponsored_pin_score_history_v2_immutable
before update or delete on public.sponsored_pin_score_history_v2
for each row execute function public.reject_sponsored_pin_history_mutation();

drop trigger if exists sponsored_pin_settlements_v2_immutable
  on public.sponsored_pin_settlements_v2;
create trigger sponsored_pin_settlements_v2_immutable
before update or delete on public.sponsored_pin_settlements_v2
for each row execute function public.reject_sponsored_pin_history_mutation();

drop trigger if exists sponsored_pin_reward_allocations_v2_immutable
  on public.sponsored_pin_reward_allocations_v2;
create trigger sponsored_pin_reward_allocations_v2_immutable
before update or delete on public.sponsored_pin_reward_allocations_v2
for each row execute function public.reject_sponsored_pin_history_mutation();

revoke all on function public.reject_sponsored_pin_history_mutation()
  from public, anon, authenticated, service_role;

-- Every flagged click enters the manual review queue. A flag alone does not
-- disqualify a promoter or permanently remove their attributed events.
create or replace function public.queue_sponsored_pin_click_risk_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.risk_review_required then
    insert into public.sponsored_pin_risk_reviews_v2(
      click_id, campaign_id, participant_id
    ) values (new.id, new.campaign_id, new.participant_id)
    on conflict (click_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.queue_sponsored_pin_click_risk_review()
  from public, anon, authenticated;
drop trigger if exists sponsored_pin_click_risk_review_queue_v2
  on public.sponsored_pin_attribution_clicks;
create trigger sponsored_pin_click_risk_review_queue_v2
after insert or update of risk_review_required
on public.sponsored_pin_attribution_clicks
for each row execute function public.queue_sponsored_pin_click_risk_review();

-- Refresh the current campaign-relative scores. Events attached to a flagged
-- click are excluded while review is pending; clearing the flag restores them.
create or replace function public.refresh_sponsored_pin_campaign_scores_v2(
  p_campaign_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_previous numeric(12,6);
  v_previous_verified_score numeric(12,6);
  v_previous_view_score numeric(12,6);
  v_previous_engagement_score numeric(12,6);
  v_previous_verified_results bigint;
  v_previous_genuine_views bigint;
  v_previous_engagements bigint;
  v_changed integer := 0;
begin
  if p_campaign_id is null then raise exception 'Campaign is required.'; end if;
  -- Once final settlement commits, the score and allocation snapshots freeze.
  if exists (
    select 1 from public.promotion_campaigns c
    where c.id = p_campaign_id and c.status = 'completed'
  ) then
    return 0;
  end if;

  for v_row in
    with participants as (
      select p.id, p.promoter_id, p.status
      from public.sponsored_pin_participants p
      where p.campaign_id = p_campaign_id
    ),
    metrics as (
      select
        p.id as participant_id,
        p.promoter_id,
        p.status,
        count(e.id) filter (
          where e.event_type in ('profile_visit','follow','enquiry')
        )::bigint as verified_results,
        count(e.id) filter (where e.event_type = 'genuine_view')::bigint as genuine_views,
        count(e.id) filter (
          where e.event_type in ('like','comment','share')
        )::bigint as engagements
      from participants p
      left join public.sponsored_pin_attribution_events e
        on e.participant_id = p.id
       and e.campaign_id = p_campaign_id
       and not exists (
         select 1
         from public.sponsored_pin_attribution_clicks c
         left join public.sponsored_pin_risk_reviews_v2 r on r.click_id = c.id
         where c.id = e.source_click_id
           and c.risk_review_required
           and coalesce(r.status, 'pending') <> 'cleared'
       )
      group by p.id, p.promoter_id, p.status
    ),
    maxima as (
      select
        coalesce(max(verified_results) filter (where status = 'active'),0)::bigint as max_verified,
        coalesce(max(genuine_views) filter (where status = 'active'),0)::bigint as max_views,
        coalesce(max(engagements) filter (where status = 'active'),0)::bigint as max_engagement
      from metrics
    ),
    scored as (
      select
        m.*,
        case when m.status <> 'active' or x.max_verified = 0 then 0
          else round((m.verified_results::numeric / x.max_verified) * 40, 6) end as verified_score,
        case when m.status <> 'active' or x.max_views = 0 then 0
          else round((m.genuine_views::numeric / x.max_views) * 35, 6) end as view_score,
        case when m.status <> 'active' or x.max_engagement = 0 then 0
          else round((m.engagements::numeric / x.max_engagement) * 25, 6) end as engagement_score
      from metrics m cross join maxima x
    )
    select
      participant_id, verified_results, genuine_views, engagements,
      verified_score, view_score, engagement_score,
      round(verified_score + view_score + engagement_score, 6)::numeric(12,6) as total_score
    from scored
  loop
    select h.score,h.verified_result_score,h.genuine_view_score,h.engagement_score,
      h.verified_results,h.genuine_views,h.engagements
    into v_previous,v_previous_verified_score,v_previous_view_score,
      v_previous_engagement_score,v_previous_verified_results,
      v_previous_genuine_views,v_previous_engagements
    from public.sponsored_pin_score_history_v2 h
    where h.campaign_id = p_campaign_id
      and h.participant_id = v_row.participant_id
    order by h.achieved_at desc, h.id desc
    limit 1;

    if not found
      or v_previous is distinct from v_row.total_score
      or v_previous_verified_score is distinct from v_row.verified_score
      or v_previous_view_score is distinct from v_row.view_score
      or v_previous_engagement_score is distinct from v_row.engagement_score
      or v_previous_verified_results is distinct from v_row.verified_results
      or v_previous_genuine_views is distinct from v_row.genuine_views
      or v_previous_engagements is distinct from v_row.engagements then
      insert into public.sponsored_pin_score_history_v2(
        campaign_id, participant_id, score,
        verified_result_score, genuine_view_score, engagement_score,
        verified_results, genuine_views, engagements
      ) values (
        p_campaign_id, v_row.participant_id, v_row.total_score,
        v_row.verified_score, v_row.view_score, v_row.engagement_score,
        v_row.verified_results, v_row.genuine_views, v_row.engagements
      );
      v_changed := v_changed + 1;
    end if;
  end loop;

  return v_changed;
end;
$$;
revoke all on function public.refresh_sponsored_pin_campaign_scores_v2(uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_sponsored_pin_campaign_scores_v2(uuid)
  to service_role;

create or replace function public.refresh_sponsored_pin_scores_from_event_v2()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_campaign_id uuid;
begin
  if tg_op = 'DELETE' then
    v_campaign_id := old.campaign_id;
  else
    v_campaign_id := new.campaign_id;
  end if;
  perform public.refresh_sponsored_pin_campaign_scores_v2(v_campaign_id);
  return null;
end;
$$;
revoke all on function public.refresh_sponsored_pin_scores_from_event_v2()
  from public, anon, authenticated;
drop trigger if exists sponsored_pin_score_refresh_after_event_v2
  on public.sponsored_pin_attribution_events;
create trigger sponsored_pin_score_refresh_after_event_v2
after insert or update or delete on public.sponsored_pin_attribution_events
for each row execute function public.refresh_sponsored_pin_scores_from_event_v2();

create or replace function public.refresh_sponsored_pin_scores_after_review_v2()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_sponsored_pin_campaign_scores_v2(old.campaign_id);
  else
    perform public.refresh_sponsored_pin_campaign_scores_v2(new.campaign_id);
  end if;
  return null;
end;
$$;
revoke all on function public.refresh_sponsored_pin_scores_after_review_v2()
  from public, anon, authenticated;
drop trigger if exists sponsored_pin_score_refresh_after_review_v2
  on public.sponsored_pin_risk_reviews_v2;
create trigger sponsored_pin_score_refresh_after_review_v2
after insert or update on public.sponsored_pin_risk_reviews_v2
for each row execute function public.refresh_sponsored_pin_scores_after_review_v2();

create or replace function public.review_sponsored_pin_risk_v2(
  p_click_id uuid,
  p_decision text,
  p_reason text,
  p_reviewer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  end if;

  return jsonb_build_object('reviewed',true,'replayed',false,'status',p_decision);
end;
$$;
revoke all on function public.review_sponsored_pin_risk_v2(uuid,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.review_sponsored_pin_risk_v2(uuid,text,text,uuid)
  to service_role;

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
  if auth.uid() is null then raise exception 'Sign in to view the Sponsored Pin leaderboard.'; end if;
  if p_limit < 1 or p_limit > 50 then raise exception 'Invalid leaderboard page size.'; end if;
  if not exists (
    select 1 from public.promotion_campaigns c
    where c.id = p_campaign_id and c.campaign_type = 'sponsored_pin'
      and c.status in ('active','ended_settling','completed')
  ) then raise exception 'Sponsored Pin campaign not found.'; end if;

  perform public.refresh_sponsored_pin_campaign_scores_v2(p_campaign_id);

  return query
  with latest as (
    select distinct on (h.participant_id)
      h.participant_id, h.score, h.verified_results, h.genuine_views,
      h.engagements, h.achieved_at
    from public.sponsored_pin_score_history_v2 h
    where h.campaign_id = p_campaign_id
    order by h.participant_id, h.achieved_at desc, h.id desc
  ),
  ranked as (
    select
      row_number() over (
        order by l.score desc,
          (select min(h2.achieved_at) from public.sponsored_pin_score_history_v2 h2
            where h2.campaign_id = p_campaign_id
              and h2.participant_id = l.participant_id
              and h2.score = l.score) asc,
          p.id asc
      ) as position,
      p.id as participant_id, p.promoter_id, l.score,
      l.verified_results, l.genuine_views, l.engagements,
      exists (
        select 1 from public.sponsored_pin_risk_reviews_v2 r
        where r.participant_id = p.id and r.status = 'pending'
      ) as review_pending,
      p.status
    from latest l
    join public.sponsored_pin_participants p on p.id = l.participant_id
    where p.campaign_id = p_campaign_id and p.status = 'active' and l.score > 0
  )
  select position, participant_id, promoter_id, score,
    verified_results, genuine_views, engagements, review_pending
  from ranked
  order by position
  limit p_limit;
end;
$$;
revoke all on function public.get_sponsored_pin_leaderboard_v2(uuid,integer)
  from public, anon;
grant execute on function public.get_sponsored_pin_leaderboard_v2(uuid,integer)
  to authenticated;

create or replace function public.finalize_sponsored_pin_settlement_v2(
  p_campaign_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_pool public.sponsored_pin_reward_pools%rowtype;
  v_weights integer[];
  v_capacity integer;
  v_allocations jsonb;
  v_item jsonb;
  v_returned bigint := 0;
  v_allocated bigint := 0;
  v_count integer := 0;
  v_metadata jsonb;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Trusted server settlement required.';
  end if;

  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id and campaign_type = 'sponsored_pin'
  for update;
  if not found then raise exception 'Sponsored Pin campaign not found.'; end if;

  select * into v_pool
  from public.sponsored_pin_reward_pools
  where campaign_id = p_campaign_id
  for update;
  if not found then raise exception 'Sponsored Pin reward pool not found.'; end if;

  if v_campaign.status = 'completed' and v_pool.status in ('settled','returned') then
    return jsonb_build_object(
      'settled',true,'replayed',true,'allocated_minor',
      coalesce((select allocated_minor from public.sponsored_pin_settlements_v2 where campaign_id=p_campaign_id),0),
      'returned_minor',
      coalesce((select returned_minor from public.sponsored_pin_settlements_v2 where campaign_id=p_campaign_id),0)
    );
  end if;

  if v_campaign.status <> 'ended_settling'
    or v_campaign.payment_status <> 'confirmed'
    or v_campaign.legacy_campaign_id is null
    or v_campaign.settlement_ends_at is null
    or v_campaign.settlement_ends_at > now()
    or v_pool.status <> 'settling'
    or v_pool.remaining_pool_minor <> v_pool.reward_pool_minor then
    raise exception 'Campaign is not ready for final settlement.';
  end if;

  if exists (
    select 1 from public.sponsored_pin_attribution_clicks c
    left join public.sponsored_pin_risk_reviews_v2 r on r.click_id = c.id
    where c.campaign_id = p_campaign_id and c.risk_review_required
      and coalesce(r.status,'pending') = 'pending'
  ) then
    raise exception 'All flagged referral activity must be reviewed before settlement.';
  end if;

  perform public.refresh_sponsored_pin_campaign_scores_v2(p_campaign_id);

  v_weights := case v_campaign.pin_tier
    when 'top6' then array[30,22,16,12,11,9]
    when 'top10' then array[20,15,12,10,9,8,7,7,6,6]
    when 'top20' then array[18,12,8,7,6,5,5,4,4,4,4,3,3,3,3,3,2,2,2,2]
    else null
  end;
  if v_weights is null then raise exception 'Unsupported Sponsored Pin reward tier.'; end if;
  v_capacity := cardinality(v_weights);

  with latest as (
    select distinct on (h.participant_id)
      h.participant_id, h.score, h.verified_result_score, h.genuine_view_score,
      h.engagement_score, h.verified_results, h.genuine_views,
      h.engagements, h.achieved_at
    from public.sponsored_pin_score_history_v2 h
    where h.campaign_id = p_campaign_id
    order by h.participant_id, h.achieved_at desc, h.id desc
  ),
  eligible as (
    select
      p.id as participant_id, p.promoter_id, l.score,
      l.verified_results, l.genuine_views, l.engagements,
      (select min(h2.achieved_at) from public.sponsored_pin_score_history_v2 h2
       where h2.campaign_id = p_campaign_id
         and h2.participant_id = p.id and h2.score = l.score) as first_achieved_at
    from latest l
    join public.sponsored_pin_participants p on p.id = l.participant_id
    where p.campaign_id = p_campaign_id and p.status = 'active' and l.score > 0
    order by l.score desc, first_achieved_at asc, p.id asc
    limit v_capacity
  ),
  ranked as (
    select e.*, row_number() over (order by e.score desc, e.first_achieved_at asc, e.participant_id asc)::integer as rank
    from eligible e
  ),
  weighted as (
    select r.*, v_weights[r.rank] as weight
    from ranked r
  ),
  total as (
    select coalesce(sum(weight),0)::numeric as total_weight from weighted
  ),
  raw as (
    select w.*,
      floor(v_pool.reward_pool_minor::numeric * w.weight / nullif(t.total_weight,0))::bigint as base_minor,
      mod(v_pool.reward_pool_minor::numeric * w.weight, nullif(t.total_weight,0)) as fractional_remainder,
      t.total_weight
    from weighted w cross join total t
  ),
  remainder_ranked as (
    select raw.*,
      (v_pool.reward_pool_minor - sum(base_minor) over ())::bigint as leftover_minor,
      row_number() over (order by fractional_remainder desc, rank asc) as remainder_rank
    from raw
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'participant_id',participant_id,
    'promoter_id',promoter_id,
    'rank',rank,
    'score',score,
    'weight',weight,
    'reward_minor',base_minor + case when remainder_rank <= leftover_minor then 1 else 0 end,
    'verified_results',verified_results,
    'genuine_views',genuine_views,
    'engagements',engagements
  ) order by rank),'[]'::jsonb)
  into v_allocations
  from remainder_ranked;

  for v_item in select value from jsonb_array_elements(v_allocations)
  loop
    v_metadata := jsonb_build_object(
      'promotion_campaign_id',p_campaign_id,
      'rank',(v_item->>'rank')::integer,
      'score',(v_item->>'score')::numeric,
      'weight',(v_item->>'weight')::integer,
      'metrics',jsonb_build_object(
        'verified_results',(v_item->>'verified_results')::bigint,
        'genuine_views',(v_item->>'genuine_views')::bigint,
        'engagements',(v_item->>'engagements')::bigint
      ),
      'algorithm_version','score-40-35-25-largest-remainder-v1'
    );

    insert into public.sponsored_pin_reward_allocations_v2(
      campaign_id,participant_id,promoter_id,rank,score,weight,reward_minor,metrics_snapshot
    ) values (
      p_campaign_id,(v_item->>'participant_id')::uuid,(v_item->>'promoter_id')::uuid,
      (v_item->>'rank')::integer,(v_item->>'score')::numeric,
      (v_item->>'weight')::integer,(v_item->>'reward_minor')::bigint,
      v_metadata->'metrics'
    );

    perform public.post_promotion_ledger_entry(
      'reward_liability',v_campaign.legacy_campaign_id,v_campaign.owner_id,
      'reward_accrued',(v_item->>'reward_minor')::bigint,
      'pin_reward_accrue:'||p_campaign_id::text||':'||(v_item->>'participant_id'),
      (v_item->>'promoter_id')::uuid,v_metadata
    );
    perform public.post_promotion_ledger_entry(
      'reward_liability',v_campaign.legacy_campaign_id,v_campaign.owner_id,
      'reward_settled',-((v_item->>'reward_minor')::bigint),
      'pin_reward_settle:'||p_campaign_id::text||':'||(v_item->>'participant_id'),
      (v_item->>'promoter_id')::uuid,v_metadata
    );
    v_allocated := v_allocated + (v_item->>'reward_minor')::bigint;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    v_returned := v_pool.reward_pool_minor;
    perform public.post_promotion_wallet_transaction(
      v_campaign.owner_id,'promotional_balance','credit','campaign_refund',
      v_returned,'pin_no_qualifiers_return:'||p_campaign_id::text,
      v_campaign.owner_id,p_campaign_id,'pin_no_qualifiers_return:'||p_campaign_id::text,
      jsonb_build_object('promotion_campaign_id',p_campaign_id,'reason','no_eligible_promoters')
    );
  end if;

  insert into public.sponsored_pin_settlements_v2(
    campaign_id,reward_pool_minor,allocated_minor,returned_minor
  ) values (p_campaign_id,v_pool.reward_pool_minor,v_allocated,v_returned);

  update public.sponsored_pin_reward_pools
  set remaining_pool_minor = 0,
      status = case when v_count = 0 then 'returned' else 'settled' end,
      updated_at = now()
  where campaign_id = p_campaign_id and status = 'settling';

  update public.promotion_campaigns
  set status = 'completed', updated_at = now()
  where id = p_campaign_id;

  insert into public.promotion_campaign_audit_log(
    campaign_id,actor_id,previous_state,new_state,reason,metadata
  ) values (
    p_campaign_id,null,'ended_settling','completed','sponsored_pin_reward_settlement',
    jsonb_build_object(
      'allocated_minor',v_allocated,'returned_minor',v_returned,
      'allocation_count',v_count,'algorithm_version','score-40-35-25-largest-remainder-v1'
    )
  );

  return jsonb_build_object(
    'settled',true,'replayed',false,'allocated_minor',v_allocated,
    'returned_minor',v_returned,'allocation_count',v_count
  );
end;
$$;
revoke all on function public.finalize_sponsored_pin_settlement_v2(uuid)
  from public, anon, authenticated;
grant execute on function public.finalize_sponsored_pin_settlement_v2(uuid)
  to service_role;

-- Seed the risk queue for any previously recorded flagged clicks.
insert into public.sponsored_pin_risk_reviews_v2(click_id,campaign_id,participant_id)
select c.id,c.campaign_id,c.participant_id
from public.sponsored_pin_attribution_clicks c
where c.risk_review_required
on conflict (click_id) do nothing;

