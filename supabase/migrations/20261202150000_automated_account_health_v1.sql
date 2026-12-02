-- Automated low-risk account-health evaluation and exception queue.
-- System evaluations are separate from human moderator decisions.
-- This migration does not initiate payments, wallet mutations, suspensions, or bans.

create table if not exists public.account_health_automated_evaluations (
  user_id uuid not null references auth.users(id) on delete cascade,
  area text not null check (area in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  )),
  status text not null check (status in ('eligible', 'under_review', 'not_verified')),
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  rule_version text not null default '2026-12-02.v1',
  signals jsonb not null default '{}'::jsonb,
  evaluated_at timestamptz not null default now(),
  primary key (user_id, area)
);

create index if not exists account_health_auto_status_idx
  on public.account_health_automated_evaluations (status, area, evaluated_at desc);
create index if not exists account_health_auto_user_idx
  on public.account_health_automated_evaluations (user_id, evaluated_at desc);

create table if not exists public.account_health_review_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  area text not null check (area in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  )),
  trigger_code text not null,
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  priority smallint not null default 50 check (priority between 1 and 100),
  queue_status text not null default 'open'
    check (queue_status in ('open', 'claimed', 'resolved', 'dismissed')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id)
);

create unique index if not exists account_health_review_queue_active_unique
  on public.account_health_review_queue (user_id, area, trigger_code)
  where queue_status in ('open', 'claimed');
create index if not exists account_health_review_queue_work_idx
  on public.account_health_review_queue (queue_status, priority, last_seen_at desc);
create index if not exists account_health_review_queue_user_idx
  on public.account_health_review_queue (user_id, first_seen_at desc);

-- Preserve immutable historical events after account deletion. Deliberately no
-- auth.users foreign key: cascading deletes would invoke the immutable trigger.
create table if not exists public.account_health_evaluation_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  area text not null check (area in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  )),
  previous_status text check (previous_status is null or previous_status in ('eligible', 'under_review', 'not_verified')),
  new_status text not null check (new_status in ('eligible', 'under_review', 'not_verified')),
  reason text not null,
  rule_version text not null,
  signals jsonb not null default '{}'::jsonb,
  actor_type text not null default 'system' check (actor_type = 'system'),
  created_at timestamptz not null default now()
);

create index if not exists account_health_eval_events_user_idx
  on public.account_health_evaluation_events (user_id, created_at desc);

alter table public.account_health_automated_evaluations enable row level security;
alter table public.account_health_review_queue enable row level security;
alter table public.account_health_evaluation_events enable row level security;

revoke all on public.account_health_automated_evaluations from anon, authenticated;
revoke all on public.account_health_review_queue from anon, authenticated;
grant select on public.account_health_automated_evaluations to authenticated;
create policy "Users can read their own automated account health evaluations"
  on public.account_health_automated_evaluations for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.account_health_evaluation_events from anon, authenticated;
grant all on public.account_health_automated_evaluations to service_role;
grant all on public.account_health_review_queue to service_role;
grant usage, select on sequence public.account_health_review_queue_id_seq to service_role;
grant insert, select on public.account_health_evaluation_events to service_role;
grant usage, select on sequence public.account_health_evaluation_events_id_seq to service_role;
revoke update, delete, truncate on public.account_health_evaluation_events from public, anon, authenticated, service_role;

create or replace function public.reject_account_health_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Account-health evaluation events are append-only';
end;
$$;

drop trigger if exists account_health_evaluation_events_immutable
  on public.account_health_evaluation_events;
create trigger account_health_evaluation_events_immutable
  before update or delete on public.account_health_evaluation_events
  for each row execute function public.reject_account_health_event_mutation();

