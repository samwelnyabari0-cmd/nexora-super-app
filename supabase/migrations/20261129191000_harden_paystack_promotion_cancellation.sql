-- Prevent authenticated clients from cancelling Paystack campaigns without the
-- server-side refund workflow. The server validates ownership before calling
-- the service-role-only preparation RPC.

create or replace function public.prepare_paystack_boost_campaign_cancellation(
  p_campaign_id uuid,
  p_owner_id uuid
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_campaign public.boost_campaigns%rowtype;
  v_launched boolean;
  v_refund numeric(12,2);
begin
  if coalesce(current_setting('role',true),'') <> 'service_role' then
    raise exception 'Server verification required.';
  end if;

  select * into v_campaign
  from public.boost_campaigns
  where id=p_campaign_id and owner_id=p_owner_id
  for update;

  if not found then raise exception 'Campaign not found.'; end if;
  if v_campaign.payment_method <> 'paystack' then
    raise exception 'This cancellation workflow is only for Paystack campaigns.';
  end if;

  if v_campaign.status='pending_payment' then
    update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
    return jsonb_build_object('status','cancelled','refund_required',false,'refund_amount',0,
      'reverse_commission_on_success',false,'refund_note','No payment was captured; no refund is due.');
  end if;

  if v_campaign.status not in ('active','paused','cancelled') then
    raise exception 'That campaign cannot be cancelled in its current state.';
  end if;

  v_launched := coalesce(v_campaign.spent_amount,0)>0;
  v_refund := greatest(0,v_campaign.total_budget-coalesce(v_campaign.spent_amount,0))
    + case when v_launched then 0 else coalesce(v_campaign.platform_fee,0) end;

  if v_campaign.status in ('active','paused') then
    update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
  end if;

  return jsonb_build_object(
    'status','cancelled',
    'refund_required',v_refund>0 and v_campaign.payment_reference is not null,
    'refund_amount',v_refund,
    'reverse_commission_on_success',not v_launched,
    'refund_note',case when v_launched
      then 'Unused budget requires a verified Paystack refund. Commission is retained because delivery had started.'
      else 'Budget and commission require a verified Paystack refund because delivery had not started.' end
  );
end;
$$;
revoke all on function public.prepare_paystack_boost_campaign_cancellation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_paystack_boost_campaign_cancellation(uuid,uuid) to service_role;

create or replace function public.set_boost_campaign_status(p_campaign_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_campaign public.boost_campaigns%rowtype;
  v_budget_refund numeric(12,2);
  v_fee_refund numeric(12,2):=0;
  v_launched boolean;
begin
  select * into v_campaign from public.boost_campaigns
  where id=p_campaign_id and owner_id=v_user for update;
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
    if v_campaign.payment_method='paystack' then
      raise exception 'Paystack campaigns must be cancelled through the secure gateway refund workflow.';
    end if;

    v_launched:=coalesce(v_campaign.spent_amount,0)>0;
    v_budget_refund:=greatest(0,v_campaign.total_budget-coalesce(v_campaign.spent_amount,0));
    if v_campaign.payment_method='wallet' then
      if v_budget_refund>0 then
        insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
        values(v_user,'in',v_budget_refund,'Boost campaign refund','Unspent campaign budget returned after cancellation.','KES','Nexora Wallet','completed',now());
      end if;
      if not v_launched then
        select coalesce(commission_amount,0) into v_fee_refund
        from public.promotion_commission_ledger
        where campaign_id=p_campaign_id and status='earned' for update;
        if v_fee_refund>0 then
          insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
          values(v_user,'in',v_fee_refund,'Promotion commission reversal','Commission returned because the campaign was cancelled before first delivery.','KES','Nexora Wallet','completed',now());
        end if;
        update public.promotion_commission_ledger set status='reversed',refunded_at=now()
        where campaign_id=p_campaign_id and status='earned';
      end if;
      update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
      return jsonb_build_object('status','cancelled','wallet_refund',v_budget_refund+v_fee_refund,
        'budget_refund',v_budget_refund,'commission_refund',v_fee_refund,
        'refund_note',case when v_launched
          then 'Unspent campaign budget returned. Commission retained because delivery had started.'
          else 'Campaign cancelled before first delivery. Budget and commission returned.' end);
    end if;
  else
    raise exception 'That campaign action is not available.';
  end if;
  return jsonb_build_object('status',p_action);
end;
$$;
revoke all on function public.set_boost_campaign_status(uuid,text) from public,anon;
grant execute on function public.set_boost_campaign_status(uuid,text) to authenticated;
