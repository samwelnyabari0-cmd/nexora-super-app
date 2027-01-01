create table if not exists public.creator_marketplace_brand_approvals (
  business_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected','revoked')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_marketplace_brand_approval_review_note_length
    check (review_note is null or char_length(review_note) <= 2000)
);
create index if not exists creator_marketplace_brand_approvals_status_idx
  on public.creator_marketplace_brand_approvals(status, updated_at desc);
alter table public.creator_marketplace_brand_approvals enable row level security;
comment on table public.creator_marketplace_brand_approvals is
  'Nexora Admin-controlled authorization for Creator Marketplace brand access. Never infer approval from merchant_accounts.is_verified.';
