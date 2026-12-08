-- Manual KYC review foundation.
-- Existing KYC documents remain in private Cloudflare R2; this migration stores no ID number.
alter table public.kyc_verifications
  add column if not exists legal_name text,
  add column if not exists date_of_birth date,
  add column if not exists consented_at timestamptz,
  add column if not exists consent_version text,
  add column if not exists age_assurance_status text not null default 'not_verified',
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists rejection_reason_code text;

alter table public.kyc_verifications
  add constraint kyc_verifications_legal_name_length
    check (legal_name is null or char_length(btrim(legal_name)) between 2 and 160),
  add constraint kyc_verifications_review_note_length
    check (review_note is null or char_length(review_note) <= 2000),
  add constraint kyc_verifications_age_assurance_status
    check (age_assurance_status in ('not_verified','verified_18_plus','under_18','review_required'));

create unique index if not exists kyc_verifications_one_active_per_user_idx
  on public.kyc_verifications (user_id)
  where status in ('pending','verified');

create index if not exists kyc_verifications_review_queue_idx
  on public.kyc_verifications (created_at desc)
  where status = 'pending';
create index if not exists kyc_verifications_user_created_idx
  on public.kyc_verifications (user_id, created_at desc);

create or replace function public.guard_kyc_review_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    if tg_op = 'INSERT' then
      if new.status <> 'pending' or new.age_assurance_status <> 'not_verified'
        or new.reviewed_by is not null or new.reviewed_at is not null
        or new.review_note is not null or new.rejection_reason_code is not null then
        raise exception 'KYC review fields are managed by authorised reviewers';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.status is distinct from old.status
        or new.age_assurance_status is distinct from old.age_assurance_status
        or new.reviewed_by is distinct from old.reviewed_by
        or new.reviewed_at is distinct from old.reviewed_at
        or new.review_note is distinct from old.review_note
        or new.rejection_reason_code is distinct from old.rejection_reason_code then
        raise exception 'KYC review fields are managed by authorised reviewers';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists kyc_verifications_guard_review_fields on public.kyc_verifications;
create trigger kyc_verifications_guard_review_fields
before insert or update on public.kyc_verifications
for each row execute function public.guard_kyc_review_fields();

create table if not exists public.kyc_review_audit_logs (
  id uuid primary key default gen_random_uuid(),
  verification_id uuid not null references public.kyc_verifications(id) on delete cascade,
  subject_user_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id),
  action text not null check (action in ('approved','rejected','reopened','revoked')),
  previous_status text,
  new_status text not null check (new_status in ('pending','verified','rejected')),
  age_assurance_status text not null check (age_assurance_status in ('not_verified','verified_18_plus','under_18','review_required')),
  reason_code text,
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists kyc_review_audit_logs_subject_created_idx
  on public.kyc_review_audit_logs (subject_user_id, created_at desc);
create index if not exists kyc_review_audit_logs_verification_created_idx
  on public.kyc_review_audit_logs (verification_id, created_at desc);

alter table public.kyc_review_audit_logs enable row level security;
revoke all on public.kyc_review_audit_logs from anon, authenticated;
grant all on public.kyc_review_audit_logs to service_role;


