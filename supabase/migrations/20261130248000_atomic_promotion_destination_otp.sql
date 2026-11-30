-- Atomic OTP issuance/verification and provider audit metadata. Isolated test DB only.
alter table public.promotion_destination_otps
  add column if not exists provider_message_id text,
  add column if not exists provider_status_code integer,
  add column if not exists send_status text not null default 'pending'
    check (send_status in ('pending','accepted','failed'));

create index if not exists promotion_destination_otps_user_phone_created
  on public.promotion_destination_otps(user_id,phone_e164,created_at desc);
create index if not exists promotion_destination_otps_phone_created
  on public.promotion_destination_otps(phone_e164,created_at desc);

create or replace function public.issue_promotion_destination_otp(
 p_user_id uuid,p_phone_e164 text,p_otp_hash text
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_last timestamptz; v_hour_count integer;
begin
 if p_phone_e164 !~ '^\+254[17][0-9]{8}$' or length(p_otp_hash) <> 64 then raise exception 'Invalid OTP request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_phone_e164,0));
 select max(created_at) into v_last from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164;
 if v_last is not null and v_last > now()-interval '60 seconds' then raise exception 'OTP_COOLDOWN'; end if;
 select count(*) into v_hour_count from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164 and created_at > now()-interval '1 hour';
 if v_hour_count >= 5 then raise exception 'OTP_HOURLY_LIMIT'; end if;
 insert into public.promotion_destination_otps(user_id,method,phone_e164,otp_hash,expires_at,last_sent_at)
 values(p_user_id,'mpesa',p_phone_e164,p_otp_hash,now()+interval '5 minutes',now())
 returning id into v_id;
 return v_id;
end $$;

create or replace function public.mark_promotion_destination_otp_send(
 p_user_id uuid,p_otp_id uuid,p_send_status text,p_message_id text,p_status_code integer
) returns boolean language plpgsql security definer set search_path=public as $$
begin
 if p_send_status not in ('accepted','failed') then raise exception 'Invalid send status'; end if;
 update public.promotion_destination_otps set send_status=p_send_status,
   provider_message_id=left(p_message_id,120),provider_status_code=p_status_code
 where id=p_otp_id and user_id=p_user_id and verified_at is null;
 return found;
end $$;

create or replace function public.verify_promotion_destination_otp(
 p_user_id uuid,p_phone_e164 text,p_candidate_hash text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_otp public.promotion_destination_otps%rowtype; v_destination uuid; v_token text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_phone_e164,0));
 select * into v_otp from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164 and method='mpesa'
    and verified_at is null and send_status='accepted'
  order by created_at desc limit 1 for update;
 if not found then return jsonb_build_object('status','not_found'); end if;
 if v_otp.expires_at <= now() then return jsonb_build_object('status','expired'); end if;
 if v_otp.attempts >= 5 then return jsonb_build_object('status','attempts_exceeded'); end if;
 update public.promotion_destination_otps set attempts=attempts+1 where id=v_otp.id;
 if v_otp.otp_hash <> p_candidate_hash then return jsonb_build_object('status','invalid'); end if;
 v_token := encode(digest(p_phone_e164,'sha256'),'hex');
 select id into v_destination from public.promotion_payout_destinations
  where method='mpesa' and destination_token=v_token and is_active limit 1;
 if v_destination is not null then
   if exists(select 1 from public.promotion_payout_destinations where id=v_destination and user_id=p_user_id) then
     update public.promotion_destination_otps set verified_at=now() where id=v_otp.id;
     return jsonb_build_object('status','already_registered','destination_id',v_destination);
   end if;
   return jsonb_build_object('status','destination_in_use');
 end if;
 insert into public.promotion_payout_destinations(user_id,method,display_label,destination_token,destination_last4,provider_code,verified_at,verification_method,is_active)
 values(p_user_id,'mpesa','M-Pesa ••••'||right(p_phone_e164,4),v_token,right(p_phone_e164,4),'africastalking',now(),'sms_otp',true)
 returning id into v_destination;
 update public.promotion_destination_otps set verified_at=now() where id=v_otp.id;
 return jsonb_build_object('status','verified','destination_id',v_destination);
end $$;
revoke all on function public.issue_promotion_destination_otp(uuid,text,text) from public,anon,authenticated;
revoke all on function public.mark_promotion_destination_otp_send(uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.mark_promotion_destination_otp_send(uuid,uuid,text,text,integer) to service_role;
revoke all on function public.verify_promotion_destination_otp(uuid,text,text) from public,anon,authenticated;
grant execute on function public.issue_promotion_destination_otp(uuid,text,text) to service_role;
grant execute on function public.verify_promotion_destination_otp(uuid,text,text) to service_role;
