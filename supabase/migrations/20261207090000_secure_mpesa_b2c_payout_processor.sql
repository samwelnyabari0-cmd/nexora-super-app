-- Secure, explicitly approved M-Pesa B2C payout processing.
-- This migration is intentionally not applied to production by this change.

alter table public.creator_payouts
  add column if not exists destination_id uuid
  references public.creator_payout_destinations(id) on delete restrict;

create index if not exists creator_payouts_destination_id_idx
  on public.creator_payouts(destination_id);

create or replace function public.attach_creator_payout_destination()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_destination_id uuid;
begin
  if new.payout_channel <> 'M-Pesa_Daraja' or new.destination_id is not null then
    return new;
  end if;

  select d.id into v_destination_id
  from public.creator_payout_destinations d
  where d.creator_id = new.creator_id
    and d.provider = new.payout_channel
    and d.destination_last4 = new.destination_last4
    and d.is_verified = true
  order by d.verified_at desc nulls last, d.created_at desc
  limit 1;

  if v_destination_id is null then
    raise exception 'A verified payout destination matching this request is required.';
  end if;

  new.destination_id := v_destination_id;
  return new;
end;
$$;

drop trigger if exists creator_payout_attach_destination on public.creator_payouts;
create trigger creator_payout_attach_destination
before insert on public.creator_payouts
for each row execute function public.attach_creator_payout_destination();

