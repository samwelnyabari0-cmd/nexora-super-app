-- Paid-plan entitlements must come from a verified, unexpired subscription row.
-- Stale auth app_metadata must never preserve paid limits after the billing period ends.

create or replace function private.daily_media_upload_limit(p_user_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
declare
  v_tier text;
begin
  select lower(coalesce(
    case
      when active_sub.tier in ('studio_vip', 'vip', 'studio', 'creator_pro', 'pro', 'creator')
        then active_sub.tier
      else null
    end,
    case
      when lower(coalesce(p.account_type, '')) in ('creator', 'business') then 'creator'
      else 'personal'
    end
  ))
  into v_tier
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join lateral (
    select s.tier
    from public.subscriptions s
    where s.user_id = u.id
      and s.status in ('active', 'trialing')
      and s.current_period_end is not null
      and s.current_period_end > now()
    order by s.current_period_end desc, s.updated_at desc
    limit 1
  ) active_sub on true
  where u.id = p_user_id;

  if v_tier in ('creator_pro', 'pro') then return 15; end if;
  if v_tier in ('studio_vip', 'vip', 'studio') then return 30; end if;
  if v_tier = 'creator' then return 7; end if;
  return 3;
end;
$function$;

create or replace function private.account_storage_quota_bytes(p_user_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
declare
  v_tier text;
begin
  select lower(coalesce(
    case
      when active_sub.tier in ('studio_vip', 'vip', 'studio', 'creator_pro', 'pro', 'creator')
        then active_sub.tier
      else null
    end,
    case
      when lower(coalesce(p.account_type, '')) in ('creator', 'business') then 'creator'
      else 'personal'
    end
  ))
  into v_tier
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join lateral (
    select s.tier
    from public.subscriptions s
    where s.user_id = u.id
      and s.status in ('active', 'trialing')
      and s.current_period_end is not null
      and s.current_period_end > now()
    order by s.current_period_end desc, s.updated_at desc
    limit 1
  ) active_sub on true
  where u.id = p_user_id;

  if v_tier in ('studio_vip', 'vip', 'studio') then return 250::bigint * 1024^3; end if;
  if v_tier in ('creator_pro', 'pro') then return 50::bigint * 1024^3; end if;
  if v_tier = 'creator' then return 10::bigint * 1024^3; end if;
  return 2::bigint * 1024^3;
end;
$function$;
