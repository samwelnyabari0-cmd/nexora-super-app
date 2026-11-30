-- Ensure a later rejected/pending review revokes an earlier verified identity decision.
create or replace function public.request_promotion_withdrawal(
  p_user_id uuid,
  p_destination_id uuid,
  p_requested_amount_minor bigint,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_destination public.promotion_payout_destinations%rowtype;
  v_fee bigint;
  v_payout bigint;
  v_status text;
  v_request public.promotion_withdrawal_requests%rowtype;
  v_wallet jsonb;
  v_count bigint;
  v_cumulative_minor bigint;
  v_kyc_required boolean;
  v_identity_verified boolean;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then raise exception 'Service role required.'; end if;
  if p_user_id is null or p_destination_id is null then raise exception 'User and payout destination are required.'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception 'Valid idempotency key required.'; end if;

  select * into v_destination from public.promotion_payout_destinations
  where id=p_destination_id and user_id=p_user_id and is_active and verified_at is not null for update;
  if not found then raise exception 'Choose an active, verified payout destination.'; end if;

  select fee_amount_minor,payout_amount_minor into v_fee,v_payout
  from public.quote_promotion_withdrawal_fee(v_destination.method,p_requested_amount_minor);

  select * into v_request from public.promotion_withdrawal_requests where idempotency_key=p_idempotency_key;
  if found then
    if v_request.user_id<>p_user_id or v_request.destination_id<>p_destination_id
      or v_request.requested_amount_minor<>p_requested_amount_minor
      or v_request.fee_amount_minor<>v_fee or v_request.payout_amount_minor<>v_payout then
      raise exception 'Idempotency key replay does not match the original withdrawal.';
    end if;
    return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,
      'status',v_request.status,'requested_amount_minor',v_request.requested_amount_minor,
      'fee_amount_minor',v_request.fee_amount_minor,'payout_amount_minor',v_request.payout_amount_minor,
      'identity_check_required',v_request.identity_check_required);
  end if;

  select count(*) into v_count from public.promotion_withdrawal_requests
  where user_id=p_user_id and status in ('pending','held_for_review','processing','queued');
  if v_count>=3 then raise exception 'You already have three withdrawals awaiting completion.'; end if;

  select coalesce(sum(requested_amount_minor) filter (
    where status in ('paid','processing','queued','pending','held_for_review')
  ),0)+p_requested_amount_minor
  into v_cumulative_minor
  from public.promotion_withdrawal_requests where user_id=p_user_id;

  v_kyc_required := v_cumulative_minor>=10000000;
  select coalesce((
    select decision='verified'
    from public.promotion_identity_verification_reviews
    where user_id=p_user_id
    order by created_at desc,id desc
    limit 1
  ),false) into v_identity_verified;

  v_status := case
    when p_requested_amount_minor>=5000000 then 'held_for_review'
    when v_kyc_required and not v_identity_verified then 'held_for_review'
    else 'pending'
  end;

  v_wallet := public.post_promotion_wallet_transaction(
    p_user_id,'withdrawable_earnings','debit','reward_withdrawal',
    p_requested_amount_minor,'withdrawal_reserve:'||md5(p_idempotency_key),
    p_user_id,null,p_idempotency_key,
    jsonb_build_object('purpose','withdrawal_reservation','fee_minor',v_fee,
      'payout_minor',v_payout,'security_hold',v_status='held_for_review',
      'identity_check_required',v_kyc_required)
  );

  insert into public.promotion_withdrawal_requests(
    user_id,destination_id,method,destination_snapshot,requested_amount_minor,
    fee_amount_minor,payout_amount_minor,status,hold_reason,identity_check_required,idempotency_key
  ) values (
    p_user_id,v_destination.id,v_destination.method,
    jsonb_build_object('method',v_destination.method,'label',v_destination.display_label,
      'last4',v_destination.destination_last4,'provider_code',v_destination.provider_code),
    p_requested_amount_minor,v_fee,v_payout,v_status,
    case
      when v_kyc_required and not v_identity_verified then 'Full identity verification required at cumulative KES 100,000.'
      when v_status='held_for_review' then 'Security review required for withdrawals of KES 50,000 or more.'
      else null
    end,
    v_kyc_required,p_idempotency_key
  ) returning * into v_request;

  insert into public.promotion_withdrawal_audit_log(withdrawal_id,actor_id,previous_state,new_state,reason,metadata)
  values(v_request.id,p_user_id,null,v_status,'Withdrawal request created',
    jsonb_build_object('requested_amount_minor',p_requested_amount_minor,'fee_amount_minor',v_fee,
      'payout_amount_minor',v_payout,'identity_check_required',v_kyc_required,
      'cumulative_requested_minor',v_cumulative_minor));

  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,
    'status',v_request.status,'identity_check_required',v_request.identity_check_required,
    'requested_amount_minor',p_requested_amount_minor,'fee_amount_minor',v_fee,'payout_amount_minor',v_payout);
