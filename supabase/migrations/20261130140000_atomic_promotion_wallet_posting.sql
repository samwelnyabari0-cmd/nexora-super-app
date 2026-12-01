-- Atomic, idempotent wallet posting. This RPC is service-role only.
-- A caller must verify gateway payment / campaign authorization before invoking it.

create or replace function public.post_promotion_wallet_transaction(
  p_user_id uuid,
  p_bucket text,
  p_direction text,
  p_transaction_type text,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_actor_id uuid default null,
  p_campaign_id uuid default null,
  p_reference text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operation_type text;
  v_existing public.promotion_wallet_transactions%rowtype;
  v_existing_operation public.promotion_financial_operations%rowtype;
  v_balance bigint;
  v_inserted_key text;
begin
  if p_user_id is null then raise exception 'A wallet owner is required.'; end if;
  if p_bucket not in ('promotional_balance', 'withdrawable_earnings') then
    raise exception 'Unsupported wallet bucket.';
  end if;
  if p_direction not in ('credit', 'debit') then raise exception 'Unsupported wallet direction.'; end if;
  if p_transaction_type not in ('top_up', 'campaign_reserve', 'campaign_refund', 'promoter_reward', 'reward_withdrawal', 'admin_adjustment') then
    raise exception 'Unsupported wallet transaction type.';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Amount must be a positive integer in minor units.'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    raise exception 'A valid idempotency key is required.';
  end if;
  if p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Metadata must be a JSON object.';
  end if;

  if (p_transaction_type = 'top_up' and (p_bucket <> 'promotional_balance' or p_direction <> 'credit'))
    or (p_transaction_type = 'campaign_reserve' and (p_bucket <> 'promotional_balance' or p_direction <> 'debit'))
    or (p_transaction_type = 'campaign_refund' and (p_bucket <> 'promotional_balance' or p_direction <> 'credit'))
    or (p_transaction_type = 'promoter_reward' and (p_bucket <> 'withdrawable_earnings' or p_direction <> 'credit'))
    or (p_transaction_type = 'reward_withdrawal' and (p_bucket <> 'withdrawable_earnings' or p_direction <> 'debit')) then
    raise exception 'Transaction type is not valid for this wallet bucket and direction.';
  end if;

  v_operation_type := case p_transaction_type
    when 'top_up' then 'wallet_top_up'
    when 'campaign_reserve' then 'campaign_reserve'
    when 'campaign_refund' then 'campaign_refund'
    when 'promoter_reward' then 'promoter_reward_accrual'
    when 'reward_withdrawal' then 'withdrawal'
    when 'admin_adjustment' then 'admin_adjustment'
  end;

  insert into public.promotion_financial_operations (
    idempotency_key, operation_type, campaign_id, actor_id, metadata
  ) values (
    p_idempotency_key, v_operation_type, p_campaign_id, p_actor_id, p_metadata
  ) on conflict (idempotency_key) do nothing
  returning idempotency_key into v_inserted_key;

  if v_inserted_key is null then
    select * into v_existing_operation
    from public.promotion_financial_operations
    where idempotency_key = p_idempotency_key;

    if not found
      or v_existing_operation.operation_type <> v_operation_type
      or v_existing_operation.campaign_id is distinct from p_campaign_id
      or v_existing_operation.actor_id is distinct from p_actor_id
      or v_existing_operation.metadata <> p_metadata then
      raise exception 'Idempotency key is already used by a different financial operation.';
    end if;

    select * into v_existing
    from public.promotion_wallet_transactions
    where idempotency_key = p_idempotency_key;

    if not found then
      raise exception 'Idempotency key is already used by a different financial operation.';
    end if;

    if v_existing.user_id <> p_user_id
      or v_existing.bucket <> p_bucket
      or v_existing.direction <> p_direction
      or v_existing.transaction_type <> p_transaction_type
      or v_existing.amount_minor <> p_amount_minor
      or v_existing.campaign_id is distinct from p_campaign_id
      or v_existing.reference is distinct from p_reference
      or v_existing.metadata <> p_metadata then
      raise exception 'Idempotency key replay payload does not match the original operation.';
    end if;

    return pg_catalog.jsonb_build_object(
      'posted', true, 'replayed', true, 'transaction_id', v_existing.id,
      'amount_minor', v_existing.amount_minor, 'bucket', v_existing.bucket
    );
  end if;

  insert into public.promotion_wallet_accounts(user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  if p_direction = 'debit' then
    if p_bucket = 'promotional_balance' then
      update public.promotion_wallet_accounts
      set promotional_balance_minor = promotional_balance_minor - p_amount_minor,
          updated_at = pg_catalog.now()
      where user_id = p_user_id and promotional_balance_minor >= p_amount_minor
      returning promotional_balance_minor into v_balance;
    else
      update public.promotion_wallet_accounts
      set withdrawable_earnings_minor = withdrawable_earnings_minor - p_amount_minor,
          updated_at = pg_catalog.now()
      where user_id = p_user_id and withdrawable_earnings_minor >= p_amount_minor
      returning withdrawable_earnings_minor into v_balance;
    end if;

    if not found then raise exception 'Insufficient wallet balance.'; end if;
  else
    if p_bucket = 'promotional_balance' then
      update public.promotion_wallet_accounts
      set promotional_balance_minor = promotional_balance_minor + p_amount_minor,
          updated_at = pg_catalog.now()
      where user_id = p_user_id
        and promotional_balance_minor <= 9223372036854775807 - p_amount_minor
      returning promotional_balance_minor into v_balance;
    else
      update public.promotion_wallet_accounts
      set withdrawable_earnings_minor = withdrawable_earnings_minor + p_amount_minor,
          updated_at = pg_catalog.now()
      where user_id = p_user_id
        and withdrawable_earnings_minor <= 9223372036854775807 - p_amount_minor
      returning withdrawable_earnings_minor into v_balance;
    end if;

    if not found then raise exception 'Wallet balance would exceed the supported maximum.'; end if;
  end if;

  insert into public.promotion_wallet_transactions (
    user_id, bucket, direction, transaction_type, amount_minor,
    campaign_id, idempotency_key, reference, metadata
  ) values (
    p_user_id, p_bucket, p_direction, p_transaction_type, p_amount_minor,
    p_campaign_id, p_idempotency_key, p_reference, p_metadata
  ) returning * into v_existing;

  return pg_catalog.jsonb_build_object(
    'posted', true, 'replayed', false, 'transaction_id', v_existing.id,
    'amount_minor', v_existing.amount_minor, 'bucket', v_existing.bucket,
    'balance_minor', v_balance
  );
end;
$$;

revoke all on function public.post_promotion_wallet_transaction(uuid,text,text,text,bigint,text,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.post_promotion_wallet_transaction(uuid,text,text,text,bigint,text,uuid,uuid,text,jsonb) to service_role;