create or replace function public.evaluate_account_health(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_confirmed_at timestamptz;
  v_phone_confirmed_at timestamptz;
  v_contact_verified boolean := false;
  v_strike_count integer := 0;
  v_reporter_count integer := 0;
  v_signals jsonb;
  v_area text;
  v_status text;
  v_reason text;
  v_previous_status text;
  v_trigger_code text;
begin
  if p_user_id is null then
    raise exception 'User ID is required';
  end if;

  select u.email_confirmed_at, u.phone_confirmed_at
    into v_email_confirmed_at, v_phone_confirmed_at
  from auth.users u
  where u.id = p_user_id;

  if not found then
    return;
  end if;

  v_contact_verified := v_email_confirmed_at is not null
    or v_phone_confirmed_at is not null;

  select count(*)::integer into v_strike_count
  from public.account_strikes s
  where s.user_id = p_user_id;

  select count(distinct r.reporter_id)::integer into v_reporter_count
  from public.reports r
  where r.status in ('open', 'reviewing')
    and r.created_at >= now() - interval '7 days'
    and (
      (r.target_type = 'post' and exists (
        select 1 from public.posts p
        where p.id::text = r.target_id and p.author_id = p_user_id
      ))
      or
      (r.target_type = 'comment' and exists (
        select 1 from public.post_comments c
        where c.id::text = r.target_id and c.user_id = p_user_id
      ))
    );

  v_signals := jsonb_build_object(
    'contact_verified', v_contact_verified,
    'email_confirmed', v_email_confirmed_at is not null,
    'phone_confirmed', v_phone_confirmed_at is not null,
    'account_strike_count', v_strike_count,
    'distinct_open_reporters_7d', v_reporter_count
  );

  foreach v_area in array array[
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  ]
  loop
    v_trigger_code := null;

    if v_area in ('content_messages', 'recommendations_discovery') then
      if not v_contact_verified then
        v_status := 'not_verified';
        v_reason := 'Confirm an email address or phone number before low-risk account eligibility can be established.';
      elsif v_strike_count > 0 then
        v_status := 'under_review';
        v_reason := 'An existing account strike requires moderator review. This signal does not automatically restrict the account.';
        v_trigger_code := 'account_strike_present';
      elsif v_reporter_count >= 3 then
        v_status := 'under_review';
        v_reason := 'Three or more distinct users have open reports against this account within seven days. Reports are unverified and require moderator review.';
        v_trigger_code := 'report_threshold_3_distinct_7d';
      else
        v_status := 'eligible';
        v_reason := 'Confirmed contact and no current automated review trigger. This is baseline eligibility, not a guarantee that future content complies with policy.';
      end if;
    elsif v_area = 'monetization_wallet' then
      v_status := 'not_verified';
      v_reason := 'Monetization and withdrawals require separate identity, creator, payout-destination and risk checks. Automated baseline eligibility does not authorize payouts.';
    elsif v_area = 'mini_apps_wallet_services' then
      v_status := 'not_verified';
      v_reason := 'Payment and sensitive Mini-App permissions require product-specific checks. Ordinary app access must not imply wallet or payment approval.';
    else
      v_status := 'not_verified';
      v_reason := 'Age assurance and age-appropriate protections must be established through the dedicated age-safety process.';
    end if;

    select e.status into v_previous_status
    from public.account_health_automated_evaluations e
    where e.user_id = p_user_id and e.area = v_area;

    insert into public.account_health_automated_evaluations
      (user_id, area, status, reason, rule_version, signals, evaluated_at)
    values
      (p_user_id, v_area, v_status, v_reason, '2026-12-02.v1', v_signals, now())
    on conflict (user_id, area) do update
      set status = excluded.status,
          reason = excluded.reason,
          rule_version = excluded.rule_version,
          signals = excluded.signals,
          evaluated_at = excluded.evaluated_at;

    if v_previous_status is distinct from v_status then
      insert into public.account_health_evaluation_events
        (user_id, area, previous_status, new_status, reason, rule_version, signals)
      values
        (p_user_id, v_area, v_previous_status, v_status, v_reason, '2026-12-02.v1', v_signals);
    end if;

    if v_trigger_code is null then
      update public.account_health_review_queue
      set queue_status = 'dismissed', resolved_at = now()
      where user_id = p_user_id and area = v_area
        and queue_status = 'open'
        and trigger_code in ('account_strike_present', 'report_threshold_3_distinct_7d');
    else
      update public.account_health_review_queue
      set queue_status = 'dismissed', resolved_at = now()
      where user_id = p_user_id and area = v_area
        and queue_status = 'open' and trigger_code <> v_trigger_code
        and trigger_code in ('account_strike_present', 'report_threshold_3_distinct_7d');
    end if;

    if v_trigger_code is not null then
      insert into public.account_health_review_queue
        (user_id, area, trigger_code, reason, priority, first_seen_at, last_seen_at)
      values
        (p_user_id, v_area, v_trigger_code, v_reason,
          case when v_trigger_code = 'account_strike_present' then 20 else 40 end,
          now(), now())
      on conflict (user_id, area, trigger_code)
        where queue_status in ('open', 'claimed')
      do update set reason = excluded.reason, last_seen_at = now();
    end if;
  end loop;
end;
$$;

revoke all on function public.evaluate_account_health(uuid) from public, anon, authenticated;
grant execute on function public.evaluate_account_health(uuid) to service_role;

create or replace function public.evaluate_account_health_after_auth_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.evaluate_account_health(new.id);
  return new;
end;
$$;

drop trigger if exists account_health_evaluate_after_signup on auth.users;
create trigger account_health_evaluate_after_signup
  after insert on auth.users
  for each row execute function public.evaluate_account_health_after_auth_change();

drop trigger if exists account_health_evaluate_after_contact_confirmation on auth.users;
create trigger account_health_evaluate_after_contact_confirmation
  after update of email_confirmed_at, phone_confirmed_at on auth.users
  for each row
  when (
    old.email_confirmed_at is distinct from new.email_confirmed_at
    or old.phone_confirmed_at is distinct from new.phone_confirmed_at
  )
  execute function public.evaluate_account_health_after_auth_change();

create or replace function public.evaluate_account_health_after_strike()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null then
    perform public.evaluate_account_health(new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists account_health_evaluate_after_strike on public.account_strikes;
create trigger account_health_evaluate_after_strike
  after insert on public.account_strikes
  for each row execute function public.evaluate_account_health_after_strike();

create or replace function public.evaluate_account_health_after_report_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if new.target_type = 'post' then
    select p.author_id into v_user_id
    from public.posts p where p.id::text = new.target_id;
  elsif new.target_type = 'comment' then
    select c.user_id into v_user_id
    from public.post_comments c where c.id::text = new.target_id;
  end if;

  if v_user_id is not null then
    perform public.evaluate_account_health(v_user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists account_health_evaluate_after_report on public.reports;
create trigger account_health_evaluate_after_report
  after insert or update of status on public.reports
  for each row execute function public.evaluate_account_health_after_report_change();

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
  ),
  effective as (
    select
      a.area, a.title, a.description, a.sort_order,
      case
        when d.status = 'restricted' then 'restricted'
        when d.status = 'under_review' then 'under_review'
        when e.evaluated_at is not null
          and (d.reviewed_at is null or e.evaluated_at > d.reviewed_at) then e.status
        else coalesce(d.status, e.status, 'not_verified')
      end as status,
      case
        when d.status = 'restricted' or d.status = 'under_review' then d.reason
        when e.evaluated_at is not null
          and (d.reviewed_at is null or e.evaluated_at > d.reviewed_at) then e.reason
        else coalesce(d.reason, e.reason)
      end as reason,
      greatest(
        coalesce(d.reviewed_at, '-infinity'::timestamptz),
        coalesce(e.evaluated_at, '-infinity'::timestamptz)
      ) as updated_at
    from areas a
    left join public.account_health_decisions d
      on d.area = a.area and d.user_id = v_user_id
    left join public.account_health_automated_evaluations e
      on e.area = a.area and e.user_id = v_user_id
  )
  select jsonb_agg(
    jsonb_build_object(
      'area', area,
      'title', title,
      'description', description,
      'status', status,
      'reason', reason,
      'reviewed_at', updated_at
    ) order by sort_order
  )
  into v_checks
  from effective;

  with areas(area) as (
    values
      ('content_messages'), ('recommendations_discovery'),
      ('monetization_wallet'), ('mini_apps_wallet_services'), ('age_safety')
  ),
  effective as (
    select
      case
        when d.status = 'restricted' then 'restricted'
        when d.status = 'under_review' then 'under_review'
        when e.evaluated_at is not null
          and (d.reviewed_at is null or e.evaluated_at > d.reviewed_at) then e.status
        else coalesce(d.status, e.status, 'not_verified')
      end as status
    from areas a
    left join public.account_health_decisions d
      on d.area = a.area and d.user_id = v_user_id
    left join public.account_health_automated_evaluations e
      on e.area = a.area and e.user_id = v_user_id
  )
  select case
    when bool_or(status = 'restricted') then 'restricted'
    when bool_or(status = 'under_review') then 'under_review'
    when count(*) filter (where status = 'eligible') = 5 then 'eligible'
    else 'not_verified'
  end into v_overall
  from effective;

  return jsonb_build_object(
    'overall_status', v_overall,
    'checks', coalesce(v_checks, '[]'::jsonb),
    'verified_at', (
      select greatest(
        coalesce((select max(reviewed_at) from public.account_health_decisions where user_id = v_user_id), '-infinity'::timestamptz),
        coalesce((select max(evaluated_at) from public.account_health_automated_evaluations where user_id = v_user_id), '-infinity'::timestamptz)
      )
    )
  );
end;
$$;

revoke all on function public.get_my_account_health() from public, anon;
grant execute on function public.get_my_account_health() to authenticated;