end;
$$;
revoke all on function public.request_promotion_withdrawal(uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.request_promotion_withdrawal(uuid,uuid,bigint,text) to service_role;

create or replace function public.transition_promotion_withdrawal(
  p_withdrawal_id uuid,
  p_action text,
  p_actor_id uuid,
  p_reason text,
  p_available_float_minor bigint default null,
  p_provider_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.promotion_withdrawal_requests%rowtype;
  v_next text;
  v_identity_verified boolean;
begin
  if coalesce(current_setting('role',true),'')<>'service_role' then raise exception 'Service role required.'; end if;
  if p_actor_id is null then raise exception 'An authenticated admin actor is required.'; end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 then raise exception 'A review reason between 3 and 500 characters is required.'; end if;
  select * into v_request from public.promotion_withdrawal_requests where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found.'; end if;

  select coalesce((
    select decision='verified'
    from public.promotion_identity_verification_reviews
    where user_id=v_request.user_id
    order by created_at desc,id desc
    limit 1
  ),false) into v_identity_verified;

  if p_action='approve' then
    if v_request.status<>'held_for_review' then raise exception 'Only held withdrawals can be approved.'; end if;
    if v_request.identity_check_required and not v_identity_verified then
      raise exception 'Full identity verification must be approved before this withdrawal can be released.';
    end if;
    v_next:='pending';
    update public.promotion_withdrawal_requests set status=v_next,hold_reason=null,reviewed_at=now(),updated_at=now() where id=v_request.id;
  elsif p_action='dispatch' then
    if v_request.status not in ('pending','queued') then raise exception 'Only pending or queued withdrawals can be dispatched.'; end if;
    if v_request.identity_check_required and not v_identity_verified then raise exception 'Identity verification is required before payout dispatch.'; end if;
    if p_available_float_minor is null or p_available_float_minor<0 then raise exception 'A valid current payout float balance is required.'; end if;
    if p_available_float_minor<v_request.payout_amount_minor then
      v_next:='queued';
      update public.promotion_withdrawal_requests set status=v_next,updated_at=now() where id=v_request.id;
    else
      v_next:='processing';
      update public.promotion_withdrawal_requests set status=v_next,processed_at=coalesce(processed_at,now()),
        provider_reference=coalesce(p_provider_reference,provider_reference),updated_at=now() where id=v_request.id;
    end if;
  elsif p_action='complete' then
    if v_request.status='paid' then
      if p_provider_reference is not null and v_request.provider_reference is distinct from p_provider_reference then raise exception 'Completed withdrawal provider reference mismatch.'; end if;
      return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status','paid');
    end if;
    if v_request.status<>'processing' then raise exception 'Only processing withdrawals can be completed.'; end if;
    if p_provider_reference is null or length(trim(p_provider_reference))<4 then raise exception 'Provider payout reference is required.'; end if;
    v_next:='paid';
    update public.promotion_withdrawal_requests set status=v_next,provider_reference=p_provider_reference,completed_at=now(),updated_at=now() where id=v_request.id;
  elsif p_action='hold' then
    if v_request.status not in ('pending','queued') then raise exception 'Only pending or queued withdrawals can be held.'; end if;
    v_next:='held_for_review';
    update public.promotion_withdrawal_requests set status=v_next,hold_reason=left(p_reason,500),updated_at=now() where id=v_request.id;
  else
    raise exception 'Unsupported withdrawal action.';
  end if;

  insert into public.promotion_withdrawal_audit_log(withdrawal_id,actor_id,previous_state,new_state,reason,metadata)
  values(v_request.id,p_actor_id,v_request.status,v_next,p_reason,
    jsonb_build_object('action',p_action,'available_float_minor',p_available_float_minor,'provider_reference',p_provider_reference,
      'identity_check_required',v_request.identity_check_required,'identity_verified',v_identity_verified));
  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status',v_next);
end;
$$;
revoke all on function public.transition_promotion_withdrawal(uuid,text,uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.transition_promotion_withdrawal(uuid,text,uuid,text,bigint,text) to service_role;
