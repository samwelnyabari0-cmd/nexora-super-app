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


-- Enforce plan-specific per-file limits at the shared storage reservation boundary.
-- This covers both Supabase Storage and R2 uploads, not only client-side validation.
create or replace function public.reserve_account_storage(
  p_provider text,
  p_bucket_id text,
  p_object_key text,
  p_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_user uuid := auth.uid();
  v_used bigint;
  v_reserved bigint;
  v_quota bigint;
  v_existing_reserved bigint;
  v_owned boolean := false;
  v_daily_limit integer;
  v_max_file_bytes bigint;
begin
  if v_user is null then raise exception 'Sign in to upload media.'; end if;
  if p_provider is null or p_provider not in ('supabase','r2') then raise exception 'Unsupported storage provider.'; end if;
  if p_bytes is null or p_bytes <= 0 then raise exception 'Invalid storage reservation size. Please choose a non-empty file.'; end if;
  if p_object_key is null or btrim(p_object_key) = '' or position('..' in p_object_key) > 0 then raise exception 'Invalid storage object key.'; end if;

  if p_provider = 'supabase' then
    if p_bucket_id not in ('post-media','chat-media','academy-videos','academy-resources','story-media','creator-drafts') then
      raise exception 'Unsupported Supabase storage bucket.';
    end if;
    v_owned := case
      when p_bucket_id in ('post-media','academy-videos','academy-resources','story-media','creator-drafts')
        then split_part(p_object_key,'/',1) = v_user::text
      when p_bucket_id = 'chat-media'
        then split_part(p_object_key,'/',1) = v_user::text
          or (split_part(p_object_key,'/',1) = 'groups' and split_part(p_object_key,'/',3) = v_user::text)
      else false
    end;
  else
    if p_bucket_id <> 'nexora-media' then raise exception 'Unsupported R2 storage bucket.'; end if;
    v_owned := split_part(p_object_key,'/',1) = v_user::text;
  end if;

  if not v_owned then raise exception 'You can only reserve storage for your own files.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':storage',0));
  delete from private.account_storage_reservations
    where user_id=v_user and status='reserved' and created_at <= now() - interval '2 hours';

  if exists (
    select 1 from private.account_storage_objects
    where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id and object_key=p_object_key
  ) then
    return jsonb_build_object('reserved',false,'already_counted',true);
  end if;

  select reserved_bytes into v_existing_reserved
    from private.account_storage_reservations
    where user_id=v_user and provider=p_provider and bucket_id=p_bucket_id
      and object_key=p_object_key and status='reserved'
    for update;
  if v_existing_reserved is not null then
    return jsonb_build_object('reserved',false,'already_reserved',true,'reserved_bytes',v_existing_reserved);
  end if;

  if (p_provider = 'r2' and p_bucket_id = 'nexora-media')
     or (p_provider = 'supabase' and p_bucket_id in ('post-media','story-media','creator-drafts')) then
    v_daily_limit := private.daily_media_upload_limit(v_user);
    v_max_file_bytes := case
      when v_daily_limit >= 30 then 10::bigint * 1024^3
      when v_daily_limit >= 15 then 5::bigint * 1024^3
      when v_daily_limit >= 7 then 2::bigint * 1024^3
      else 500::bigint * 1024^2
    end;
    if p_bytes > v_max_file_bytes then
      raise exception 'This file exceeds your current plan maximum of % bytes.', v_max_file_bytes;
    end if;
  end if;

  select coalesce(sum(bytes),0) into v_used
    from private.account_storage_objects where user_id=v_user;
  select coalesce(sum(reserved_bytes),0) into v_reserved
    from private.account_storage_reservations
    where user_id=v_user and status='reserved' and created_at > now() - interval '2 hours';

  v_quota := private.account_storage_quota_bytes(v_user);
  if v_used + v_reserved + p_bytes > v_quota then
    raise exception 'Storage limit reached. You are using % bytes of % bytes. Delete media or upgrade your plan.',
      v_used + v_reserved, v_quota;
  end if;

  insert into private.account_storage_reservations(user_id,provider,bucket_id,object_key,reserved_bytes)
    values(v_user,p_provider,p_bucket_id,p_object_key,p_bytes);
  return jsonb_build_object('reserved',true,'used_bytes',v_used,'reserved_bytes',v_reserved+p_bytes,'quota_bytes',v_quota);
end;
$function$;
