-- Verified Account Health decisions and audit trail.
-- No user metadata is used as an authorization or eligibility signal.

create table if not exists public.account_health_decisions (
  user_id uuid not null references auth.users(id) on delete cascade,
  area text not null check (area in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  )),
  status text not null check (status in ('eligible', 'restricted', 'under_review')),
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  reviewed_by uuid not null references auth.users(id),
  reviewed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, area)
);

create index if not exists account_health_decisions_user_idx
  on public.account_health_decisions (user_id, updated_at desc);

create table if not exists public.account_health_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  area text not null check (area in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  )),
  previous_status text check (previous_status is null or previous_status in ('eligible', 'restricted', 'under_review')),
  new_status text not null check (new_status in ('eligible', 'restricted', 'under_review')),
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  reviewer_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists account_health_audit_user_idx
  on public.account_health_audit (user_id, created_at desc);

alter table public.account_health_decisions enable row level security;
alter table public.account_health_audit enable row level security;

revoke all on public.account_health_decisions from anon, authenticated;
revoke all on public.account_health_audit from anon, authenticated;
grant select on public.account_health_decisions to authenticated;
create policy "Users can read their own account health decisions"
  on public.account_health_decisions for select to authenticated
  using ((select auth.uid()) = user_id);
grant all on public.account_health_decisions to service_role;
grant insert on public.account_health_audit to service_role;
revoke update, delete, truncate on public.account_health_audit from service_role;
grant usage, select on sequence public.account_health_audit_id_seq to service_role;

create or replace function public.get_my_account_health()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_checks jsonb;
  v_overall text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  with areas(area, title, description, sort_order) as (
    values
      ('content_messages', 'Content & messages', 'Content removals, messaging limits and interaction restrictions.', 1),
      ('recommendations_discovery', 'Recommendations & discovery', 'Eligibility for feed, search and discovery recommendations.', 2),
      ('monetization_wallet', 'Monetization & wallet', 'Creator monetization eligibility and payout standing.', 3),
      ('mini_apps_wallet_services', 'Mini-Apps & wallet services', 'Mini-App access and Paystack / M-Pesa service availability.', 4),
      ('age_safety', 'Age & safety settings', 'Age-related protections and account safety settings.', 5)
  )
  select jsonb_agg(
    jsonb_build_object(
      'area', a.area,
      'title', a.title,
      'description', a.description,
      'status', coalesce(d.status, 'not_verified'),
      'reason', d.reason,
      'reviewed_at', d.reviewed_at
    ) order by a.sort_order
  )
  into v_checks
  from areas a
  left join public.account_health_decisions d
    on d.area = a.area and d.user_id = v_user_id;

  select case
    when exists (
      select 1 from public.account_health_decisions
      where user_id = v_user_id and status = 'restricted'
    ) then 'restricted'
    when exists (
      select 1 from public.account_health_decisions
      where user_id = v_user_id and status = 'under_review'
    ) then 'under_review'
    when (select count(*) from public.account_health_decisions where user_id = v_user_id) = 5
      and not exists (
        select 1 from public.account_health_decisions
        where user_id = v_user_id and status <> 'eligible'
      ) then 'eligible'
    else 'not_verified'
  end into v_overall;

  return jsonb_build_object(
    'overall_status', v_overall,
    'checks', coalesce(v_checks, '[]'::jsonb),
    'verified_at', (
      select max(reviewed_at) from public.account_health_decisions where user_id = v_user_id
    )
  );
end;
$$;

revoke all on function public.get_my_account_health() from public, anon;
grant execute on function public.get_my_account_health() to authenticated;
