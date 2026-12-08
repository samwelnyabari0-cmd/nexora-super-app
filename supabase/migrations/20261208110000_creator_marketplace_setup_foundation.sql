-- Creator Marketplace setup foundation. Paid campaign discovery stays disabled by default.
create table if not exists public.creator_marketplace_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  topic_tags text[] not null default '{}',
  rate_reel_kes numeric(12,2) not null default 0 check (rate_reel_kes >= 0),
  rate_post_kes numeric(12,2) not null default 0 check (rate_post_kes >= 0),
  rate_video_kes numeric(12,2) not null default 0 check (rate_video_kes >= 0),
  rate_reel_usd numeric(12,2) not null default 0 check (rate_reel_usd >= 0),
  rate_post_usd numeric(12,2) not null default 0 check (rate_post_usd >= 0),
  rate_video_usd numeric(12,2) not null default 0 check (rate_video_usd >= 0),
  min_budget_kes numeric(12,2) not null default 0 check (min_budget_kes >= 0),
  min_budget_usd numeric(12,2) not null default 0 check (min_budget_usd >= 0),
  is_open_for_campaigns boolean not null default false,
  manually_approve_brand_tags boolean not null default true,
  status text not null default 'pending' check (status in ('pending','approved','paused','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_marketplace_topic_tags_limit check (cardinality(topic_tags) <= 3)
);

create or replace function public.set_creator_marketplace_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists creator_marketplace_profiles_updated_at on public.creator_marketplace_profiles;
create trigger creator_marketplace_profiles_updated_at
before update on public.creator_marketplace_profiles
for each row execute function public.set_creator_marketplace_updated_at();

alter table public.creator_marketplace_profiles enable row level security;
revoke all on public.creator_marketplace_profiles from anon, authenticated;
grant select on public.creator_marketplace_profiles to authenticated;
grant insert (user_id, topic_tags, rate_reel_kes, rate_post_kes, rate_video_kes, rate_reel_usd, rate_post_usd, rate_video_usd, min_budget_kes, min_budget_usd, is_open_for_campaigns, manually_approve_brand_tags) on public.creator_marketplace_profiles to authenticated;
grant update (topic_tags, rate_reel_kes, rate_post_kes, rate_video_kes, rate_reel_usd, rate_post_usd, rate_video_usd, min_budget_kes, min_budget_usd, is_open_for_campaigns, manually_approve_brand_tags) on public.creator_marketplace_profiles to authenticated;

drop policy if exists "Creators read own marketplace profile" on public.creator_marketplace_profiles;
create policy "Creators read own marketplace profile"
on public.creator_marketplace_profiles for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Creators create own marketplace profile" on public.creator_marketplace_profiles;
create policy "Creators create own marketplace profile"
on public.creator_marketplace_profiles for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Creators update own marketplace profile" on public.creator_marketplace_profiles;
create policy "Creators update own marketplace profile"
on public.creator_marketplace_profiles for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Admin-managed kill switch. No browser-side write grants or write policies.
create table if not exists public.nexora_feature_flags (
  flag_key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.nexora_feature_flags (flag_key, enabled)
values ('creator_marketplace_enabled', false)
on conflict (flag_key) do nothing;
alter table public.nexora_feature_flags enable row level security;
revoke all on public.nexora_feature_flags from anon, authenticated;
grant select on public.nexora_feature_flags to authenticated;
drop policy if exists "Authenticated users read feature flags" on public.nexora_feature_flags;
create policy "Authenticated users read feature flags"
on public.nexora_feature_flags for select to authenticated
using (true);