create or replace function public.admin_approve_creator_mpesa_payout(
  p_admin_user_id uuid,
  p_payout_id uuid,
  p_review_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.creator_payouts%rowtype;
  v_job public.creator_payout_jobs%rowtype;
begin
  if p_admin_user_id is null or not public.is_platform_super_admin(p_admin_user_id) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_payout_id is null then
    raise exception 'Payout ID is required.' using errcode = '22023';
  end if;
  if p_review_note is null or length(btrim(p_review_note)) < 5 or length(p_review_note) > 2000 then
    raise exception 'A review note of 5 to 2000 characters is required.' using errcode = '22023';
  end if;

  select * into v_payout
  from public.creator_payouts
  where id = p_payout_id
  for update;
  if not found then raise exception 'Payout request not found.' using errcode = 'P0002'; end if;

  select * into v_job
  from public.creator_payout_jobs
  where payout_id = p_payout_id
  for update;
  if not found then raise exception 'Payout job not found.' using errcode = 'P0002'; end if;

  if v_payout.status <> 'pending' or v_job.status <> 'needs_review' then
    raise exception 'Only pending payouts awaiting review can be approved.' using errcode = '22023';
  end if;
  if v_payout.payout_channel <> 'M-Pesa_Daraja' then
    raise exception 'This approval path is restricted to M-Pesa Daraja payouts.' using errcode = '22023';
  end if;
  if v_payout.amount <> trunc(v_payout.amount) then
    raise exception 'Safaricom B2C payouts must be whole KES amounts.' using errcode = '22023';
  end if;
  if v_payout.destination_id is null or not exists (
    select 1 from public.creator_payout_destinations d
    where d.id = v_payout.destination_id
      and d.creator_id = v_payout.creator_id
      and d.provider = 'M-Pesa_Daraja'
      and d.is_verified = true
  ) then
    raise exception 'A verified M-Pesa destination is required.' using errcode = '22023';
  end if;

  update public.creator_payout_jobs
  set status = 'queued',
      available_at = now(),
      last_error_code = null,
      last_error_message = left(btrim(p_review_note), 2000),
      updated_at = now()
  where payout_id = p_payout_id;

  insert into public.platform_admin_audit_logs(
    actor_id, action, category, target_type, target_id, summary, metadata
  ) values (
    p_admin_user_id,
    'creator_mpesa_payout_approved',
    'finance',
    'creator_payout',
    p_payout_id::text,
    'Creator M-Pesa payout explicitly approved for sandbox/production processor queue.',
    jsonb_build_object(
      'creator_id', v_payout.creator_id,
      'amount_kes', v_payout.amount,
      'destination_id', v_payout.destination_id,
      'destination_last4', v_payout.destination_last4,
      'review_note', btrim(p_review_note)
    )
  );

  return jsonb_build_object('success', true, 'payout_id', p_payout_id, 'queue_status', 'queued', 'transfer_sent', false);
end;
$$;

create or replace function public.claim_creator_mpesa_payout_job(p_worker_id text)
returns table (
  job_id uuid,
  payout_id uuid,
  creator_id uuid,
  amount numeric,
  destination_id uuid,
  idempotency_key uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_worker_id is null or length(btrim(p_worker_id)) < 8 or length(p_worker_id) > 120 then
    raise exception 'Invalid worker identifier.' using errcode = '22023';
  end if;

  return query
  with candidate as (
    select j.id
    from public.creator_payout_jobs j
    join public.creator_payouts p on p.id = j.payout_id
    where j.status = 'queued'
      and j.available_at <= now()
      and p.status = 'pending'
      and p.payout_channel = 'M-Pesa_Daraja'
      and p.destination_id is not null
    order by j.created_at
    for update of j, p skip locked
    limit 1
  ),
  claimed as (
    update public.creator_payout_jobs j
    set status = 'processing',
        attempts = j.attempts + 1,
        locked_at = now(),
        locked_by = p_worker_id,
        updated_at = now()
    from candidate c
    where j.id = c.id
    returning j.id, j.payout_id, j.idempotency_key
  ),
  payout_update as (
    update public.creator_payouts p
    set status = 'processing'
    from claimed c
    where p.id = c.payout_id and p.status = 'pending'
    returning p.id, p.creator_id, p.amount, p.destination_id
  )
  select c.id, c.payout_id, pu.creator_id, pu.amount, pu.destination_id, c.idempotency_key
  from claimed c join payout_update pu on pu.id = c.payout_id;
end;
$$;

create or replace function public.record_creator_mpesa_b2c_result(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb := coalesce(p_payload->'Result', p_payload);
  v_originator text := nullif(v_result->>'OriginatorConversationID','');
  v_conversation text := nullif(v_result->>'ConversationID','');
  v_result_code text := nullif(v_result->>'ResultCode','');
  v_description text := left(coalesce(v_result->>'ResultDesc',''), 1000);
  v_event_id text;
  v_job public.creator_payout_jobs%rowtype;
  v_payout public.creator_payouts%rowtype;
  v_amount numeric;
  v_receipt text;
  v_param jsonb;
begin
  if v_originator is null and v_conversation is null then
    raise exception 'Callback is missing conversation identifiers.' using errcode = '22023';
  end if;
  if v_result_code is null then
    raise exception 'Callback is missing ResultCode.' using errcode = '22023';
  end if;

  v_event_id := left(coalesce(v_conversation, v_originator) || ':' || v_result_code, 240);

  select * into v_job
  from public.creator_payout_jobs j
  where (v_originator is not null and j.provider_originator_conversation_id = v_originator)
     or (v_conversation is not null and j.provider_conversation_id = v_conversation)
  for update;
  if not found then
    insert into public.creator_payout_provider_events(
      payout_id, provider, provider_event_id, event_type, result_code, result_description, payload
    ) values (
      null, 'M-Pesa_Daraja', v_event_id, 'unmatched_result', v_result_code, v_description, p_payload
    ) on conflict (provider, provider_event_id) do nothing;
    return jsonb_build_object('success', false, 'status', 'unmatched');
  end if;

  select * into v_payout from public.creator_payouts p where p.id = v_job.payout_id for update;

  insert into public.creator_payout_provider_events(
    payout_id, provider, provider_event_id, event_type, result_code, result_description, payload, processed_at
  ) values (
    v_payout.id, 'M-Pesa_Daraja', v_event_id, 'b2c_result', v_result_code, v_description, p_payload, now()
  ) on conflict (provider, provider_event_id) do nothing;

  if v_job.status in ('succeeded','failed') then
    return jsonb_build_object('success', true, 'duplicate_or_final', true, 'status', v_job.status);
  end if;

  if v_result_code = '0' then
    for v_param in
      select value from jsonb_array_elements(coalesce(v_result->'ResultParameters'->'ResultParameter','[]'::jsonb))
    loop
      if v_param->>'Key' = 'TransactionAmount' then
        v_amount := nullif(v_param->>'Value','')::numeric;
      elsif v_param->>'Key' = 'TransactionReceipt' then
        v_receipt := nullif(v_param->>'Value','');
      end if;
    end loop;

    if v_amount is null or v_amount <> v_payout.amount or v_receipt is null then
      update public.creator_payout_jobs
      set status='needs_review', locked_at=null, locked_by=null,
          last_error_code='callback_amount_or_receipt_mismatch',
          last_error_message='Success callback did not contain the expected amount and transaction receipt.',
          updated_at=now()
      where id=v_job.id;
      return jsonb_build_object('success', false, 'status', 'needs_review');
    end if;

    update public.creator_payouts
    set status='completed', provider_reference=v_receipt, completed_at=now()
    where id=v_payout.id;
    update public.creator_payout_jobs
    set status='succeeded', locked_at=null, locked_by=null,
        last_error_code=null, last_error_message=null, completed_at=now(), updated_at=now()
    where id=v_job.id;
    return jsonb_build_object('success', true, 'status', 'completed');
  end if;

  -- A definitive provider failure is the only callback outcome that releases reserved funds.
  update public.creator_wallets
  set available_balance = available_balance + v_payout.amount, updated_at=now()
  where creator_id=v_payout.creator_id and currency='KES';
  if not found then
    update public.creator_payout_jobs
    set status='needs_review', locked_at=null, locked_by=null,
        last_error_code='refund_wallet_missing',
        last_error_message='Provider reported failure but wallet restoration needs manual reconciliation.',
        updated_at=now()
    where id=v_job.id;
    return jsonb_build_object('success', false, 'status', 'needs_review');
  end if;

  update public.creator_payouts set status='failed', completed_at=now() where id=v_payout.id;
  update public.creator_payout_jobs
  set status='failed', locked_at=null, locked_by=null,
      last_error_code='mpesa_b2c_failed', last_error_message=v_description,
      completed_at=now(), updated_at=now()
  where id=v_job.id;
  return jsonb_build_object('success', true, 'status', 'failed', 'funds_restored_kes', v_payout.amount);
end;
$$;

create or replace function public.mark_creator_mpesa_b2c_timeout(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb := coalesce(p_payload->'Result', p_payload);
  v_originator text := nullif(v_result->>'OriginatorConversationID','');
  v_conversation text := nullif(v_result->>'ConversationID','');
  v_event_id text;
  v_job public.creator_payout_jobs%rowtype;
begin
  if v_originator is null and v_conversation is null then
    raise exception 'Timeout callback is missing conversation identifiers.' using errcode = '22023';
  end if;
  v_event_id := left('timeout:' || coalesce(v_conversation, v_originator), 240);

  select * into v_job
  from public.creator_payout_jobs j
  where (v_originator is not null and j.provider_originator_conversation_id = v_originator)
     or (v_conversation is not null and j.provider_conversation_id = v_conversation)
  for update;
  if not found then
    insert into public.creator_payout_provider_events(
      payout_id, provider, provider_event_id, event_type, payload
    ) values (null, 'M-Pesa_Daraja', v_event_id, 'unmatched_timeout', p_payload)
    on conflict (provider, provider_event_id) do nothing;
    return jsonb_build_object('success', false, 'status', 'unmatched');
  end if;

  insert into public.creator_payout_provider_events(
    payout_id, provider, provider_event_id, event_type, payload, processed_at
  ) values (v_job.payout_id, 'M-Pesa_Daraja', v_event_id, 'b2c_timeout', p_payload, now())
  on conflict (provider, provider_event_id) do nothing;

  if v_job.status not in ('succeeded','failed') then
    update public.creator_payout_jobs
    set status='needs_review', locked_at=null, locked_by=null,
        last_error_code='mpesa_b2c_timeout_reconciliation',
        last_error_message='Provider outcome is unknown. No automatic retry or balance release was performed.',
        updated_at=now()
    where id=v_job.id;
  end if;
  return jsonb_build_object('success', true, 'status', 'needs_review', 'automatic_retry', false);
end;
$$;

revoke all on function public.attach_creator_payout_destination() from public, anon, authenticated;
revoke all on function public.admin_approve_creator_mpesa_payout(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.admin_approve_creator_mpesa_payout(uuid,uuid,text) to service_role;
revoke all on function public.claim_creator_mpesa_payout_job(text) from public, anon, authenticated;
grant execute on function public.claim_creator_mpesa_payout_job(text) to service_role;
revoke all on function public.record_creator_mpesa_b2c_result(jsonb) from public, anon, authenticated;
grant execute on function public.record_creator_mpesa_b2c_result(jsonb) to service_role;
revoke all on function public.mark_creator_mpesa_b2c_timeout(jsonb) from public, anon, authenticated;
grant execute on function public.mark_creator_mpesa_b2c_timeout(jsonb) to service_role;


-- Explicit administrator reconciliation for ambiguous provider outcomes.
create or replace function public.admin_reconcile_creator_mpesa_payout(
  p_admin_user_id uuid,
  p_payout_id uuid,
  p_decision text,
  p_payment_reference text,
  p_admin_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.creator_payouts%rowtype;
  v_job public.creator_payout_jobs%rowtype;
begin
  if p_admin_user_id is null or not public.is_platform_super_admin(p_admin_user_id) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_decision not in ('completed','failed') then
    raise exception 'Decision must be completed or failed.' using errcode = '22023';
  end if;
  if p_admin_note is null or length(btrim(p_admin_note)) < 5 or length(p_admin_note) > 2000 then
    raise exception 'A reconciliation note of 5 to 2000 characters is required.' using errcode = '22023';
  end if;
  if p_decision = 'completed' and (
    p_payment_reference is null or length(btrim(p_payment_reference)) < 3
    or length(p_payment_reference) > 120
  ) then
    raise exception 'A confirmed Safaricom transaction receipt is required.' using errcode = '22023';
  end if;

  select * into v_payout from public.creator_payouts where id=p_payout_id for update;
  if not found then raise exception 'Payout request not found.' using errcode = 'P0002'; end if;
  select * into v_job from public.creator_payout_jobs where payout_id=p_payout_id for update;
  if not found then raise exception 'Payout job not found.' using errcode = 'P0002'; end if;

  if v_payout.payout_channel <> 'M-Pesa_Daraja'
    or v_payout.status <> 'processing'
    or v_job.status <> 'needs_review' then
    raise exception 'Only ambiguous M-Pesa payouts awaiting reconciliation can be resolved.' using errcode = '22023';
  end if;

  if p_decision='completed' then
    update public.creator_payouts
    set status='completed', provider_reference=btrim(p_payment_reference), completed_at=now()
    where id=p_payout_id;
    update public.creator_payout_jobs
    set status='succeeded', locked_at=null, locked_by=null,
        last_error_code=null, last_error_message=null, completed_at=now(), updated_at=now()
    where payout_id=p_payout_id;
  else
    update public.creator_wallets
    set available_balance=available_balance+v_payout.amount, updated_at=now()
    where creator_id=v_payout.creator_id and currency='KES';
    if not found then raise exception 'Creator wallet could not be restored.'; end if;
    update public.creator_payouts set status='failed', completed_at=now() where id=p_payout_id;
    update public.creator_payout_jobs
    set status='failed', locked_at=null, locked_by=null,
        last_error_code='admin_reconciled_failure',
        last_error_message=left(btrim(p_admin_note),2000),
        completed_at=now(), updated_at=now()
    where payout_id=p_payout_id;
  end if;

  insert into public.platform_admin_audit_logs(
    actor_id, action, category, target_type, target_id, summary, metadata
  ) values (
    p_admin_user_id,
    case when p_decision='completed' then 'creator_mpesa_payout_reconciled_completed'
         else 'creator_mpesa_payout_reconciled_failed' end,
    'finance', 'creator_payout', p_payout_id::text,
    'Ambiguous creator M-Pesa payout reconciled by an administrator.',
    jsonb_build_object(
      'creator_id',v_payout.creator_id,
      'amount_kes',v_payout.amount,
      'decision',p_decision,
      'payment_reference',case when p_decision='completed' then btrim(p_payment_reference) else null end,
      'admin_note',btrim(p_admin_note),
      'funds_restored_kes',case when p_decision='failed' then v_payout.amount else 0 end
    )
  );
  return jsonb_build_object('success',true,'payout_id',p_payout_id,'status',p_decision);
end;
$$;

revoke all on function public.admin_reconcile_creator_mpesa_payout(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.admin_reconcile_creator_mpesa_payout(uuid,uuid,text,text,text) to service_role;
