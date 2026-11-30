-- Enforce Paystack Kenya single-transfer limits before a withdrawal can be requested.
-- M-Pesa customer wallet transfers are capped at KES 150,000; bank transfers at KES 50,000,000.
create or replace function public.quote_promotion_withdrawal_fee(
  p_method text,
  p_requested_amount_minor bigint
)
returns table(fee_amount_minor bigint, payout_amount_minor bigint)
language plpgsql
immutable
set search_path = ''
as $$
declare v_fee bigint;
begin
  if p_method not in ('mpesa','bank') then raise exception 'Unsupported payout method.'; end if;
  if p_requested_amount_minor is null or p_requested_amount_minor < 50000 then
    raise exception 'Minimum withdrawal is KES 500.';
  end if;
  if p_method='mpesa' and p_requested_amount_minor > 15000000 then
    raise exception 'M-Pesa withdrawals are limited to KES 150,000 per transfer.';
  end if;
  if p_method='bank' and p_requested_amount_minor > 5000000000 then
    raise exception 'Bank withdrawals are limited to KES 50,000,000 per transfer.';
  end if;
  if p_method='mpesa' then
    v_fee := case
      when p_requested_amount_minor <= 150000 then 2000
      when p_requested_amount_minor <= 2000000 then 4000
      else 6000 end;
  else
    v_fee := case
      when p_requested_amount_minor <= 1000000 then 8000
      when p_requested_amount_minor <= 5000000 then 12000
      else 14000 end;
  end if;
  if p_requested_amount_minor <= v_fee then raise exception 'Withdrawal amount must exceed the transfer fee.'; end if;
  return query select v_fee,p_requested_amount_minor-v_fee;
end;
$$;
revoke all on function public.quote_promotion_withdrawal_fee(text,bigint) from public,anon;
grant execute on function public.quote_promotion_withdrawal_fee(text,bigint) to authenticated,service_role;
