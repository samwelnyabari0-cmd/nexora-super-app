-- Atomic, administrator-authorized preparation for one Daraja Sandbox B2C attempt.
-- This does not send money. The server calls Daraja only after this transaction commits.
create or replace function public.prepare_promotion_mpesa_b2c_dispatch(
  p_withdrawal_id uuid,
  p_actor_id uuid,
  p_reason text,
  p_originator_conversation_id text,
  p_available_float_minor bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.promotion_withdrawal_requests%rowtype;
  v_destination public.promotion_payout_destinations%rowtype;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_actor_id is null or public.is_platform_admin(p_actor_id) is distinct from true then
    raise exception 'Nexora administrator access required.';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then
    raise exception 'A dispatch reason between 3 and 500 characters is required.';
  end if;
  if p_originator_conversation_id is null
    or p_originator_conversation_id !~ '^NX[A-F0-9]{16}$' then
    raise exception 'Invalid originator conversation identifier.';
  end if;

  select * into v_request
  from public.promotion_withdrawal_requests
  where id = p_withdrawal_id
  for update;
  if not found then raise exception 'Withdrawal request not found.'; end if;
  if v_request.status not in ('pending','queued') then
    raise exception 'Only pending or queued withdrawals can be dispatched.';
  end if;
  if v_request.method <> 'mpesa' then raise exception 'This withdrawal is not an M-Pesa payout.'; end if;
  if v_request.originator_conversation_id is not null then
    raise exception 'A Daraja attempt already exists. Reconcile it; do not retry.';
  end if;
  if v_request.payout_amount_minor <= 0 or mod(v_request.payout_amount_minor,100) <> 0 then
    raise exception 'B2C payouts must be a whole KES amount.';
  end if;
  if p_available_float_minor is null or p_available_float_minor < v_request.payout_amount_minor then
    raise exception 'Insufficient verified payout float.';
  end if;

  select * into v_destination
  from public.promotion_payout_destinations
  where id = v_request.destination_id
    and user_id = v_request.user_id
    and method = 'mpesa'
    and is_active
    and verified_at is not null
    and destination_ciphertext is not null
  for update;
  if not found then
    raise exception 'The linked M-Pesa destination is not active, verified, and encrypted.';
  end if;

  update public.promotion_withdrawal_requests
  set status='processing',
      originator_conversation_id=p_originator_conversation_id,
      processed_at=coalesce(processed_at,now()),
      updated_at=now()
  where id=v_request.id;

  insert into public.promotion_withdrawal_audit_log(
    withdrawal_id,actor_id,previous_state,new_state,reason,metadata
  ) values (
    v_request.id,p_actor_id,v_request.status,'processing',trim(p_reason),
    jsonb_build_object(
      'action','prepare_daraja_b2c_sandbox_dispatch',
      'originator_conversation_id',p_originator_conversation_id,
      'sandbox_simulated_float_minor',p_available_float_minor
    )
  );

  return jsonb_build_object(
    'success',true,
    'withdrawal_id',v_request.id,
    'status','processing',
    'originator_conversation_id',p_originator_conversation_id,
    'payout_amount_minor',v_request.payout_amount_minor::text
  );
end;
$$;

revoke all on function public.prepare_promotion_mpesa_b2c_dispatch(uuid,uuid,text,text,bigint)
  from public,anon,authenticated;
grant execute on function public.prepare_promotion_mpesa_b2c_dispatch(uuid,uuid,text,text,bigint)
  to service_role;
