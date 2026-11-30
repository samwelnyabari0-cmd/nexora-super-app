-- Preserve the KYC gate at the final database boundary and expose it to admins.
create or replace function public.get_promotion_withdrawal_admin_queue(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then raise exception 'Service role required.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then raise exception 'Invalid withdrawal queue page size.'; end if;
  select coalesce(jsonb_agg(row_to_json(q)::jsonb order by q.requested_at asc),'[]'::jsonb)
  into v_rows
  from (
    select id,user_id,method,destination_snapshot,
      requested_amount_minor::text as requested_amount_minor,
      fee_amount_minor::text as fee_amount_minor,
      payout_amount_minor::text as payout_amount_minor,
      currency,status,hold_reason,provider_reference,
      identity_check_required,requested_at,reviewed_at,processed_at,completed_at
    from public.promotion_withdrawal_requests
    where status in ('pending','held_for_review','processing','queued')
    order by requested_at asc limit p_limit
  ) q;
  return jsonb_build_object(
    'withdrawals',v_rows,
    'counts',(select jsonb_build_object(
      'pending',count(*) filter(where status='pending'),
      'held_for_review',count(*) filter(where status='held_for_review'),
      'processing',count(*) filter(where status='processing'),
      'queued',count(*) filter(where status='queued')
    ) from public.promotion_withdrawal_requests),
    'generated_at',now()
  );
end; $$;
revoke all on function public.get_promotion_withdrawal_admin_queue(integer) from public,anon,authenticated;
grant execute on function public.get_promotion_withdrawal_admin_queue(integer) to service_role;

create or replace function public.prepare_promotion_mpesa_b2c_dispatch(
  p_withdrawal_id uuid,p_actor_id uuid,p_reason text,p_originator_conversation_id text,p_available_float_minor bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request public.promotion_withdrawal_requests%rowtype;
  v_destination public.promotion_payout_destinations%rowtype;
  v_identity_verified boolean;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then raise exception 'Service role required.'; end if;
  if p_actor_id is null or public.is_platform_admin(p_actor_id) is distinct from true then raise exception 'Nexora administrator access required.'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then raise exception 'A dispatch reason between 3 and 500 characters is required.'; end if;
  if p_originator_conversation_id is null or p_originator_conversation_id !~ '^NX[A-F0-9]{16}$' then raise exception 'Invalid originator conversation identifier.'; end if;
  select * into v_request from public.promotion_withdrawal_requests where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found.'; end if;
  if v_request.status not in ('pending','queued') then raise exception 'Only pending or queued withdrawals can be dispatched.'; end if;
  if v_request.method <> 'mpesa' then raise exception 'This withdrawal is not an M-Pesa payout.'; end if;
  if v_request.originator_conversation_id is not null then raise exception 'A Daraja attempt already exists. Reconcile it; do not retry.'; end if;
  if v_request.payout_amount_minor <= 0 or mod(v_request.payout_amount_minor,100) <> 0 then raise exception 'B2C payouts must be a whole KES amount.'; end if;
  if p_available_float_minor is null or p_available_float_minor < v_request.payout_amount_minor then raise exception 'Insufficient verified payout float.'; end if;

  select coalesce((select decision='verified' from public.promotion_identity_verification_reviews
    where user_id=v_request.user_id order by created_at desc,id desc limit 1),false)
  into v_identity_verified;
  if v_request.identity_check_required and not v_identity_verified then
    raise exception 'Identity verification is required before payout dispatch.';
  end if;

  select * into v_destination from public.promotion_payout_destinations
  where id=v_request.destination_id and user_id=v_request.user_id and method='mpesa'
    and is_active and verified_at is not null and destination_ciphertext is not null
  for update;
  if not found then raise exception 'The linked M-Pesa destination is not active, verified, and encrypted.'; end if;

  update public.promotion_withdrawal_requests set status='processing',
    originator_conversation_id=p_originator_conversation_id,
    processed_at=coalesce(processed_at,now()),updated_at=now()
  where id=v_request.id;

  insert into public.promotion_withdrawal_audit_log(withdrawal_id,actor_id,previous_state,new_state,reason,metadata)
  values(v_request.id,p_actor_id,v_request.status,'processing',trim(p_reason),
    jsonb_build_object('action','prepare_daraja_b2c_sandbox_dispatch',
      'originator_conversation_id',p_originator_conversation_id,
      'sandbox_simulated_float_minor',p_available_float_minor,
      'identity_check_required',v_request.identity_check_required,
      'identity_verified',v_identity_verified));

  return jsonb_build_object('success',true,'withdrawal_id',v_request.id,'status','processing',
    'originator_conversation_id',p_originator_conversation_id,'payout_amount_minor',v_request.payout_amount_minor::text);
end; $$;
revoke all on function public.prepare_promotion_mpesa_b2c_dispatch(uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.prepare_promotion_mpesa_b2c_dispatch(uuid,uuid,text,text,bigint) to service_role;
