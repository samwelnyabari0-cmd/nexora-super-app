-- Africa's Talking OTP enrollment: test branch migration, apply to isolated test DB only.
create table if not exists public.promotion_destination_otps (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 method text not null check (method in ('mpesa','bank')),
 phone_e164 text not null,
 otp_hash text not null,
 expires_at timestamptz not null,
 attempts integer not null default 0 check (attempts between 0 and 5),
 last_sent_at timestamptz not null default now(),
 verified_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.promotion_destination_otps enable row level security;
revoke all on public.promotion_destination_otps from anon, authenticated;
grant select,insert,update,delete on public.promotion_destination_otps to service_role;

create or replace function public.create_promotion_verified_phone_destination(
 p_user_id uuid,p_method text,p_phone_e164 text,p_last4 text
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
 if p_method not in ('mpesa','bank') or p_phone_e164 !~ '^\+254[17][0-9]{8}$' then raise exception 'Invalid destination'; end if;
 insert into public.promotion_payout_destinations(user_id,method,display_label,destination_token,destination_last4,provider_code,verified_at,verification_method,is_active)
 values(p_user_id,p_method,'Kenyan mobile ••••'||p_last4,encode(digest(p_phone_e164,'sha256'),'hex'),p_last4,'africastalking',now(),'sms_otp',true)
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.create_promotion_verified_phone_destination(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.create_promotion_verified_phone_destination(uuid,text,text,text) to service_role;
