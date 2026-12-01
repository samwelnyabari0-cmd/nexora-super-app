-- Persist the paid reference when activation is held for refund review.
-- Repeated signed webhooks for that same payment are acknowledged idempotently.
create or replace function public.activate_promotion_campaign(
  p_campaign_id uuid,
  p_owner_id uuid,
  p_reference text,
  p_paid_amount_minor bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.promotion_campaigns%rowtype;
  v_days integer;
  v_daily_budget numeric(12,2);
  v_legacy_id uuid;
  v_commission bigint;
  v_pool bigint;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Server payment verification required.';
  end if;
  if p_reference is null or btrim(p_reference) = '' then
    raise exception 'Verified payment reference is required.';
  end if;
  if p_paid_amount_minor is null or p_paid_amount_minor <= 0 then
    raise exception 'Verified payment amount must be positive.';
  end if;

  select * into v_campaign
  from public.promotion_campaigns
  where id = p_campaign_id and owner_id = p_owner_id
  for update;
  if not found then raise exception 'Campaign not found.'; end if;

  if v_campaign.payment_status = 'confirmed'
    and v_campaign.payment_reference = p_reference then
    return true;
  end if;

  if v_campaign.payment_status = 'refund_pending'
    and v_campaign.payment_reference = p_reference then
    return false;
  end if;

  -- A campaign may be cancelled while checkout is still pending. If Paystack
  -- later confirms that exact payment, retain the reference and route it to
  -- refund review instead of silently rejecting the successful payment.
  if v_campaign.status = 'cancelled'
    and v_campaign.payment_method = 'paystack'
    and v_campaign.payment_status = 'pending' then
    if p_paid_amount_minor <> v_campaign.total_budget_minor then
      raise exception 'Verified payment amount does not match the campaign budget.';
    end if;
    update public.promotion_campaigns
      set payment_status = 'refund_pending',
          payment_reference = p_reference,
          updated_at = now()
      where id = p_campaign_id;
    return false;
  end if;

  if v_campaign.status <> 'pending_payment'
    or v_campaign.payment_method <> 'paystack'
    or v_campaign.payment_status <> 'pending' then
    raise exception 'Campaign is not awaiting this Paystack payment.';
  end if;
  if p_paid_amount_minor <> v_campaign.total_budget_minor then
    raise exception 'Verified payment amount does not match the campaign budget.';
  end if;

  if v_campaign.post_id is null or not exists (
    select 1 from public.user_media_posts
    where id = v_campaign.post_id
      and user_id = p_owner_id
      and audience = 'public'
  ) then
    update public.promotion_campaigns
      set payment_status = 'refund_pending',
          payment_reference = p_reference,
          updated_at = now()
      where id = p_campaign_id;
    return false;
  end if;

  v_days := ceil(v_campaign.duration_minutes / 1440.0)::integer;
  v_daily_budget := greatest(100, ceil((v_campaign.total_budget_minor::numeric / 100) / v_days));
  insert into public.boost_campaigns(
    owner_id, post_id, goal, daily_budget, total_budget, duration_days,
    targeting, payment_method, payment_reference, status, starts_at, ends_at,
    promotion_campaign_id
  ) values (
    p_owner_id, v_campaign.post_id, v_campaign.goal, v_daily_budget,
    v_campaign.total_budget_minor::numeric / 100, v_days,
    v_campaign.targeting, 'paystack', p_reference, 'active',
    now(), now() + make_interval(mins => v_campaign.duration_minutes),
    p_campaign_id
  ) returning id into v_legacy_id;

  update public.promotion_campaigns set
    payment_status = 'confirmed',
    payment_reference = p_reference,
    status = 'active',
    legacy_campaign_id = v_legacy_id,
    starts_at = now(),
    ends_at = now() + make_interval(mins => duration_minutes),
    updated_at = now()
  where id = p_campaign_id;

  if v_campaign.campaign_type = 'regular' then
    perform public.post_promotion_ledger_entry(
      'regular_revenue', v_legacy_id, p_owner_id, 'revenue_recognized',
      v_campaign.total_budget_minor, 'promotion_revenue:' || p_campaign_id::text,
      null,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'paystack_reference', p_reference)
    );
  else
    v_commission := floor((v_campaign.total_budget_minor::numeric * 10 + 50) / 100)::bigint;
    v_pool := v_campaign.total_budget_minor - v_commission;
    insert into public.sponsored_pin_reward_pools(
      campaign_id, owner_id, gross_budget_minor, commission_minor,
      reward_pool_minor, remaining_pool_minor
    ) values (p_campaign_id, p_owner_id, v_campaign.total_budget_minor, v_commission, v_pool, v_pool);
    perform public.post_promotion_ledger_entry(
      'pin_commission', v_legacy_id, p_owner_id, 'commission_earned',
      v_commission, 'pin_commission:' || p_campaign_id::text,
      null,
      jsonb_build_object('promotion_campaign_id', p_campaign_id, 'paystack_reference', p_reference)
    );
  end if;

  return true;
end;
$$;

revoke all on function public.activate_promotion_campaign(uuid,uuid,text,bigint)
  from public, anon, authenticated;
grant execute on function public.activate_promotion_campaign(uuid,uuid,text,bigint)
  to service_role;
