-- Define campaign launch as the first recorded delivery spend.
-- Before first delivery, cancellation returns both budget and commission.
-- After delivery begins, only the unused budget is refundable.
-- Paystack refund outcomes are reconciled asynchronously by signed webhooks.

create table if not exists public.promotion_paystack_refunds (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique references public.boost_campaigns(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  transaction_reference text not null,
  refund_reference text not null unique,
  refund_amount numeric(12,2) not null check (refund_amount > 0),
  commission_reversal_due boolean not null default false,
  status text not null check (status in ('pending','processing','needs_attention','failed','processed')),
  gateway_refund_id bigint,
  failure_reason text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists promotion_paystack_refunds_status_idx
  on public.promotion_paystack_refunds(status, updated_at desc);

alter table public.promotion_paystack_refunds enable row level security;
revoke all on public.promotion_paystack_refunds from public, anon, authenticated;
grant all on public.promotion_paystack_refunds to service_role;

create or replace function public.apply_paystack_promotion_refund_event(
  p_transaction_reference text,
  p_status text,
  p_amount_kes numeric,
  p_currency text
) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  v_refund public.promotion_paystack_refunds%rowtype;
begin
  if coalesce(current_setting('role',true),'') <> 'service_role' then
    raise exception 'Server verification required.';
  end if;
  if p_status not in ('pending','processing','needs-attention','failed','processed') then
    raise exception 'Unsupported Paystack refund status.';
  end if;
  if p_currency <> 'KES' then raise exception 'Unexpected refund currency.'; end if;

  select * into v_refund
  from public.promotion_paystack_refunds
  where transaction_reference=p_transaction_reference
  for update;

  if not found then return false; end if;
  if round(p_amount_kes,2) <> v_refund.refund_amount then
    raise exception 'Refund amount does not match the requested campaign refund.';
  end if;
  if v_refund.status='processed' then return true; end if;

  update public.promotion_paystack_refunds
  set status=case p_status
      when 'needs-attention' then 'needs_attention'
      else p_status
    end,
    processed_at=case when p_status='processed' then now() else processed_at end,
    updated_at=now()
  where id=v_refund.id;

  if p_status='processed' and v_refund.commission_reversal_due then
    update public.promotion_commission_ledger
    set status='reversed', refunded_at=now()
    where campaign_id=v_refund.campaign_id and status='earned';
  end if;

  return true;
end;
$$;
revoke all on function public.apply_paystack_promotion_refund_event(text,text,numeric,text) from public,anon,authenticated;
grant execute on function public.apply_paystack_promotion_refund_event(text,text,numeric,text) to service_role;

create or replace function public.set_boost_campaign_status(p_campaign_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_campaign public.boost_campaigns%rowtype;
  v_budget_refund numeric(12,2);
  v_fee_refund numeric(12,2):=0;
  v_launched boolean;
begin
  select * into v_campaign
  from public.boost_campaigns
  where id=p_campaign_id and owner_id=v_user
  for update;

  if not found then raise exception 'Campaign not found.'; end if;

  if p_action='pause' and v_campaign.status='active' then
    update public.boost_campaigns set status='paused',updated_at=now() where id=p_campaign_id;
  elsif p_action='resume' and v_campaign.status='paused' and v_campaign.ends_at>now() and v_campaign.spent_amount<v_campaign.total_budget then
    update public.boost_campaigns set status='active',updated_at=now() where id=p_campaign_id;
  elsif p_action='cancel' and v_campaign.status in ('active','paused','pending_payment') then
    if v_campaign.status='pending_payment' then
      update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
      return jsonb_build_object('status','cancelled','wallet_refund',0,'refund_note','No payment was captured; no refund is due.');
    end if;

    v_launched := coalesce(v_campaign.spent_amount,0)>0;
    v_budget_refund := greatest(0,v_campaign.total_budget-coalesce(v_campaign.spent_amount,0));

    if v_campaign.payment_method='wallet' then
      if v_budget_refund>0 then
        insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
        values(v_user,'in',v_budget_refund,'Boost campaign refund','Unspent campaign budget returned after cancellation.','KES','Nexora Wallet','completed',now());
      end if;

      if not v_launched then
        select coalesce(commission_amount,0) into v_fee_refund
        from public.promotion_commission_ledger
        where campaign_id=p_campaign_id and status='earned'
        for update;

        if v_fee_refund>0 then
          insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
          values(v_user,'in',v_fee_refund,'Promotion commission reversal','Commission returned because the campaign was cancelled before first delivery.','KES','Nexora Wallet','completed',now());
        end if;

        update public.promotion_commission_ledger
        set status='reversed',refunded_at=now()
        where campaign_id=p_campaign_id and status='earned';
      end if;

      update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
      return jsonb_build_object(
        'status','cancelled',
        'wallet_refund',v_budget_refund+v_fee_refund,
        'budget_refund',v_budget_refund,
        'commission_refund',v_fee_refund,
        'refund_note',case when v_launched
          then 'Unspent campaign budget returned. Commission retained because delivery had started.'
          else 'Campaign cancelled before first delivery. Budget and commission returned.' end
      );
    end if;

    update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
    return jsonb_build_object(
      'status','cancelled',
      'refund_required',true,
      'refund_amount',v_budget_refund+case when v_launched then 0 else v_campaign.platform_fee end,
      'reverse_commission_on_success',not v_launched,
      'refund_note',case when v_launched
        then 'Unused budget requires a verified Paystack refund. Commission is retained because delivery had started.'
        else 'Budget and commission require a verified Paystack refund because delivery had not started.' end
    );
  else
    raise exception 'That campaign action is not available.';
  end if;

  return jsonb_build_object('status',p_action);
end;
$$;
revoke all on function public.set_boost_campaign_status(uuid,text) from public,anon;
grant execute on function public.set_boost_campaign_status(uuid,text) to authenticated;
