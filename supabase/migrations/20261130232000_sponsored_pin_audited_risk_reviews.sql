-- Append-only, auditable human decisions for Sponsored Pin risk signals.
create table if not exists public.sponsored_pin_risk_reviews (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  decision text not null check (decision in ('cleared','hold')),
  notes text not null check (length(trim(notes)) between 10 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists sponsored_pin_risk_reviews_latest_idx
  on public.sponsored_pin_risk_reviews(campaign_id, created_at desc, id desc);
alter table public.sponsored_pin_risk_reviews enable row level security;
revoke all on public.sponsored_pin_risk_reviews from public, anon, authenticated;
grant all on public.sponsored_pin_risk_reviews to service_role;

create or replace function public.reject_sponsored_pin_risk_review_mutation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'Sponsored Pin risk review history is append-only.';
end;
$$;
revoke all on function public.reject_sponsored_pin_risk_review_mutation() from public, anon, authenticated, service_role;
drop trigger if exists sponsored_pin_risk_reviews_immutable on public.sponsored_pin_risk_reviews;
create trigger sponsored_pin_risk_reviews_immutable
before update or delete on public.sponsored_pin_risk_reviews
for each row execute function public.reject_sponsored_pin_risk_review_mutation();

create or replace function public.record_sponsored_pin_risk_review(
  p_campaign_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_id uuid;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required to record a risk review.';
  end if;
  if p_decision not in ('cleared','hold') then
    raise exception 'Decision must be cleared or hold.';
  end if;
  if p_notes is null or length(trim(p_notes)) not between 10 and 2000 then
    raise exception 'Provide a review note between 10 and 2000 characters.';
  end if;
  if not exists (select 1 from auth.users where id = p_reviewer_id) then
    raise exception 'Reviewer account not found.';
  end if;
  select * into v_campaign from public.promotion_campaigns
  where id = p_campaign_id and campaign_type = 'sponsored_pin'
  for update;
  if not found or v_campaign.status <> 'ended_settling' then
    raise exception 'Only a Sponsored Pin in settlement can be risk-reviewed.';
  end if;

  insert into public.sponsored_pin_risk_reviews(campaign_id,reviewer_id,decision,notes)
  values(p_campaign_id,p_reviewer_id,p_decision,trim(p_notes))
  returning id into v_id;

  insert into public.promotion_campaign_audit_log(
    campaign_id,actor_id,previous_state,new_state,reason,metadata
  ) values (
    p_campaign_id,p_reviewer_id,'ended_settling','ended_settling',
    case when p_decision='cleared' then 'sponsored_pin_risk_cleared' else 'sponsored_pin_risk_hold' end,
    jsonb_build_object('risk_review_id',v_id,'decision',p_decision,'notes',trim(p_notes))
  );
  return v_id;
end;
$$;
revoke all on function public.record_sponsored_pin_risk_review(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.record_sponsored_pin_risk_review(uuid,uuid,text,text)
  to service_role;

-- Replace settlement gate: risk signals require the latest audited review
-- decision to be cleared by the same reviewer identified on the settlement.
-- Idempotent Sponsored Pin settlement after cutoff and the configured
-- settlement window. Risk signals pause settlement until an explicit review.
-- Rewards are posted to Withdrawable Earnings only through the atomic ledger RPC.

create table if not exists public.sponsored_pin_reward_settlements (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.promotion_campaigns(id) on delete restrict,
  participant_id uuid not null references public.sponsored_pin_participants(id) on delete restrict,
  promoter_id uuid not null references auth.users(id) on delete restrict,
  rank integer not null check (rank > 0),
  final_score numeric(12,6) not null check (final_score > 0 and final_score <= 100),
  reward_minor bigint not null check (reward_minor > 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  created_at timestamptz not null default now(),
  unique (campaign_id, participant_id),
  unique (campaign_id, rank)
);
alter table public.sponsored_pin_reward_settlements enable row level security;
revoke all on public.sponsored_pin_reward_settlements from public, anon, authenticated;
grant all on public.sponsored_pin_reward_settlements to service_role;

create or replace function public.settle_sponsored_pin_campaign(
  p_campaign_id uuid,
  p_risk_review_complete boolean default false,
  p_reviewed_by uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_pool public.sponsored_pin_reward_pools%rowtype;
  v_weights numeric[];
  v_capacity integer;
  v_risk_count bigint;
  v_latest_review public.sponsored_pin_risk_reviews%rowtype;
  v_award record;
  v_winner_count integer := 0;
  v_total_awarded bigint := 0;
  v_result jsonb;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required to settle Sponsored Pin rewards.';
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

  if v_pool.status in ('settled','returned') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'rank', s.rank, 'promoter_id', s.promoter_id, 'reward_minor', s.reward_minor
    ) order by s.rank), '[]'::jsonb)
    into v_result
    from public.sponsored_pin_reward_settlements s
    where s.campaign_id = p_campaign_id;
    return jsonb_build_object(
      'campaign_id', p_campaign_id,
      'status', v_pool.status,
      'idempotent_replay', true,
      'winners', v_result,
      'total_awarded_minor', coalesce((select sum(reward_minor) from public.sponsored_pin_reward_settlements where campaign_id = p_campaign_id),0)
    );
  end if;

  if v_campaign.status <> 'ended_settling' or v_campaign.settlement_ends_at is null
     or v_campaign.settlement_ends_at > now() then
    raise exception 'Sponsored Pin settlement window has not ended.';
  end if;
  if v_pool.status <> 'settling' then
    raise exception 'Sponsored Pin reward pool is not in settlement state.';
  end if;
  if v_campaign.legacy_campaign_id is null then
    raise exception 'Legacy campaign link is missing; settlement requires review.';
  end if;
  if p_reviewed_by is not null and not exists (select 1 from auth.users u where u.id = p_reviewed_by) then
    raise exception 'Reviewer identity is invalid.';
  end if;

  select count(*) into v_risk_count
  from public.sponsored_pin_click_risk_review r
  where r.campaign_id = p_campaign_id;

  if v_risk_count > 0 then
    select * into v_latest_review
    from public.sponsored_pin_risk_reviews
    where campaign_id = p_campaign_id
    order by created_at desc, id desc
    limit 1;
    if not coalesce(p_risk_review_complete, false)
      or not found
      or v_latest_review.decision <> 'cleared'
      or p_reviewed_by is distinct from v_latest_review.reviewer_id then
      raise exception 'Risk signals require an audited clear decision by the latest reviewer before settlement.';
    end if;
  end if;

  perform public.refresh_sponsored_pin_campaign_scores_internal(p_campaign_id);

  v_weights := case v_campaign.pin_tier
    when 'top6' then array[30,22,16,12,11,9]::numeric[]
    when 'top10' then array[20,15,12,10,9,8,7,7,6,6]::numeric[]
    when 'top20' then array[18,12,8,7,6,5,5,4,4,4,4,3,3,3,3,3,2,2,2,2]::numeric[]
    else null
  end;
  if v_weights is null then raise exception 'Unsupported Sponsored Pin reward tier.'; end if;
  v_capacity := cardinality(v_weights);

  for v_award in
    with ranked as (
      select
        participant.id as participant_id,
        participant.promoter_id,
        scores.score,
        row_number() over (
          order by scores.score desc,
            scores.first_achieved_at asc nulls last,
            participant.joined_at asc,
            participant.id asc
        )::integer as rank
      from public.sponsored_pin_participant_scores scores
      join public.sponsored_pin_participants participant
        on participant.id = scores.participant_id
      where scores.campaign_id = p_campaign_id
        and scores.score > 0
        and scores.verified_results > 0
        and participant.status = 'active'
    ),
    selected as (
      select ranked.*, v_weights[rank] as rank_weight
      from ranked
      where rank <= v_capacity
    ),
    weight_total as (
      select coalesce(sum(rank_weight),0)::numeric as total_weight
      from selected
    ),
    raw_allocations as (
      select selected.*,
        floor(v_pool.reward_pool_minor::numeric * selected.rank_weight / nullif(weight_total.total_weight,0))::bigint as base_minor,
        mod(v_pool.reward_pool_minor::numeric * selected.rank_weight, nullif(weight_total.total_weight,0)) as remainder
      from selected cross join weight_total
    ),
    remainder_ranked as (
      select raw_allocations.*,
        row_number() over (order by remainder desc, rank asc) as remainder_order,
        v_pool.reward_pool_minor - sum(base_minor) over () as minor_units_left
      from raw_allocations
    )
    select
      participant_id, promoter_id, rank, score,
      base_minor + case when remainder_order <= minor_units_left then 1 else 0 end as reward_minor
    from remainder_ranked
    order by rank
  loop
    if v_award.reward_minor <= 0 then
      continue;
    end if;

    insert into public.sponsored_pin_reward_settlements(
      campaign_id, participant_id, promoter_id, rank, final_score, reward_minor
    ) values (
      p_campaign_id, v_award.participant_id, v_award.promoter_id,
      v_award.rank, v_award.score, v_award.reward_minor
    );

    perform public.post_promotion_ledger_entry(
      'reward_liability',
      v_campaign.legacy_campaign_id,
      v_campaign.owner_id,
      'reward_accrued',
      v_award.reward_minor,
      'pin_reward_accrued:' || p_campaign_id::text || ':' || v_award.participant_id::text,
      v_award.promoter_id,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'rank', v_award.rank, 'score', v_award.score)
    );

    perform public.post_promotion_ledger_entry(
      'reward_liability',
      v_campaign.legacy_campaign_id,
      v_campaign.owner_id,
      'reward_settled',
      -v_award.reward_minor,
      'pin_reward_settled:' || p_campaign_id::text || ':' || v_award.participant_id::text,
      v_award.promoter_id,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'rank', v_award.rank, 'score', v_award.score)
    );

    v_winner_count := v_winner_count + 1;
    v_total_awarded := v_total_awarded + v_award.reward_minor;
  end loop;

  if v_winner_count = 0 then
    perform public.post_promotion_ledger_entry(
      'reward_liability',
      v_campaign.legacy_campaign_id,
      v_campaign.owner_id,
      'reward_returned_to_owner',
      -v_pool.remaining_pool_minor,
      'pin_pool_return:' || p_campaign_id::text,
      v_campaign.owner_id,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'reason', 'no_eligible_promoters')
    );
    update public.sponsored_pin_reward_pools
      set remaining_pool_minor = 0, status = 'returned', updated_at = now()
      where campaign_id = p_campaign_id;
  else
    if v_total_awarded <> v_pool.remaining_pool_minor then
      raise exception 'Reward allocation does not reconcile to the remaining pool.';
    end if;
    update public.sponsored_pin_reward_pools
      set remaining_pool_minor = 0, status = 'settled', updated_at = now()
      where campaign_id = p_campaign_id;
  end if;

  update public.promotion_campaigns
    set status = 'completed', updated_at = now()
    where id = p_campaign_id;

  insert into public.promotion_campaign_audit_log(
    campaign_id, actor_id, previous_state, new_state, reason, metadata
  ) values (
    p_campaign_id, p_reviewed_by, 'ended_settling', 'completed',
    case when v_winner_count = 0 then 'sponsored_pin_pool_returned' else 'sponsored_pin_rewards_settled' end,
    jsonb_build_object(
      'winner_count', v_winner_count,
      'total_awarded_minor', v_total_awarded,
      'pool_minor', v_pool.remaining_pool_minor,
      'risk_signal_count', v_risk_count,
      'risk_review_complete', coalesce(p_risk_review_complete,false),
      'reviewed_by', p_reviewed_by
    )
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', s.rank, 'promoter_id', s.promoter_id, 'reward_minor', s.reward_minor
  ) order by s.rank), '[]'::jsonb)
  into v_result
  from public.sponsored_pin_reward_settlements s
  where s.campaign_id = p_campaign_id;

  return jsonb_build_object(
    'campaign_id', p_campaign_id,
    'status', case when v_winner_count = 0 then 'returned' else 'settled' end,
    'idempotent_replay', false,
    'winner_count', v_winner_count,
    'total_awarded_minor', v_total_awarded,
    'winners', v_result
  );
end;
$$;

revoke all on function public.settle_sponsored_pin_campaign(uuid,boolean,uuid)
  from public, anon, authenticated;
grant execute on function public.settle_sponsored_pin_campaign(uuid,boolean,uuid)
  to service_role;

