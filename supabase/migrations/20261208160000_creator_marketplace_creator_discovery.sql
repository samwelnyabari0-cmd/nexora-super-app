-- Public brand identity is visible only when the brand has a published public brief.
drop policy if exists "Public users read brands with public campaigns" on public.creator_marketplace_brands;
create policy "Public users read brands with public campaigns" on public.creator_marketplace_brands
for select to authenticated using (
  public.is_creator_marketplace_enabled()
  and exists (
    select 1 from public.creator_marketplace_campaigns c
    where c.brand_id = business_id
      and c.visibility = 'public'
      and c.status = 'published'
      and (c.application_deadline is null or c.application_deadline > now())
  )
);

create or replace function public.get_eligible_marketplace_creators(p_limit integer default 50)
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_url text,
  bio text,
  profile_category text,
  follower_count bigint,
  topic_tags text[],
  rate_reel_kes numeric,
  rate_post_kes numeric,
  rate_video_kes numeric,
  rate_reel_usd numeric,
  rate_post_usd numeric,
  rate_video_usd numeric
)
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select
    p.id,
    p.display_name,
    p.handle,
    p.avatar_url,
    p.bio,
    p.profile_category,
    (select count(*) from public.user_follows f where f.following_id = p.id),
    mp.topic_tags,
    mp.rate_reel_kes,
    mp.rate_post_kes,
    mp.rate_video_kes,
    mp.rate_reel_usd,
    mp.rate_post_usd,
    mp.rate_video_usd
  from public.profiles p
  join public.creator_marketplace_profiles mp on mp.user_id = p.id
  where auth.uid() is not null
    and public.is_creator_marketplace_enabled()
    and public.is_approved_marketplace_brand(auth.uid())
    and p.account_type in ('creator','business')
    and nullif(trim(p.profile_category), '') is not null
    and coalesce(p.private_profile, false) = false
    and coalesce(p.discoverable, false) = true
    and p.created_at <= now() - interval '30 days'
    and mp.is_open_for_campaigns = true
    and (select count(*) from public.user_follows f where f.following_id = p.id) >= 1000
    and (select count(*) from public.posts po where po.author_id = p.id and coalesce(po.audience,'public') <> 'private') >= 10
    and (select count(*) from public.posts po where po.author_id = p.id and coalesce(po.audience,'public') <> 'private' and po.created_at >= now() - interval '30 days') >= 3
  order by follower_count desc, p.created_at asc
  limit greatest(1, least(coalesce(p_limit, 50), 50));
$$;

revoke all on function public.get_eligible_marketplace_creators(integer) from public, anon;
grant execute on function public.get_eligible_marketplace_creators(integer) to authenticated, service_role;
