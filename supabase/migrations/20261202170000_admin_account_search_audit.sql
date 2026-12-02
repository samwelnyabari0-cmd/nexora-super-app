-- Indexed, admin-authorized account lookup and immutable moderator audit history.
create extension if not exists pg_trgm with schema extensions;

create index if not exists profiles_display_name_trgm_idx
  on public.profiles using gin (lower(coalesce(display_name, '')) extensions.gin_trgm_ops);
create index if not exists profiles_handle_trgm_idx
  on public.profiles using gin (lower(coalesce(handle, '')) extensions.gin_trgm_ops);
create index if not exists auth_users_email_trgm_idx
  on auth.users using gin (lower(coalesce(email, '')) extensions.gin_trgm_ops);
create index if not exists auth_users_phone_trgm_idx
  on auth.users using gin (regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') extensions.gin_trgm_ops);

create or replace function public.search_platform_accounts(
  p_admin_user_id uuid,
  p_query text,
  p_limit integer default 50,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  display_name text,
  handle text,
  created_at timestamptz,
  account_type text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_query text := lower(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');
begin
  if p_admin_user_id is null or not public.is_platform_admin(p_admin_user_id) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if char_length(v_query) < 2 or char_length(v_query) > 160 then
    raise exception 'Search query must contain between 2 and 160 characters' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 101 then
    raise exception 'Search page size must be between 1 and 100' using errcode = '22023';
  end if;
  if (p_cursor_created_at is null) <> (p_cursor_id is null) then
    raise exception 'Both cursor values must be provided together' using errcode = '22023';
  end if;

  -- UUID lookup uses the primary key rather than scanning text-cast IDs.
  if v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return query
    select p.id, p.display_name, p.handle, p.created_at, p.account_type
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = v_query::uuid
      and (p_cursor_created_at is null or (p.created_at, p.id) < (p_cursor_created_at, p_cursor_id))
    order by p.created_at desc, p.id desc
    limit p_limit;
    return;
  end if;

  return query
  select p.id, p.display_name, p.handle, p.created_at, p.account_type
  from public.profiles p
  join auth.users u on u.id = p.id
  where (
    lower(coalesce(p.display_name, '')) like '%' || v_query || '%'
    or lower(coalesce(p.handle, '')) like '%' || v_query || '%'
    or lower(coalesce(u.email, '')) like '%' || v_query || '%'
    or (char_length(v_digits) >= 3 and regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
  )
  and (
    p_cursor_created_at is null
    or (p.created_at, p.id) < (p_cursor_created_at, p_cursor_id)
  )
  order by p.created_at desc, p.id desc
  limit p_limit;
end;
$$;

revoke all on function public.search_platform_accounts(uuid,text,integer,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.search_platform_accounts(uuid,text,integer,timestamptz,uuid) to service_role;

create index if not exists account_health_audit_created_idx
  on public.account_health_audit (created_at desc, id desc);
create index if not exists account_health_audit_area_created_idx
  on public.account_health_audit (area, created_at desc, id desc);

-- Keep moderator history immutable and retained after either the reviewed account
-- or reviewer is deleted. Audit UUIDs are historical identifiers, not live FKs.
alter table public.account_health_audit
  drop constraint if exists account_health_audit_user_id_fkey;
alter table public.account_health_audit
  drop constraint if exists account_health_audit_reviewer_id_fkey;

create or replace function public.reject_account_health_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Account-health moderator audit is append-only';
end;
$$;

drop trigger if exists account_health_audit_immutable on public.account_health_audit;
create trigger account_health_audit_immutable
  before update or delete on public.account_health_audit
  for each row execute function public.reject_account_health_audit_mutation();

revoke update, delete, truncate on public.account_health_audit from public, anon, authenticated, service_role;


-- Make moderator decision + audit insertion one atomic transaction.
create or replace function public.record_account_health_decision(
  p_user_id uuid,
  p_area text,
  p_status text,
  p_reason text,
  p_reviewer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_status text;
  v_now timestamptz := now();
  v_decision public.account_health_decisions%rowtype;
begin
  if p_user_id is null or p_reviewer_id is null
    or p_user_id = p_reviewer_id
    or not public.is_platform_admin(p_reviewer_id) then
    raise exception 'A different verified platform administrator is required'
      using errcode = '42501';
  end if;

  if p_area is null or p_area not in (
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  ) then
    raise exception 'Invalid account-health area' using errcode = '22023';
  end if;

  if p_status is null or p_status not in ('eligible', 'restricted', 'under_review') then
    raise exception 'Invalid account-health status' using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(p_reason, ''))) < 5
    or char_length(btrim(p_reason)) > 1000 then
    raise exception 'Review reason must contain 5 to 1000 characters' using errcode = '22023';
  end if;

  if p_status <> 'under_review'
    and not public.is_platform_super_admin(p_reviewer_id) then
    raise exception 'Only a Super Admin may confirm eligibility or apply a restriction'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_area, 0)
  );

  select d.status into v_previous_status
  from public.account_health_decisions d
  where d.user_id = p_user_id and d.area = p_area;

  insert into public.account_health_decisions
    (user_id, area, status, reason, reviewed_by, reviewed_at, updated_at)
  values
    (p_user_id, p_area, p_status, btrim(p_reason), p_reviewer_id, v_now, v_now)
  on conflict (user_id, area) do update
    set status = excluded.status,
        reason = excluded.reason,
        reviewed_by = excluded.reviewed_by,
        reviewed_at = excluded.reviewed_at,
        updated_at = excluded.updated_at
  returning * into v_decision;

  insert into public.account_health_audit
    (user_id, area, previous_status, new_status, reason, reviewer_id, created_at)
  values
    (p_user_id, p_area, v_previous_status, p_status, btrim(p_reason), p_reviewer_id, v_now);

  return jsonb_build_object(
    'user_id', v_decision.user_id,
    'area', v_decision.area,
    'status', v_decision.status,
    'reason', v_decision.reason,
    'reviewed_by', v_decision.reviewed_by,
    'reviewed_at', v_decision.reviewed_at,
    'updated_at', v_decision.updated_at
  );
end;
$$;

revoke all on function public.record_account_health_decision(uuid,text,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.record_account_health_decision(uuid,text,text,text,uuid)
  to service_role;
