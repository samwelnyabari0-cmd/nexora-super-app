-- Stage 2 Creator Marketplace data model. Feature flag remains OFF.
-- Brand approval is read from the separate, service-role-only Nexora Admin record.

create or replace function public.is_creator_marketplace_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select enabled from public.nexora_feature_flags
    where flag_key = 'creator_marketplace_enabled'
  ), false);
$$;

create or replace function public.is_approved_marketplace_brand(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.creator_marketplace_brand_approvals a
    join public.profiles p on p.id = a.business_id
    where a.business_id = p_business_id
      and a.status = 'approved'
      and p.account_type = 'business'
  );
$$;

create or replace function public.is_creator_marketplace_eligible(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.account_type in ('creator', 'business')
      and nullif(trim(p.profile_category), '') is not null
      and coalesce(p.private_profile, false) = false
      and coalesce(p.discoverable, false) = true
      and p.created_at <= now() - interval '30 days'
      and (select count(*) from public.user_follows f where f.following_id = p_user_id) >= 1000
      and (select count(*) from public.posts po where po.author_id = p_user_id and coalesce(po.audience, 'public') <> 'private') >= 10
      and (select count(*) from public.posts po where po.author_id = p_user_id and coalesce(po.audience, 'public') <> 'private' and po.created_at >= now() - interval '30 days') >= 3
      and exists (
        select 1 from public.creator_marketplace_profiles mp
        where mp.user_id = p_user_id and mp.is_open_for_campaigns = true
      )
  );
$$;

revoke all on function public.is_creator_marketplace_enabled() from public, anon;
revoke all on function public.is_approved_marketplace_brand(uuid) from public, anon;
revoke all on function public.is_creator_marketplace_eligible(uuid) from public, anon;
grant execute on function public.is_creator_marketplace_enabled() to authenticated, service_role;
grant execute on function public.is_approved_marketplace_brand(uuid) to authenticated, service_role;
grant execute on function public.is_creator_marketplace_eligible(uuid) to authenticated, service_role;

