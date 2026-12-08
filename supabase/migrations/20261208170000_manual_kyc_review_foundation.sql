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
