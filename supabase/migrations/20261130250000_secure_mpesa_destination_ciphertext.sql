-- Keep verified payout phone numbers recoverable only through authenticated server-side encryption.
-- Existing SHA-256 destination tokens remain the lookup/uniqueness key; no plaintext phone is stored here.
alter table public.promotion_payout_destinations
  add column if not exists destination_ciphertext text;

alter table public.promotion_payout_destinations
  drop constraint if exists promotion_payout_destinations_verification_method_check;

alter table public.promotion_payout_destinations
  add constraint promotion_payout_destinations_verification_method_check
  check (verification_method in ('otp','sms_otp','provider_name_match','admin_review'));

drop function if exists public.verify_promotion_destination_otp(uuid,text,text);

create or replace function public.verify_promotion_destination_otp(
  p_user_id uuid,
  p_phone_e164 text,
  p_candidate_hash text,
  p_phone_ciphertext text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_otp public.promotion_destination_otps%rowtype;
  v_destination public.promotion_payout_destinations%rowtype;
  v_token text;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_phone_e164 !~ '^\+254[17][0-9]{8}$'
    or length(p_candidate_hash) <> 64
    or p_phone_ciphertext is null
    or left(p_phone_ciphertext, 3) <> 'v1.'
    or length(p_phone_ciphertext) > 1024 then
    raise exception 'Invalid payout destination verification data.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_phone_e164,0));
  select * into v_otp
  from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164 and method='mpesa'
    and verified_at is null and send_status='accepted'
  order by created_at desc limit 1
  for update;

  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_otp.expires_at <= now() then return jsonb_build_object('status','expired'); end if;
  if v_otp.attempts >= 5 then return jsonb_build_object('status','attempts_exceeded'); end if;

  update public.promotion_destination_otps set attempts=attempts+1 where id=v_otp.id;
  if v_otp.otp_hash <> p_candidate_hash then
    return jsonb_build_object('status','invalid');
  end if;

  v_token := encode(extensions.digest(p_phone_e164,'sha256'),'hex');
  select * into v_destination
  from public.promotion_payout_destinations
  where method='mpesa' and destination_token=v_token and is_active
  limit 1
  for update;

  if found then
    if v_destination.user_id <> p_user_id then
      return jsonb_build_object('status','destination_in_use');
    end if;
    update public.promotion_payout_destinations
    set destination_ciphertext=p_phone_ciphertext,
        verified_at=coalesce(verified_at,now()),
        verification_method='sms_otp',
        updated_at=now()
    where id=v_destination.id;
    update public.promotion_destination_otps set verified_at=now() where id=v_otp.id;
    return jsonb_build_object('status','already_registered','destination_id',v_destination.id);
  end if;

  insert into public.promotion_payout_destinations(
    user_id,method,display_label,destination_token,destination_last4,
    destination_ciphertext,provider_code,verified_at,verification_method,is_active
  ) values (
    p_user_id,'mpesa','M-Pesa ••••'||right(p_phone_e164,4),v_token,
    right(p_phone_e164,4),p_phone_ciphertext,'africastalking',now(),'sms_otp',true
  ) returning * into v_destination;

  update public.promotion_destination_otps set verified_at=now() where id=v_otp.id;
  return jsonb_build_object('status','verified','destination_id',v_destination.id);
end;
$$;

revoke all on function public.verify_promotion_destination_otp(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.verify_promotion_destination_otp(uuid,text,text,text)
  to service_role;
