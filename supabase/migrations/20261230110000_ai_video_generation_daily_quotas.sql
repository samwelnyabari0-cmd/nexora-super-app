-- Daily AI video generation quotas for verified NEXORA Pro and Studio subscriptions.
-- Upload quotas remain separate and are not affected by this table.

create table if not exists public.ai_video_generation_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null,
  used_count integer not null default 0 check (used_count >= 0),
  reserved_count integer not null default 0 check (reserved_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

create table if not exists public.ai_video_generation_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_key uuid not null,
  usage_date date not null,
  plan_tier text not null check (plan_tier in ('pro', 'studio')),
  status text not null default 'pending' check (status in ('pending', 'completed', 'released')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, request_key)
);

alter table public.ai_video_generation_daily_usage enable row level security;
alter table public.ai_video_generation_reservations enable row level security;

revoke all on public.ai_video_generation_daily_usage from anon, authenticated;
revoke all on public.ai_video_generation_reservations from anon, authenticated;
grant all on public.ai_video_generation_daily_usage to service_role;
grant all on public.ai_video_generation_reservations to service_role;

create or replace function public.get_ai_video_generation_quota(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_limit integer := 0;
  v_date date := (now() at time zone 'Africa/Nairobi')::date;
  v_used integer := 0;
  v_reserved integer := 0;
  v_reset timestamptz;
begin
  if p_user_id is null then
    raise exception 'AI_VIDEO_USER_REQUIRED';
  end if;

  select s.tier
    into v_tier
    from public.subscriptions s
   where s.user_id = p_user_id
     and s.status = 'active'
     and (s.current_period_end is null or s.current_period_end > now())
     and s.tier in ('pro', 'studio')
   order by s.updated_at desc
   limit 1;

  if v_tier = 'pro' then
    v_limit := 2;
  elsif v_tier = 'studio' then
    v_limit := 5;
  else
    v_tier := 'free';
  end if;

  select u.used_count, u.reserved_count
    into v_used, v_reserved
    from public.ai_video_generation_daily_usage u
   where u.user_id = p_user_id
     and u.usage_date = v_date;

  if not found then
    v_used := 0;
    v_reserved := 0;
  end if;

  v_reset := ((v_date + 1)::timestamp at time zone 'Africa/Nairobi');

  return jsonb_build_object(
    'tier', v_tier,
    'daily_limit', v_limit,
    'used', v_used,
    'reserved', v_reserved,
    'remaining', greatest(v_limit - v_used - v_reserved, 0),
    'usage_date', v_date,
    'resets_at', v_reset
  );
end;
$$;

create or replace function public.reserve_ai_video_generation(
  p_user_id uuid,
  p_request_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_limit integer;
  v_date date := (now() at time zone 'Africa/Nairobi')::date;
  v_used integer;
  v_reserved integer;
  v_reservation public.ai_video_generation_reservations%rowtype;
begin
  if p_user_id is null or p_request_key is null then
    raise exception 'AI_VIDEO_REQUEST_INVALID';
  end if;

  select s.tier
    into v_tier
    from public.subscriptions s
   where s.user_id = p_user_id
     and s.status = 'active'
     and (s.current_period_end is null or s.current_period_end > now())
     and s.tier in ('pro', 'studio')
   order by s.updated_at desc
   limit 1;

  if v_tier is null then
    raise exception 'AI_VIDEO_PLAN_REQUIRED';
  end if;

  v_limit := case when v_tier = 'studio' then 5 else 2 end;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || v_date::text, 0));

  select *
    into v_reservation
    from public.ai_video_generation_reservations
   where user_id = p_user_id
     and request_key = p_request_key;

  if found then
    return public.get_ai_video_generation_quota(p_user_id)
      || jsonb_build_object('reservation_id', v_reservation.id, 'reservation_status', v_reservation.status);
  end if;

  insert into public.ai_video_generation_daily_usage (user_id, usage_date)
  values (p_user_id, v_date)
  on conflict (user_id, usage_date) do nothing;

  select u.used_count, u.reserved_count
    into v_used, v_reserved
    from public.ai_video_generation_daily_usage u
   where u.user_id = p_user_id
     and u.usage_date = v_date
   for update;

  if v_used + v_reserved >= v_limit then
    raise exception 'AI_VIDEO_DAILY_LIMIT_REACHED';
  end if;

  insert into public.ai_video_generation_reservations (
    user_id, request_key, usage_date, plan_tier, status
  )
  values (p_user_id, p_request_key, v_date, v_tier, 'pending')
  returning * into v_reservation;

  update public.ai_video_generation_daily_usage
     set reserved_count = reserved_count + 1,
         updated_at = now()
   where user_id = p_user_id
     and usage_date = v_date;

  return public.get_ai_video_generation_quota(p_user_id)
    || jsonb_build_object('reservation_id', v_reservation.id, 'reservation_status', v_reservation.status);
end;
$$;

create or replace function public.complete_ai_video_generation(
  p_user_id uuid,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.ai_video_generation_reservations%rowtype;
begin
  select *
    into v_reservation
    from public.ai_video_generation_reservations
   where id = p_reservation_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'AI_VIDEO_RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status = 'pending' then
    update public.ai_video_generation_reservations
       set status = 'completed', completed_at = now()
     where id = p_reservation_id;

    update public.ai_video_generation_daily_usage
       set used_count = used_count + 1,
           reserved_count = greatest(reserved_count - 1, 0),
           updated_at = now()
     where user_id = p_user_id
       and usage_date = v_reservation.usage_date;
  end if;

  return public.get_ai_video_generation_quota(p_user_id)
    || jsonb_build_object('reservation_id', p_reservation_id, 'reservation_status', 'completed');
end;
$$;

create or replace function public.release_ai_video_generation(
  p_user_id uuid,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.ai_video_generation_reservations%rowtype;
begin
  select *
    into v_reservation
    from public.ai_video_generation_reservations
   where id = p_reservation_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'AI_VIDEO_RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status = 'pending' then
    update public.ai_video_generation_reservations
       set status = 'released', completed_at = now()
     where id = p_reservation_id;

    update public.ai_video_generation_daily_usage
       set reserved_count = greatest(reserved_count - 1, 0),
           updated_at = now()
     where user_id = p_user_id
       and usage_date = v_reservation.usage_date;
  end if;

  return public.get_ai_video_generation_quota(p_user_id)
    || jsonb_build_object('reservation_id', p_reservation_id, 'reservation_status', v_reservation.status);
end;
$$;

revoke all on function public.get_ai_video_generation_quota(uuid) from public, anon, authenticated;
revoke all on function public.reserve_ai_video_generation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_ai_video_generation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_ai_video_generation(uuid, uuid) from public, anon, authenticated;

grant execute on function public.get_ai_video_generation_quota(uuid) to service_role;
grant execute on function public.reserve_ai_video_generation(uuid, uuid) to service_role;
grant execute on function public.complete_ai_video_generation(uuid, uuid) to service_role;
grant execute on function public.release_ai_video_generation(uuid, uuid) to service_role;
