create or replace function private.daily_media_upload_limit(p_user_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_meta jsonb;
  v_tier text;
begin
  select
    coalesce(u.raw_app_meta_data, '{}'::jsonb),
    lower(coalesce(
      u.raw_app_meta_data->>'account_tier',
      active_sub.tier,
      case when p.account_type = 'creator' then 'creator' else null end,
      'personal'
    ))
  into v_meta, v_tier
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join lateral (
    select s.tier
    from public.subscriptions s
    where s.user_id = u.id
      and s.status in ('active', 'trialing')
      and (s.current_period_end is null or s.current_period_end > now())
    order by s.updated_at desc
    limit 1
  ) active_sub on true
  where u.id = p_user_id;

  if v_tier in ('creator_pro', 'pro') then return 15; end if;
  if v_tier in ('studio_vip', 'vip', 'studio') then return 30; end if;
  if v_tier = 'creator' then return 7; end if;
  return 3;
end;
$$;

create or replace function private.enforce_supabase_daily_media_upload_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid;
  v_day date := (now() at time zone 'utc')::date;
  v_limit integer;
  v_used integer;
begin
  if new.bucket_id <> 'post-media' or new.name like '%-poster.%' then return new; end if;

  v_user_id := coalesce(nullif(new.owner_id, '')::uuid, new.owner);
  if v_user_id is null then
    raise exception 'A signed-in owner is required for post media uploads.';
  end if;
  if new.name not like v_user_id::text || '/%' or position('..' in new.name) > 0 then
    raise exception 'Post media must be stored in the uploading user folder.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_day::text, 0));
  v_limit := private.daily_media_upload_limit(v_user_id);

  select count(*)::integer into v_used
  from private.daily_media_uploads
  where user_id = v_user_id
    and upload_date = v_day
    and (status = 'completed' or (status = 'reserved' and created_at > now() - interval '2 hours'));

  if v_used >= v_limit then
    raise exception 'Daily upload limit reached. Your plan allows % media files per day.', v_limit;
  end if;

  insert into private.daily_media_uploads(user_id, upload_date, provider, object_key, status, completed_at)
  values (v_user_id, v_day, 'supabase', new.name, 'completed', now());

  return new;
end;
$$;
