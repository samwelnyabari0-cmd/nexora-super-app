-- Record actual Paystack collection fees separately from Nexora's creator and merchant fees.
-- Net profit is only reported once Paystack has returned the actual processing fee.

alter table public.creator_earnings_ledger
  add column if not exists paystack_fee_kes numeric(12,2),
  add column if not exists paystack_fee_status text not null default 'pending',
  add column if not exists payment_channel text,
  add column if not exists nexora_net_profit_kes numeric(12,2)
    generated always as (
      case when paystack_fee_status = 'recorded'
        then platform_fee_kes - paystack_fee_kes
        else null
      end
    ) stored;

alter table public.creator_earnings_ledger
  add constraint creator_earnings_ledger_paystack_fee_nonnegative
    check (paystack_fee_kes is null or paystack_fee_kes >= 0),
  add constraint creator_earnings_ledger_paystack_fee_status_check
    check (paystack_fee_status in ('pending','recorded')),
  add constraint creator_earnings_ledger_recorded_fee_present
    check (paystack_fee_status <> 'recorded' or paystack_fee_kes is not null);

-- Updated merchant commercial policy: 5% minimum, 6% default, 7% maximum.
-- Existing merchant configurations outside the new range are moved to the announced default.
alter table public.merchant_accounts
  drop constraint if exists merchant_accounts_platform_fee_percentage_check;
alter table public.merchant_accounts
  alter column platform_fee_percentage set default 6;
update public.merchant_accounts
set platform_fee_percentage = 6
where platform_fee_percentage < 5 or platform_fee_percentage > 7;
alter table public.merchant_accounts
  add constraint merchant_accounts_platform_fee_percentage_check
  check (platform_fee_percentage between 5 and 7);

alter table public.store_orders
  add column if not exists platform_fee_percent numeric(5,2),
  add column if not exists paystack_fee_kes numeric(12,2),
  add column if not exists paystack_fee_status text not null default 'pending',
  add column if not exists payment_channel text,
  add column if not exists nexora_net_profit_kes numeric(12,2)
    generated always as (
      case when paystack_fee_status = 'recorded'
        then nexora_commission - paystack_fee_kes
        else null
      end
    ) stored;

update public.store_orders
set platform_fee_percent = case
  when total_amount > 0
    and round(nexora_commission * 100 / total_amount, 2) between 2 and 7
    then round(nexora_commission * 100 / total_amount, 2)
  else 6
end
where platform_fee_percent is null;

alter table public.store_orders
  add constraint store_orders_platform_fee_percent_range
    check (platform_fee_percent is null or platform_fee_percent between 2 and 7),
  add constraint store_orders_paystack_fee_nonnegative
    check (paystack_fee_kes is null or paystack_fee_kes >= 0),
  add constraint store_orders_paystack_fee_status_check
    check (paystack_fee_status in ('pending','recorded')),
  add constraint store_orders_recorded_fee_present
    check (paystack_fee_status <> 'recorded' or paystack_fee_kes is not null);

comment on column public.creator_earnings_ledger.paystack_fee_kes is
  'Actual Paystack processing fee in KES, from the verified transaction response; never deducted from creator_amount_kes.';
comment on column public.creator_earnings_ledger.nexora_net_profit_kes is
  'Nexora creator-commission revenue less actual Paystack collection fee; excludes payout, refund, chargeback and operating costs.';
comment on column public.store_orders.paystack_fee_kes is
  'Actual Paystack processing fee in KES, borne by Nexora under the account-bearer policy.';
comment on column public.store_orders.nexora_net_profit_kes is
  'Nexora merchant checkout fee less actual Paystack collection fee; excludes refunds, chargebacks, payout and operating costs.';

