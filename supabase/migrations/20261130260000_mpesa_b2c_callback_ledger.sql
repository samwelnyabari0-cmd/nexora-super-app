-- Idempotent Daraja B2C callback ledger. Callback URLs are protected by an unguessable path token.
alter table public.promotion_withdrawal_requests
  add column if not exists originator_conversation_id text,
  add column if not exists provider_conversation_id text,
  add column if not exists provider_transaction_id text;

create unique index if not exists promotion_withdrawal_originator_conversation_uidx
  on public.promotion_withdrawal_requests(originator_conversation_id)
  where originator_conversation_id is not null;

create table if not exists public.promotion_mpesa_b2c_callback_events (
  id bigint generated always as identity primary key,
  withdrawal_id uuid not null references public.promotion_withdrawal_requests(id) on delete restrict,
  originator_conversation_id text not null,
  callback_type text not null check (callback_type in ('result','timeout')),
  result_code integer,
  conversation_id text,
  transaction_id text,
  result_description text,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now(),
  unique (originator_conversation_id, callback_type)
);

alter table public.promotion_mpesa_b2c_callback_events enable row level security;
revoke all on public.promotion_mpesa_b2c_callback_events from public, anon, authenticated;
grant all on public.promotion_mpesa_b2c_callback_events to service_role;

create or replace function public.process_mpesa_b2c_callback(
  p_originator_conversation_id text,
  p_callback_type text,
  p_result_code integer,
  p_conversation_id text,
  p_transaction_id text,
  p_result_description text,
  p_payload_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.promotion_withdrawal_requests%rowtype;
  v_inserted bigint;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_originator_conversation_id is null
    or length(p_originator_conversation_id) > 20
    or p_originator_conversation_id !~ '^NX[A-F0-9]{16}$'
    or p_callback_type not in ('result','timeout')
    or p_payload_sha256 is null
    or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Daraja callback identifiers.';
  end if;
  if p_callback_type = 'result' and (p_result_code is null or p_conversation_id is null) then
    raise exception 'B2C result callback is incomplete.';
  end if;

  select * into v_request
  from public.promotion_withdrawal_requests
  where originator_conversation_id = p_originator_conversation_id
  for update;
  if not found then
    return jsonb_build_object('success',false,'status','unknown_originator');
  end if;

  insert into public.promotion_mpesa_b2c_callback_events(
    withdrawal_id,originator_conversation_id,callback_type,result_code,
    conversation_id,transaction_id,result_description,payload_sha256
  ) values (
    v_request.id,p_originator_conversation_id,p_callback_type,p_result_code,
    p_conversation_id,p_transaction_id,left(coalesce(p_result_description,''),500),p_payload_sha256
  )
  on conflict (originator_conversation_id,callback_type) do nothing
  returning id into v_inserted;

  if v_inserted is null then
    return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status',v_request.status);
  end if;

  if p_callback_type = 'timeout' then
    -- A queue timeout is not proof that money was not sent. Keep funds reserved and await
    -- the authoritative ResultURL callback or manual reconciliation.
    insert into public.promotion_withdrawal_audit_log(
      withdrawal_id,actor_id,previous_state,new_state,reason,metadata
    ) values (
      v_request.id,null,v_request.status,v_request.status,
      'Daraja queue timeout callback received; payout outcome remains unknown.',
      jsonb_build_object('originator_conversation_id',p_originator_conversation_id,
        'conversation_id',p_conversation_id)
    );
    return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status',v_request.status,'outcome_unknown',true);
  end if;

  if p_conversation_id is not null and v_request.provider_conversation_id is not null
    and v_request.provider_conversation_id <> p_conversation_id then
    raise exception 'Daraja conversation identifier mismatch.';
  end if;

  if p_result_code = 0 then
    if p_transaction_id is null or length(trim(p_transaction_id)) < 4 then
      raise exception 'Successful B2C callback is missing its transaction receipt.';
    end if;
    if v_request.status = 'paid' then
      if v_request.provider_reference is distinct from p_transaction_id then
        raise exception 'Conflicting M-Pesa transaction receipt for completed withdrawal.';
      end if;
      return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status','paid');
    end if;
    if v_request.status <> 'processing' then
      raise exception 'Successful B2C callback received for a withdrawal not in processing state.';
    end if;
    update public.promotion_withdrawal_requests
    set status='paid',
        provider_reference=p_transaction_id,
        provider_payout_id=p_transaction_id,
        provider_conversation_id=p_conversation_id,
        provider_transaction_id=p_transaction_id,
        completed_at=now(),
        updated_at=now()
    where id=v_request.id;
    insert into public.promotion_withdrawal_audit_log(
      withdrawal_id,actor_id,previous_state,new_state,reason,metadata
    ) values (
      v_request.id,null,v_request.status,'paid','Daraja confirmed successful B2C payout.',
      jsonb_build_object('originator_conversation_id',p_originator_conversation_id,
        'conversation_id',p_conversation_id,'transaction_id',p_transaction_id)
    );
    return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status','paid');
  end if;

  if v_request.status = 'failed' then
    return jsonb_build_object('success',true,'replayed',true,'withdrawal_id',v_request.id,'status','failed');
  end if;
  if v_request.status not in ('processing','queued') then
    raise exception 'Failed B2C callback received for a withdrawal not awaiting provider completion.';
  end if;
  perform public.fail_promotion_withdrawal(
    v_request.id,
    coalesce(nullif(left(p_result_description,500),''),'Daraja reported B2C payout failure.'),
    'daraja-result:' || p_originator_conversation_id
  );
  update public.promotion_withdrawal_requests
  set provider_conversation_id=p_conversation_id,
      provider_transaction_id=p_transaction_id
  where id=v_request.id;
  return jsonb_build_object('success',true,'replayed',false,'withdrawal_id',v_request.id,'status','failed');
end;
$$;

revoke all on function public.process_mpesa_b2c_callback(text,text,integer,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.process_mpesa_b2c_callback(text,text,integer,text,text,text,text)
  to service_role;