-- Atomic reviewer decision + audit. Only the service-role-backed Admin API may call this.
create or replace function public.review_kyc_verification(
  p_verification_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_age_assurance_status text,
  p_reason_code text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record public.kyc_verifications%rowtype;
  v_new_status text;
begin
  if not public.is_platform_super_admin(p_reviewer_id) then
    raise exception 'Super Admin permission required';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid KYC decision';
  end if;
  if p_age_assurance_status not in ('verified_18_plus','under_18','review_required','not_verified') then
    raise exception 'Invalid age assurance decision';
  end if;
  if p_decision = 'approved' and p_age_assurance_status not in ('verified_18_plus','under_18') then
    raise exception 'An approval requires the reviewer to record the age result from the identity document';
  end if;
  if p_note is not null and char_length(p_note) > 2000 then
    raise exception 'Review note is too long';
  end if;

  select * into v_record
  from public.kyc_verifications
  where id = p_verification_id
  for update;
  if not found then raise exception 'KYC submission not found'; end if;
  if v_record.status <> 'pending' then raise exception 'Only pending submissions can be reviewed'; end if;

  v_new_status := case when p_decision = 'approved' then 'verified' else 'rejected' end;

  update public.kyc_verifications
  set status = v_new_status,
      age_assurance_status = p_age_assurance_status,
      reviewed_by = p_reviewer_id,
      reviewed_at = now(),
      review_note = nullif(btrim(p_note), ''),
      rejection_reason_code = case when p_decision = 'rejected' then nullif(btrim(p_reason_code), '') else null end
  where id = p_verification_id;

  insert into public.kyc_review_audit_logs (
    verification_id, subject_user_id, reviewer_id, action, previous_status,
    new_status, age_assurance_status, reason_code, note
  ) values (
    p_verification_id, v_record.user_id, p_reviewer_id, p_decision, v_record.status,
    v_new_status, p_age_assurance_status, nullif(btrim(p_reason_code), ''), nullif(btrim(p_note), '')
  );

  return jsonb_build_object(
    'verification_id', p_verification_id,
    'user_id', v_record.user_id,
    'status', v_new_status,
    'age_assurance_status', p_age_assurance_status
  );
end;
$$;

revoke all on function public.review_kyc_verification(uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.review_kyc_verification(uuid,uuid,text,text,text,text) to service_role;


-- Fail-closed payout eligibility guard. Rechecked when a payout is created and
-- again when its job is queued/claimed, so later account changes block transfer.
create or replace function public.creator_payout_eligibility_ok(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null
    and exists (
      select 1
      from auth.users u
      where u.id = p_user_id
        and u.email_confirmed_at is not null
        and u.phone_confirmed_at is not null
        and u.deleted_at is null
        and (u.banned_until is null or u.banned_until <= now())
    )
    and exists (
      select 1
      from public.kyc_verifications k
      where k.user_id = p_user_id
        and k.status = 'verified'
        and k.age_assurance_status = 'verified_18_plus'
    )
    and exists (
      select 1
      from public.account_health_decisions h
      where h.user_id = p_user_id
        and h.area = 'age_safety'
        and h.status = 'eligible'
    )
    and exists (
      select 1
      from public.account_health_decisions h
      where h.user_id = p_user_id
        and h.area = 'monetization_wallet'
        and h.status = 'eligible'
    );
$$;

revoke all on function public.creator_payout_eligibility_ok(uuid) from public, anon, authenticated;
grant execute on function public.creator_payout_eligibility_ok(uuid) to service_role;

create or replace function public.guard_creator_payout_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator_id uuid;
begin
  if tg_table_name = 'creator_payouts' then
    v_creator_id := new.creator_id;
    if not public.creator_payout_eligibility_ok(v_creator_id) then
      raise exception 'Payouts require verified identity and 18+ age, confirmed email and phone, and eligible account standing.';
    end if;
  elsif tg_table_name = 'creator_payout_jobs' then
    if new.status in ('queued','processing')
       and (tg_op = 'INSERT' or old.status is distinct from new.status) then
      select p.creator_id into v_creator_id
      from public.creator_payouts p
      where p.id = new.payout_id;
      if not public.creator_payout_eligibility_ok(v_creator_id) then
        raise exception 'Payout eligibility changed or is incomplete; the transfer job cannot proceed.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists creator_payouts_require_eligibility on public.creator_payouts;
create trigger creator_payouts_require_eligibility
before insert on public.creator_payouts
for each row execute function public.guard_creator_payout_eligibility();

drop trigger if exists creator_payout_jobs_require_eligibility on public.creator_payout_jobs;
create trigger creator_payout_jobs_require_eligibility
before insert or update of status on public.creator_payout_jobs
for each row execute function public.guard_creator_payout_eligibility();