create or replace function private.process_creator_monetization_payment_with_fees(
  p_transaction_reference text,
  p_gateway_reference text,
  p_verified_amount_kes numeric,
  p_paystack_fee_kes numeric default null,
  p_payment_channel text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_payment_id uuid;
  v_profit numeric(12,2);
  v_recorded_fee numeric(12,2);
begin
  if p_paystack_fee_kes is not null and p_paystack_fee_kes < 0 then
    raise exception 'Paystack fee cannot be negative';
  end if;

  v_result := private.process_creator_monetization_payment(
    p_transaction_reference,
    p_gateway_reference,
    p_verified_amount_kes
  );

  select id into v_payment_id
  from public.creator_monetization_payments
  where transaction_reference = p_transaction_reference;

  if v_payment_id is null then
    raise exception 'Creator payment record not found after processing';
  end if;

  update public.creator_earnings_ledger
  set
    paystack_fee_kes = coalesce(p_paystack_fee_kes, paystack_fee_kes),
    paystack_fee_status = case
      when p_paystack_fee_kes is not null then 'recorded'
      else paystack_fee_status
    end,
    payment_channel = coalesce(nullif(p_payment_channel, ''), payment_channel)
  where payment_id = v_payment_id;

  select paystack_fee_kes, nexora_net_profit_kes
  into v_recorded_fee, v_profit
  from public.creator_earnings_ledger
  where payment_id = v_payment_id;

  return v_result || jsonb_build_object(
    'paystack_fee_kes', v_recorded_fee,
    'nexora_net_profit_kes', v_profit
  );
end;
$function$;

revoke all on function private.process_creator_monetization_payment_with_fees(text,text,numeric,numeric,text)
  from public, anon, authenticated;

create or replace function public.process_creator_monetization_payment_with_fees(
  p_transaction_reference text,
  p_gateway_reference text,
  p_verified_amount_kes numeric,
  p_paystack_fee_kes numeric default null,
  p_payment_channel text default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  select private.process_creator_monetization_payment_with_fees(
    p_transaction_reference,
    p_gateway_reference,
    p_verified_amount_kes,
    p_paystack_fee_kes,
    p_payment_channel
  );
$function$;

revoke all on function public.process_creator_monetization_payment_with_fees(text,text,numeric,numeric,text)
  from public, anon, authenticated;
grant execute on function public.process_creator_monetization_payment_with_fees(text,text,numeric,numeric,text)
  to service_role;

create or replace function private.process_store_order_paystack_payment(
  p_order_reference text,
  p_gateway_reference text,
  p_verified_amount_kes numeric,
  p_paystack_fee_kes numeric,
  p_payment_channel text,
  p_buyer_id uuid,
  p_business_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.store_orders%rowtype;
  v_fee_percent numeric(5,2);
  v_platform_fee numeric(12,2);
  v_merchant_amount numeric(12,2);
begin
  if p_paystack_fee_kes is not null and p_paystack_fee_kes < 0 then
    raise exception 'Paystack fee cannot be negative';
  end if;

  select * into v_order
  from public.store_orders
  where order_reference = p_order_reference
  for update;

  if not found then
    raise exception 'Store order not found';
  end if;

  if v_order.buyer_id is distinct from p_buyer_id
    or v_order.business_id is distinct from p_business_id
    or v_order.gateway_reference is distinct from p_gateway_reference then
    raise exception 'Store order ownership or gateway reference mismatch';
  end if;

  if round(v_order.total_amount, 2) <> round(p_verified_amount_kes, 2) then
    raise exception 'Verified payment amount does not match store order';
  end if;

  if v_order.payment_status = 'paid' then
    update public.store_orders
    set
      paystack_fee_kes = coalesce(p_paystack_fee_kes, paystack_fee_kes),
      paystack_fee_status = case
        when p_paystack_fee_kes is not null then 'recorded'
        else paystack_fee_status
      end,
      payment_channel = coalesce(nullif(p_payment_channel, ''), payment_channel)
    where id = v_order.id;

    return jsonb_build_object('success', true, 'already_processed', true);
  end if;

  if v_order.payment_status <> 'pending' then
    raise exception 'Store order is not awaiting payment';
  end if;

  select coalesce(platform_fee_percentage, 6)
  into v_fee_percent
  from public.merchant_accounts
  where business_id = p_business_id
    and is_verified = true;

  if not found or v_fee_percent < 5 or v_fee_percent > 7 then
    raise exception 'Verified merchant fee configuration is unavailable';
  end if;

  v_platform_fee := round(v_order.total_amount * v_fee_percent / 100, 2);
  v_merchant_amount := v_order.total_amount - v_platform_fee;

  update public.store_orders
  set
    platform_fee_percent = v_fee_percent,
    nexora_commission = v_platform_fee,
    merchant_earnings = v_merchant_amount,
    paystack_fee_kes = p_paystack_fee_kes,
    paystack_fee_status = case
      when p_paystack_fee_kes is not null then 'recorded'
      else 'pending'
    end,
    payment_channel = nullif(p_payment_channel, ''),
    payment_status = 'paid'
  where id = v_order.id
    and payment_status = 'pending';

  return jsonb_build_object(
    'success', true,
    'already_processed', false,
    'gross_amount_kes', v_order.total_amount,
    'nexora_fee_kes', v_platform_fee,
    'merchant_payout_kes', v_merchant_amount,
    'paystack_fee_kes', p_paystack_fee_kes,
    'nexora_net_profit_kes', case
      when p_paystack_fee_kes is null then null
      else v_platform_fee - p_paystack_fee_kes
    end
  );
end;
$function$;

revoke all on function private.process_store_order_paystack_payment(text,text,numeric,numeric,text,uuid,uuid)
  from public, anon, authenticated;

create or replace function public.process_store_order_paystack_payment(
  p_order_reference text,
  p_gateway_reference text,
  p_verified_amount_kes numeric,
  p_paystack_fee_kes numeric,
  p_payment_channel text,
  p_buyer_id uuid,
  p_business_id uuid
)
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  select private.process_store_order_paystack_payment(
    p_order_reference,
    p_gateway_reference,
    p_verified_amount_kes,
    p_paystack_fee_kes,
    p_payment_channel,
    p_buyer_id,
    p_business_id
  );
$function$;

revoke all on function public.process_store_order_paystack_payment(text,text,numeric,numeric,text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.process_store_order_paystack_payment(text,text,numeric,numeric,text,uuid,uuid)
  to service_role;

create or replace function public.admin_get_payment_economics(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_creator jsonb;
  v_merchant jsonb;
  v_summary jsonb;
begin
  if v_user_id is null or public.is_platform_admin(v_user_id) is distinct from true then
    raise exception 'Administrator access required.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into v_creator
  from (
    select
      l.id, l.payment_id, l.creator_id, l.gross_amount_kes,
      l.platform_fee_percent, l.platform_fee_kes, l.paystack_fee_kes,
      l.paystack_fee_status, l.payment_channel, l.creator_amount_kes,
      l.nexora_net_profit_kes, l.created_at, p.status as payment_status
    from public.creator_earnings_ledger l
    join public.creator_monetization_payments p on p.id = l.payment_id
    where p.status = 'completed'
    order by l.created_at desc
    limit greatest(1, least(coalesce(p_limit,50),100))
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into v_merchant
  from (
    select
      o.id, o.order_reference, o.business_id, o.total_amount,
      o.platform_fee_percent, o.nexora_commission, o.paystack_fee_kes,
      o.paystack_fee_status, o.payment_channel, o.merchant_earnings,
      o.nexora_net_profit_kes, o.payment_status, o.created_at
    from public.store_orders o
    where o.payment_status in ('paid','refunded')
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit,50),100))
  ) x;

  select jsonb_build_object(
    'creator_gross_kes', coalesce((select sum(l.gross_amount_kes) from public.creator_earnings_ledger l join public.creator_monetization_payments p on p.id=l.payment_id where p.status='completed'),0),
    'creator_platform_revenue_kes', coalesce((select sum(l.platform_fee_kes) from public.creator_earnings_ledger l join public.creator_monetization_payments p on p.id=l.payment_id where p.status='completed'),0),
    'creator_paystack_fees_recorded_kes', coalesce((select sum(l.paystack_fee_kes) from public.creator_earnings_ledger l join public.creator_monetization_payments p on p.id=l.payment_id where p.status='completed' and l.paystack_fee_status='recorded'),0),
    'creator_profit_before_payout_costs_kes', coalesce((select sum(l.nexora_net_profit_kes) from public.creator_earnings_ledger l join public.creator_monetization_payments p on p.id=l.payment_id where p.status='completed'),0),
    'creator_fee_pending_count', (select count(*) from public.creator_earnings_ledger l join public.creator_monetization_payments p on p.id=l.payment_id where p.status='completed' and l.paystack_fee_status='pending'),
    'merchant_gross_kes', coalesce((select sum(total_amount) from public.store_orders where payment_status='paid'),0),
    'merchant_platform_revenue_kes', coalesce((select sum(nexora_commission) from public.store_orders where payment_status='paid'),0),
    'merchant_paystack_fees_recorded_kes', coalesce((select sum(paystack_fee_kes) from public.store_orders where payment_status='paid' and paystack_fee_status='recorded'),0),
    'merchant_profit_before_refunds_and_payout_costs_kes', coalesce((select sum(nexora_net_profit_kes) from public.store_orders where payment_status='paid'),0),
    'merchant_fee_pending_count', (select count(*) from public.store_orders where payment_status='paid' and paystack_fee_status='pending')
  ) into v_summary;

  return jsonb_build_object(
    'summary', v_summary,
    'creator_transactions', v_creator,
    'merchant_transactions', v_merchant
  );
end;
$function$;

revoke all on function public.admin_get_payment_economics(integer) from public, anon;
grant execute on function public.admin_get_payment_economics(integer) to authenticated;
