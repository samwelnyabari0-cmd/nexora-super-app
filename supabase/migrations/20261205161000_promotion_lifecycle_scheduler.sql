-- Run campaign expiry and Sponsored Pin settlement without requiring an owner
-- to revisit the Promote page. This worker uses only existing ledger/wallet RPCs.
create or replace function public.process_promotion_campaign_lifecycle_system()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $promotion_lifecycle$
declare
  v_campaign record;
  v_pool_campaign_id uuid;
  v_spent_minor bigint;
  v_refund_minor bigint;
  v_regular_count integer := 0;
  v_pin_ended_count integer := 0;
  v_pin_settled_count integer := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  -- The only callers are the database scheduler (postgres) and the trusted
  -- server role. Never expose this worker to browser-authenticated users.
  if session_user <> 'postgres'
     and coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Trusted promotion lifecycle worker required.';
  end if;

  -- Existing financial posting functions deliberately accept service_role
  -- only. A postgres-owned cron invocation assumes that role for this
  -- transaction; a service_role invocation remains in the same role.
  perform pg_catalog.set_config('role', 'service_role', true);

  -- Regular Promotions: complete naturally expired or fully spent campaigns
  -- and return only the unspent amount to Promotional Balance.
  for v_campaign in
    select
      c.id, c.owner_id, c.total_budget_minor, c.legacy_campaign_id,
      b.spent_amount, b.total_budget
    from public.promotion_campaigns c
    join public.boost_campaigns b on b.id = c.legacy_campaign_id
    where c.campaign_type = 'regular'
      and c.status = 'active'
      and (
        c.ends_at <= pg_catalog.now()
        or b.status = 'completed'
        or b.spent_amount >= b.total_budget
      )
    order by c.ends_at
    for update of c, b skip locked
  loop
    begin
      v_spent_minor := least(
        v_campaign.total_budget_minor,
        greatest(0, ceil(coalesce(v_campaign.spent_amount, 0) * 100)::bigint)
      );
      if coalesce(v_campaign.spent_amount, 0) < coalesce(v_campaign.total_budget, 0) then
        v_refund_minor := greatest(0, v_campaign.total_budget_minor - v_spent_minor);
      else
        v_refund_minor := 0;
      end if;

      if v_refund_minor > 0 then
        perform public.post_promotion_wallet_transaction(
          v_campaign.owner_id, 'promotional_balance', 'credit', 'campaign_refund',
          v_refund_minor, 'promotion_expiry_refund:' || v_campaign.id::text,
          v_campaign.owner_id, v_campaign.legacy_campaign_id,
          'promotion_expiry_refund:' || v_campaign.id::text,
          pg_catalog.jsonb_build_object(
            'promotion_campaign_id', v_campaign.id,
            'reason', 'natural_expiry'
          )
        );
        perform public.post_promotion_ledger_entry(
          'regular_revenue', v_campaign.legacy_campaign_id, v_campaign.owner_id,
          'revenue_reversed', -v_refund_minor,
          'promotion_expiry_revenue_reverse:' || v_campaign.id::text,
          null,
          pg_catalog.jsonb_build_object(
            'promotion_campaign_id', v_campaign.id,
            'reason', 'natural_expiry'
          )
        );
      end if;

      update public.promotion_campaigns
      set status = 'completed', updated_at = pg_catalog.now()
      where id = v_campaign.id and status = 'active';

      update public.boost_campaigns
      set status = 'completed', updated_at = pg_catalog.now()
      where id = v_campaign.legacy_campaign_id;

      insert into public.promotion_campaign_audit_log(
        campaign_id, actor_id, previous_state, new_state, reason, metadata
      ) values (
        v_campaign.id, null, 'active', 'completed', 'regular_campaign_expired',
        pg_catalog.jsonb_build_object(
          'refund_minor', v_refund_minor,
          'spent_minor', v_spent_minor,
          'processor', 'scheduled_lifecycle_worker'
        )
      );
      v_regular_count := v_regular_count + 1;
    exception when others then
      v_errors := v_errors || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'campaign_id', v_campaign.id,
          'stage', 'regular_expiry',
          'error', sqlerrm
        )
      );
    end;
  end loop;

  -- Sponsored Pin cutoff: move the escrow into its two-hour settling window.
  for v_campaign in
    select c.id, c.legacy_campaign_id
    from public.promotion_campaigns c
    where c.campaign_type = 'sponsored_pin'
      and c.status = 'active'
      and c.ends_at <= pg_catalog.now()
    order by c.ends_at
    for update of c skip locked
  loop
    begin
      update public.sponsored_pin_reward_pools
      set status = 'settling', updated_at = pg_catalog.now()
      where campaign_id = v_campaign.id and status = 'open'
      returning campaign_id into v_pool_campaign_id;

      if not found then
        v_errors := v_errors || pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'campaign_id', v_campaign.id,
            'stage', 'pin_cutoff',
            'error', 'Reward pool missing or not open; manual review required.'
          )
        );
        continue;
      end if;

      update public.promotion_campaigns
      set status = 'ended_settling',
          settlement_ends_at = pg_catalog.now() + interval '2 hours',
          updated_at = pg_catalog.now()
      where id = v_campaign.id and status = 'active';

      update public.boost_campaigns
      set status = 'completed', updated_at = pg_catalog.now()
      where id = v_campaign.legacy_campaign_id;

      insert into public.promotion_campaign_audit_log(
        campaign_id, actor_id, previous_state, new_state, reason, metadata
      ) values (
        v_campaign.id, null, 'active', 'ended_settling', 'sponsored_pin_cutoff',
        pg_catalog.jsonb_build_object(
          'settlement_ends_at', pg_catalog.now() + interval '2 hours',
          'processor', 'scheduled_lifecycle_worker'
        )
      );
      v_pin_ended_count := v_pin_ended_count + 1;
    exception when others then
      v_errors := v_errors || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'campaign_id', v_campaign.id,
          'stage', 'pin_cutoff',
          'error', sqlerrm
        )
      );
    end;
  end loop;

  -- Finalize only after the grace period and after every flagged click has
  -- been reviewed. Pending risk cases remain escrowed for Admin review.
  for v_campaign in
    select c.id
    from public.promotion_campaigns c
    where c.campaign_type = 'sponsored_pin'
      and c.status = 'ended_settling'
      and c.settlement_ends_at <= pg_catalog.now()
      and not exists (
        select 1
        from public.sponsored_pin_attribution_clicks clicks
        left join public.sponsored_pin_risk_reviews_v2 reviews
          on reviews.click_id = clicks.id
        where clicks.campaign_id = c.id
          and clicks.risk_review_required
          and coalesce(reviews.status, 'pending') = 'pending'
      )
    order by c.settlement_ends_at
    for update of c skip locked
  loop
    begin
      perform public.finalize_sponsored_pin_settlement_v2(v_campaign.id);
      v_pin_settled_count := v_pin_settled_count + 1;
    exception when others then
      v_errors := v_errors || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'campaign_id', v_campaign.id,
          'stage', 'pin_settlement',
          'error', sqlerrm
        )
      );
    end;
  end loop;

  return pg_catalog.jsonb_build_object(
    'regular_completed', v_regular_count,
    'sponsored_pins_ended', v_pin_ended_count,
    'sponsored_pins_settled', v_pin_settled_count,
    'errors', v_errors
  );
end;
$promotion_lifecycle$;

revoke all on function public.process_promotion_campaign_lifecycle_system()
  from public, anon, authenticated;
grant execute on function public.process_promotion_campaign_lifecycle_system()
  to postgres, service_role;

-- Replace only this named Nexora job; leave all other project cron jobs alone.
do $promotion_cron$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'nexora-promotion-campaign-lifecycle';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'nexora-promotion-campaign-lifecycle',
    '* * * * *',
    'select public.process_promotion_campaign_lifecycle_system();'
  );
end;
$promotion_cron$;
