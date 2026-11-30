-- Permit the advertiser to be the ledger beneficiary only for the
-- explicit unused-pool return entry. All promoter reward entries still
-- require a distinct promoter identity.
-- Atomic, idempotent posting into the three distinct promotion ledgers.
-- This RPC is server-only. Each operation and ledger row commit or roll back together.

create or replace function public.post_promotion_ledger_entry(
  p_ledger text,
  p_campaign_id uuid,
  p_owner_id uuid,
  p_entry_type text,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_promoter_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operation_type text;
  v_expected jsonb;
  v_existing public.promotion_financial_operations%rowtype;
  v_operation_inserted boolean := false;
  v_ledger_id uuid;
  v_campaign_owner uuid;
  v_campaign_goal text;
  v_available_reward_minor bigint;
  v_wallet_result jsonb;
begin
  if p_ledger not in ('regular_revenue', 'pin_commission', 'reward_liability') then
    raise exception 'Unsupported promotion ledger';
  end if;
  if p_campaign_id is null or p_owner_id is null then
    raise exception 'Campaign and owner are required';
  end if;
  if p_amount_minor is null or p_amount_minor = 0 then
    raise exception 'Ledger amount must be a non-zero integer minor-unit amount';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    raise exception 'Idempotency key must contain 8 to 200 characters';
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Ledger metadata must be a JSON object';
  end if;

  select c.owner_id, c.goal into v_campaign_owner, v_campaign_goal
  from public.boost_campaigns c
  where c.id = p_campaign_id
  for update;

  if not found or v_campaign_owner <> p_owner_id then
    raise exception 'Campaign owner does not match the ledger posting';
  end if;
  if p_ledger = 'regular_revenue' and v_campaign_goal = 'pin' then
    raise exception 'Regular promotion revenue cannot be posted to a Sponsored Pin campaign';
  end if;
  if p_ledger in ('pin_commission', 'reward_liability') and v_campaign_goal <> 'pin' then
    raise exception 'Sponsored Pin ledgers require a Sponsored Pin campaign';
  end if;

  if p_ledger = 'regular_revenue' then
    if p_promoter_id is not null or
       p_entry_type not in ('revenue_recognized', 'revenue_reversed') or
       (p_entry_type = 'revenue_recognized' and p_amount_minor <= 0) or
       (p_entry_type = 'revenue_reversed' and p_amount_minor >= 0) then
      raise exception 'Invalid regular promotion revenue entry';
    end if;
    v_operation_type := 'regular_promotion_revenue';
  elsif p_ledger = 'pin_commission' then
    if p_promoter_id is not null or
       p_entry_type not in ('commission_earned', 'commission_reversed') or
       (p_entry_type = 'commission_earned' and p_amount_minor <= 0) or
       (p_entry_type = 'commission_reversed' and p_amount_minor >= 0) then
      raise exception 'Invalid Sponsored Pin commission entry';
    end if;
    v_operation_type := 'sponsored_pin_commission';
  else
    if p_promoter_id is null or (p_entry_type <> 'reward_returned_to_owner' and p_promoter_id = p_owner_id) or
       p_entry_type not in ('reward_accrued', 'reward_settled', 'reward_voided', 'reward_returned_to_owner') or
       (p_entry_type = 'reward_accrued' and p_amount_minor <= 0) or
       (p_entry_type <> 'reward_accrued' and p_amount_minor >= 0) then
      raise exception 'Invalid promoter reward liability entry';
    end if;
    v_operation_type := case
      when p_entry_type = 'reward_accrued' then 'promoter_reward_accrual'
      else 'promoter_reward_settlement'
    end;
  end if;

  v_expected := jsonb_build_object(
    'ledger', p_ledger,
    'owner_id', p_owner_id,
    'promoter_id', p_promoter_id,
    'entry_type', p_entry_type,
    'amount_minor', p_amount_minor,
    'metadata', p_metadata
  );

  insert into public.promotion_financial_operations (
    idempotency_key, operation_type, campaign_id, actor_id, metadata
  ) values (
    p_idempotency_key, v_operation_type, p_campaign_id,
    coalesce(p_promoter_id, p_owner_id), v_expected
  )
  on conflict (idempotency_key) do nothing;

  v_operation_inserted := found;

  if not v_operation_inserted then
    select * into v_existing
    from public.promotion_financial_operations
    where idempotency_key = p_idempotency_key;

    if v_existing.operation_type <> v_operation_type
       or v_existing.campaign_id <> p_campaign_id
       or v_existing.actor_id <> coalesce(p_promoter_id, p_owner_id)
       or v_existing.metadata <> v_expected then
      raise exception 'Idempotency key was already used with a different ledger posting';
    end if;

    if p_ledger = 'regular_revenue' then
      select id into v_ledger_id from public.regular_promotion_revenue_ledger
      where idempotency_key = p_idempotency_key;
    elsif p_ledger = 'pin_commission' then
      select id into v_ledger_id from public.sponsored_pin_commission_ledger
      where idempotency_key = p_idempotency_key;
    else
      select id into v_ledger_id from public.promoter_reward_liability_ledger
      where idempotency_key = p_idempotency_key;
    end if;

    if v_ledger_id is null then
      raise exception 'Idempotency registry exists without its ledger posting';
    end if;
    return v_ledger_id;
  end if;

  if p_ledger = 'reward_liability' and p_entry_type not in ('reward_accrued', 'reward_returned_to_owner') then
    select coalesce(sum(l.amount_minor), 0)::bigint into v_available_reward_minor
    from public.promoter_reward_liability_ledger l
    where l.campaign_id = p_campaign_id and l.promoter_id = p_promoter_id;

    if v_available_reward_minor < abs(p_amount_minor) then
      raise exception 'Reward release exceeds the promoter outstanding liability';
    end if;
  end if;

  if p_ledger = 'regular_revenue' then
    insert into public.regular_promotion_revenue_ledger (
      campaign_id, owner_id, entry_type, amount_minor, idempotency_key, metadata
    ) values (
      p_campaign_id, p_owner_id, p_entry_type, p_amount_minor, p_idempotency_key, p_metadata
    ) returning id into v_ledger_id;
  elsif p_ledger = 'pin_commission' then
    insert into public.sponsored_pin_commission_ledger (
      campaign_id, owner_id, entry_type, amount_minor, idempotency_key, metadata
    ) values (
      p_campaign_id, p_owner_id, p_entry_type, p_amount_minor, p_idempotency_key, p_metadata
    ) returning id into v_ledger_id;
  else
    insert into public.promoter_reward_liability_ledger (
      campaign_id, promoter_id, entry_type, amount_minor, idempotency_key, metadata
    ) values (
      p_campaign_id, p_promoter_id, p_entry_type, p_amount_minor, p_idempotency_key, p_metadata
    ) returning id into v_ledger_id;

    if p_entry_type = 'reward_settled' then
      v_wallet_result := public.post_promotion_wallet_transaction(
        p_promoter_id,
        'withdrawable_earnings',
        'credit',
        'promoter_reward',
        abs(p_amount_minor),
        'pin_reward:' || md5(p_idempotency_key),
        p_owner_id,
        p_campaign_id,
        p_idempotency_key,
        p_metadata
      );
    elsif p_entry_type = 'reward_returned_to_owner' then
      v_wallet_result := public.post_promotion_wallet_transaction(
        p_owner_id,
        'promotional_balance',
        'credit',
        'campaign_refund',
        abs(p_amount_minor),
        'pin_return:' || md5(p_idempotency_key),
        p_owner_id,
        p_campaign_id,
        p_idempotency_key,
        p_metadata
      );
    end if;
  end if;

  return v_ledger_id;
end;
$$;

revoke all on function public.post_promotion_ledger_entry(text, uuid, uuid, text, bigint, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.post_promotion_ledger_entry(text, uuid, uuid, text, bigint, text, uuid, jsonb)
  to service_role;
