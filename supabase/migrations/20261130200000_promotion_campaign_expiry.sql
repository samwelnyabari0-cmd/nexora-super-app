-- End-time handling for the new promotion campaign model.
-- Regular promotions refund only unspent budget at natural expiry. Sponsored
-- Pins close at ends_at and enter a two-hour anti-fraud settlement window.

alter table public.promotion_campaigns
  add column if not exists settlement_ends_at timestamptz;

create or replace function public.settle_my_expired_promotion_campaigns()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campaign public.promotion_campaigns%rowtype;
  v_legacy public.boost_campaigns%rowtype;
  v_spent_minor bigint;
  v_refund_minor bigint;
  v_pool_campaign_id uuid;
  v_regular_count integer := 0;
  v_pin_count integer := 0;
begin
  if v_user is null then raise exception 'Sign in required.'; end if;

  for v_campaign in
    select c.*
    from public.promotion_campaigns c
    left join public.boost_campaigns b on b.id = c.legacy_campaign_id
    where c.owner_id = v_user
      and c.status = 'active'
      and (
        (c.campaign_type = 'regular' and (
          c.ends_at <= now()
          or b.status = 'completed'
          or b.spent_amount >= b.total_budget
        ))
        or (c.campaign_type = 'sponsored_pin' and c.ends_at <= now())
      )
    order by c.ends_at
    for update of c
  loop
    if v_campaign.legacy_campaign_id is null then
      raise exception 'Campaign delivery record is missing; expiry requires review.';
    end if;

    select * into v_legacy
      from public.boost_campaigns
      where id = v_campaign.legacy_campaign_id
      for update;
    if not found then raise exception 'Campaign delivery record is missing; expiry requires review.'; end if;

    if v_campaign.campaign_type = 'regular' then
      v_spent_minor := least(
        v_campaign.total_budget_minor,
        greatest(0, ceil(coalesce(v_legacy.spent_amount, 0) * 100)::bigint)
      );
      if coalesce(v_legacy.spent_amount, 0) < v_legacy.total_budget then
        v_refund_minor := greatest(0, v_campaign.total_budget_minor - v_spent_minor);
      else
        v_refund_minor := 0;
      end if;

      if v_refund_minor > 0 then
        perform public.post_promotion_wallet_transaction(
          v_user, 'promotional_balance', 'credit', 'campaign_refund',
          v_refund_minor, 'promotion_expiry_refund:' || v_campaign.id::text,
          v_user, v_campaign.legacy_campaign_id,
          'promotion_expiry_refund:' || v_campaign.id::text,
          jsonb_build_object('promotion_campaign_id', v_campaign.id, 'reason', 'natural_expiry')
        );
        perform public.post_promotion_ledger_entry(
          'regular_revenue', v_campaign.legacy_campaign_id, v_user,
          'revenue_reversed', -v_refund_minor,
          'promotion_expiry_revenue_reverse:' || v_campaign.id::text,
          null, jsonb_build_object('promotion_campaign_id', v_campaign.id, 'reason', 'natural_expiry')
        );
      end if;

      update public.promotion_campaigns
        set status = 'completed', updated_at = now()
        where id = v_campaign.id;
      update public.boost_campaigns
        set status = 'completed', updated_at = now()
        where id = v_campaign.legacy_campaign_id;
      insert into public.promotion_campaign_audit_log(
        campaign_id, actor_id, previous_state, new_state, reason, metadata
      ) values (
        v_campaign.id, v_user, 'active', 'completed', 'regular_campaign_expired',
        jsonb_build_object('refund_minor', v_refund_minor, 'spent_minor', v_spent_minor)
      );
      v_regular_count := v_regular_count + 1;
    else
      update public.sponsored_pin_reward_pools
        set status = 'settling', updated_at = now()
        where campaign_id = v_campaign.id and status = 'open'
        returning campaign_id into v_pool_campaign_id;
      if not found then
        raise exception 'Sponsored Pin reward pool is missing or not open; expiry requires review.';
      end if;
      update public.promotion_campaigns
        set status = 'ended_settling',
            settlement_ends_at = now() + interval '2 hours',
            updated_at = now()
        where id = v_campaign.id;
      update public.boost_campaigns
        set status = 'completed', updated_at = now()
        where id = v_campaign.legacy_campaign_id;
      insert into public.promotion_campaign_audit_log(
        campaign_id, actor_id, previous_state, new_state, reason, metadata
      ) values (
        v_campaign.id, v_user, 'active', 'ended_settling', 'sponsored_pin_cutoff',
        jsonb_build_object('settlement_ends_at', now() + interval '2 hours')
      );
      v_pin_count := v_pin_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'regular_completed', v_regular_count,
    'sponsored_pins_ended', v_pin_count
  );
end;
$$;

revoke all on function public.settle_my_expired_promotion_campaigns() from public, anon;
grant execute on function public.settle_my_expired_promotion_campaigns() to authenticated;
