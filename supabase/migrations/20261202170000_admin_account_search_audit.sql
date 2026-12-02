-- Indexed, admin-authorized account lookup and immutable moderator audit history.
create extension if not exists pg_trgm with schema extensions;

create index if not exists profiles_display_name_trgm_idx
  on public.profiles using gin (lower(coalesce(display_name, '')) extensions.gin_trgm_ops)
;
create index if not exists profiles_handle_trgm_idx
  on public.profiles using gin (lower(coalesce(handle, '')) extensions.gin_trgm_ops)
;
create index if not exists auth_users_email_trgm_idx
  on auth.users using gin (lower(coalesce(email, '')) extensions.gin_trgm_ops)
;
create index if not exists auth_users_phone_trgm_idx
  on auth.users using gin (regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') extensions.gin_trgm_ops)
;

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
  account_type text,
  email text,
  phone text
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
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Search page size must be between 1 and 100' using errcode = '22023';
  end if;
  if (p_cursor_created_at is null) <> (p_cursor_id is null) then
    raise exception 'Both cursor values must be provided together' using errcode = '22023';
  end if;

  if v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
end;
$$;

revoke all on function public.search_platform_accounts(uuid,text,integer,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.search_platform_accounts(uuid,text,integer,timestamptz,uuid) to service_role;

create index if not exists account_health_audit_created_idx
  on public.account_health_audit (created_at desc, id desc);
create index if not exists account_health_audit_area_created_idx
  on public.account_health_audit (area, created_at desc, id desc);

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
 then
    return query
    select p.id, p.display_name, p.handle, p.created_at, p.account_type,
           u.email::text, u.phone::text
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = v_query::uuid
      and (p_cursor_created_at is null or (p.created_at, p.id) < (p_cursor_created_at, p_cursor_id))
    order by p.created_at desc, p.id desc
    limit p_limit;
    return;
  end if;

  return query
  select p.id, p.display_name, p.handle, p.created_at, p.account_type,
         u.email::text, u.phone::text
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