create table if not exists public.creator_marketplace_brands (
  business_id uuid primary key references public.profiles(id) on delete cascade,
  brand_name text not null check (char_length(trim(brand_name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  website_url text,
  logo_url text,
  topic_tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_marketplace_brand_tags_limit check (cardinality(topic_tags) <= 5)
);

create table if not exists public.creator_marketplace_campaigns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.creator_marketplace_brands(business_id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 140),
  description text not null check (char_length(trim(description)) between 10 and 5000),
  objective text,
  deliverables text[] not null default '{}',
  platforms text[] not null default '{}',
  topic_tags text[] not null default '{}',
  budget_min numeric(12,2) not null default 0 check (budget_min >= 0),
  budget_max numeric(12,2) not null default 0 check (budget_max >= budget_min),
  currency text not null default 'KES' check (currency in ('KES','USD')),
  application_deadline timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  visibility text not null default 'public' check (visibility in ('public','invitation_only')),
  requirements text not null default '' check (char_length(requirements) <= 3000),
  status text not null default 'draft' check (status in ('draft','published','paused','closed','cancelled')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_marketplace_campaign_dates_check check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create table if not exists public.creator_marketplace_invitations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_marketplace_campaigns(id) on delete cascade,
  brand_id uuid not null references public.creator_marketplace_brands(business_id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  offer_amount numeric(12,2) check (offer_amount is null or offer_amount >= 0),
  offer_currency text not null default 'KES' check (offer_currency in ('KES','USD')),
  message text not null default '' check (char_length(message) <= 2000),
  expires_at timestamptz,
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_marketplace_invitation_campaign_brand_fk
    foreign key (campaign_id, brand_id)
    references public.creator_marketplace_campaigns(id, brand_id)
    deferrable initially immediate
);

create table if not exists public.creator_marketplace_applications (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_marketplace_campaigns(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  proposal text not null check (char_length(trim(proposal)) between 10 and 3000),
  proposed_rate numeric(12,2) check (proposed_rate is null or proposed_rate >= 0),
  proposed_currency text not null default 'KES' check (proposed_currency in ('KES','USD')),
  status text not null default 'submitted' check (status in ('submitted','shortlisted','accepted','rejected','withdrawn')),
  brand_response text check (brand_response is null or char_length(brand_response) <= 2000),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, creator_id)
);

-- Required by the composite invitation foreign key and by common inbox lookups.
alter table public.creator_marketplace_campaigns
  add constraint creator_marketplace_campaigns_id_brand_unique unique (id, brand_id);

create unique index if not exists creator_marketplace_active_invitation_unique
  on public.creator_marketplace_invitations(campaign_id, creator_id)
  where status in ('pending','accepted');
create index if not exists creator_marketplace_campaign_discovery_idx
  on public.creator_marketplace_campaigns(status, visibility, application_deadline, created_at desc);
create index if not exists creator_marketplace_campaign_brand_idx
  on public.creator_marketplace_campaigns(brand_id, status, updated_at desc);
create index if not exists creator_marketplace_invitation_creator_idx
  on public.creator_marketplace_invitations(creator_id, status, created_at desc);
create index if not exists creator_marketplace_invitation_brand_idx
  on public.creator_marketplace_invitations(brand_id, status, created_at desc);
create index if not exists creator_marketplace_application_creator_idx
  on public.creator_marketplace_applications(creator_id, status, created_at desc);
create index if not exists creator_marketplace_application_campaign_idx
  on public.creator_marketplace_applications(campaign_id, status, created_at desc);

drop trigger if exists creator_marketplace_brands_updated_at on public.creator_marketplace_brands;
create trigger creator_marketplace_brands_updated_at before update on public.creator_marketplace_brands
for each row execute function public.set_creator_marketplace_updated_at();
drop trigger if exists creator_marketplace_campaigns_updated_at on public.creator_marketplace_campaigns;
create trigger creator_marketplace_campaigns_updated_at before update on public.creator_marketplace_campaigns
for each row execute function public.set_creator_marketplace_updated_at();
drop trigger if exists creator_marketplace_invitations_updated_at on public.creator_marketplace_invitations;
create trigger creator_marketplace_invitations_updated_at before update on public.creator_marketplace_invitations
for each row execute function public.set_creator_marketplace_updated_at();
drop trigger if exists creator_marketplace_applications_updated_at on public.creator_marketplace_applications;
create trigger creator_marketplace_applications_updated_at before update on public.creator_marketplace_applications
for each row execute function public.set_creator_marketplace_updated_at();

alter table public.creator_marketplace_brands enable row level security;
alter table public.creator_marketplace_campaigns enable row level security;
alter table public.creator_marketplace_invitations enable row level security;
alter table public.creator_marketplace_applications enable row level security;

revoke all on public.creator_marketplace_brands, public.creator_marketplace_campaigns,
  public.creator_marketplace_invitations, public.creator_marketplace_applications from anon, authenticated;
grant select on public.creator_marketplace_brands, public.creator_marketplace_campaigns,
  public.creator_marketplace_invitations, public.creator_marketplace_applications to authenticated;
grant all on public.creator_marketplace_brands, public.creator_marketplace_campaigns,
  public.creator_marketplace_invitations, public.creator_marketplace_applications to service_role;

drop policy if exists "Brands read own marketplace profile" on public.creator_marketplace_brands;
create policy "Brands read own marketplace profile" on public.creator_marketplace_brands
for select to authenticated using (business_id = (select auth.uid()));

drop policy if exists "Brands read own campaigns and public briefs" on public.creator_marketplace_campaigns;
create policy "Brands read own campaigns and public briefs" on public.creator_marketplace_campaigns
for select to authenticated using (
  public.is_creator_marketplace_enabled()
  and (
    brand_id = (select auth.uid())
    or (visibility = 'public' and status = 'published'
      and (application_deadline is null or application_deadline > now()))
  )
);

drop policy if exists "Participants read own invitations" on public.creator_marketplace_invitations;
create policy "Participants read own invitations" on public.creator_marketplace_invitations
for select to authenticated using (
  public.is_creator_marketplace_enabled()
  and (brand_id = (select auth.uid()) or creator_id = (select auth.uid()))
);

drop policy if exists "Creators and campaign brands read applications" on public.creator_marketplace_applications;
create policy "Creators and campaign brands read applications" on public.creator_marketplace_applications
for select to authenticated using (
  public.is_creator_marketplace_enabled()
  and (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_marketplace_campaigns c
      where c.id = campaign_id and c.brand_id = (select auth.uid())
    )
  )
);

-- Writes are performed only by authenticated server functions after checking
-- feature flag, ownership, trusted brand approval, eligibility, deadlines and transitions.
-- No authenticated INSERT/UPDATE/DELETE grants are provided on these tables.
