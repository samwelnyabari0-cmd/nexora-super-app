-- Admin-authorized withdrawal review and liquidity-aware payout state transitions.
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
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_actor_id is null then raise exception 'An authenticated admin actor is required.'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then
    raise exception 'A review reason between 3 and 500 characters is required.';
  end if;

  select * into v_request
  from public.promotion_withdrawal_requests
  where id = p_withdrawal_id
  for update;
  if not found then raise exception 'Withdrawal request not found.'; end if;

  if p_action = 'approve' then
    if v_request.status <> 'held_for_review' then raise exception 'Only held withdrawals can be approved.'; end if;
    v_next := 'pending';
    update public.promotion_withdrawal_requests
    set status=v_next, hold_reason=null, reviewed_at=now(), updated_at=now()
    where id=v_request.id;
  elsif p_action = 'dispatch' then
    if v_request.status not in ('pending','queued') then raise exception 'Only pending or queued withdrawals can be dispatched.'; end if;
    if p_available_float_minor is null or p_available_float_minor < 0 then
      raise exception 'A valid current payout float balance is required.';
    end if;
    if p_available_float_minor < v_request.payout_amount_minor then
      v_next := 'queued';
      update public.promotion_withdrawal_requests
      set status=v_next, updated_at=now()
      where id=v_request.id;
    else
      v_next := 'processing';
      update public.promotion_withdrawal_requests
      set status=v_next, processed_at=coalesce(processed_at,now()),
          provider_reference=coalesce(p_provider_reference,provider_reference), updated_at=now()
      where id=v_request.id;
    end if;
  elsif p_action = 'complete' then
    if v_request.status = 'paid' then
      if p_provider_reference is not null and v_request.provider_reference is distinct from p_provider_reference then
        raise exception 'Completed withdrawal provider reference mismatch.';
      end if;
      return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status','paid');
    end if;
    if v_request.status <> 'processing' then raise exception 'Only processing withdrawals can be completed.'; end if;
    if p_provider_reference is null or length(trim(p_provider_reference)) < 4 then
      raise exception 'Provider payout reference is required.';
    end if;
    v_next := 'paid';
    update public.promotion_withdrawal_requests
    set status=v_next, provider_reference=p_provider_reference,
        completed_at=now(), updated_at=now()
    where id=v_request.id;
  elsif p_action = 'hold' then
    if v_request.status not in ('pending','queued') then raise exception 'Only pending or queued withdrawals can be held.'; end if;
    v_next := 'held_for_review';
    update public.promotion_withdrawal_requests
    set status=v_next, hold_reason=left(p_reason,500), updated_at=now()
    where id=v_request.id;
  else
    raise exception 'Unsupported withdrawal action.';
  end if;

  insert into public.promotion_withdrawal_audit_log(
    withdrawal_id,actor_id,previous_state,new_state,reason,metadata
  ) values (
    v_request.id,p_actor_id,v_request.status,v_next,p_reason,
    jsonb_build_object('action',p_action,'available_float_minor',p_available_float_minor,
      'provider_reference',p_provider_reference)
  );
  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status',v_next);
end;
$$;
revoke all on function public.transition_promotion_withdrawal(uuid,text,uuid,text,bigint,text)
  from public, anon, authenticated;
grant execute on function public.transition_promotion_withdrawal(uuid,text,uuid,text,bigint,text)
  to service_role;
