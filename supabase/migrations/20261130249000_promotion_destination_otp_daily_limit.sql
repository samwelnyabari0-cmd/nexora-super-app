create or replace function public.issue_promotion_destination_otp(
 p_user_id uuid,p_phone_e164 text,p_otp_hash text
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_last timestamptz; v_hour_count integer; v_day_count integer;
begin
 if p_phone_e164 !~ '^\+254[17][0-9]{8}$' or length(p_otp_hash) <> 64 then raise exception 'Invalid OTP request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_phone_e164,0));
 select max(created_at) into v_last from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164;
 if v_last is not null and v_last > now()-interval '60 seconds' then raise exception 'OTP_COOLDOWN'; end if;
 select count(*) into v_hour_count from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164 and created_at > now()-interval '1 hour';
 if v_hour_count >= 5 then raise exception 'OTP_HOURLY_LIMIT'; end if;
 select count(*) into v_day_count from public.promotion_destination_otps
  where user_id=p_user_id and phone_e164=p_phone_e164 and created_at > now()-interval '24 hours';
 if v_day_count >= 10 then raise exception 'OTP_DAILY_LIMIT'; end if;
 insert into public.promotion_destination_otps(user_id,method,phone_e164,otp_hash,expires_at,last_sent_at)
 values(p_user_id,'mpesa',p_phone_e164,p_otp_hash,now()+interval '5 minutes',now())
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.issue_promotion_destination_otp(uuid,text,text) from public,anon,authenticated;
grant execute on function public.issue_promotion_destination_otp(uuid,text,text) to service_role;
