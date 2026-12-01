-- Nexora Promotion + Sponsored Pin financial foundation.
-- All monetary values are integer minor units (KES cents).
-- Client roles receive no direct access; trusted server operations own all writes.

create table if not exists public.promotion_wallet_accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  promotional_balance_minor bigint not null default 0 check (promotional_balance_minor >= 0),
  withdrawable_earnings_minor bigint not null default 0 check (withdrawable_earnings_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Global idempotency registry: every financial posting claims one key in the
-- same database transaction before it writes any wallet or ledger rows.
create table if not exists public.promotion_financial_operations (
  idempotency_key text primary key check (length(idempotency_key) between 8 and 200),
  operation_type text not null check (operation_type in (
    'wallet_top_up', 'campaign_reserve', 'campaign_refund',
    'regular_promotion_revenue', 'sponsored_pin_commission',
    'promoter_reward_accrual', 'promoter_reward_settlement',
    'earnings_conversion', 'withdrawal', 'admin_adjustment'
  )),
  campaign_id uuid references public.boost_campaigns(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete restrict,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create table if not exists public.promotion_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  bucket text not null check (bucket in ('promotional_balance', 'withdrawable_earnings')),
  direction text not null check (direction in ('credit', 'debit')),
  transaction_type text not null check (transaction_type in (
    'top_up', 'campaign_reserve', 'campaign_refund', 'promoter_reward',
    'reward_withdrawal', 'earnings_conversion', 'admin_adjustment'
  )),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  campaign_id uuid references public.boost_campaigns(id) on delete restrict,
  idempotency_key text not null unique references public.promotion_financial_operations(idempotency_key) on delete restrict,
  reference text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists promotion_wallet_transactions_user_created_idx
  on public.promotion_wallet_transactions(user_id, created_at desc);
create index if not exists promotion_wallet_transactions_campaign_idx
  on public.promotion_wallet_transactions(campaign_id)
  where campaign_id is not null;

-- Ledger 1: regular promotion fees are Nexora revenue (no 10% add-on commission).
create table if not exists public.regular_promotion_revenue_ledger (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.boost_campaigns(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  entry_type text not null check (entry_type in ('revenue_recognized', 'revenue_reversed')),
  amount_minor bigint not null check (amount_minor <> 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  idempotency_key text not null unique references public.promotion_financial_operations(idempotency_key) on delete restrict,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (
    (entry_type = 'revenue_recognized' and amount_minor > 0)
    or (entry_type = 'revenue_reversed' and amount_minor < 0)
  )
);
create index if not exists regular_promotion_revenue_campaign_idx
  on public.regular_promotion_revenue_ledger(campaign_id, created_at);

-- Ledger 2: Sponsored Pin commission is 10% of the owner's gross campaign budget.
create table if not exists public.sponsored_pin_commission_ledger (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.boost_campaigns(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  entry_type text not null check (entry_type in ('commission_earned', 'commission_reversed')),
  amount_minor bigint not null check (amount_minor <> 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  idempotency_key text not null unique references public.promotion_financial_operations(idempotency_key) on delete restrict,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (
    (entry_type = 'commission_earned' and amount_minor > 0)
    or (entry_type = 'commission_reversed' and amount_minor < 0)
  )
);
create index if not exists sponsored_pin_commission_campaign_idx
  on public.sponsored_pin_commission_ledger(campaign_id, created_at);

-- Ledger 3: promoter reward liability is separate from Nexora revenue.
-- Positive accruals create liability; negative settlement/void/return entries release it.
create table if not exists public.promoter_reward_liability_ledger (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.boost_campaigns(id) on delete restrict,
  promoter_id uuid not null references auth.users(id) on delete restrict,
  entry_type text not null check (entry_type in (
    'reward_accrued', 'reward_settled', 'reward_voided', 'reward_returned_to_owner'
  )),
  amount_minor bigint not null check (amount_minor <> 0),
  currency char(3) not null default 'KES' check (currency = 'KES'),
  idempotency_key text not null unique references public.promotion_financial_operations(idempotency_key) on delete restrict,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (
    (entry_type = 'reward_accrued' and amount_minor > 0)
    or (entry_type in ('reward_settled', 'reward_voided', 'reward_returned_to_owner') and amount_minor < 0)
  )
);
create index if not exists promoter_reward_liability_campaign_idx
  on public.promoter_reward_liability_ledger(campaign_id, created_at);
create index if not exists promoter_reward_liability_promoter_idx
  on public.promoter_reward_liability_ledger(promoter_id, created_at desc);

-- Ledger rows and wallet transaction history are append-only. Corrections use
-- compensating entries, never UPDATE or DELETE.
create or replace function public.reject_promotion_financial_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Promotion financial history is immutable; post a compensating entry.';
end;
$$;

drop trigger if exists promotion_wallet_transactions_immutable on public.promotion_wallet_transactions;
create trigger promotion_wallet_transactions_immutable
before update or delete on public.promotion_wallet_transactions
for each row execute function public.reject_promotion_financial_mutation();

drop trigger if exists regular_promotion_revenue_immutable on public.regular_promotion_revenue_ledger;
create trigger regular_promotion_revenue_immutable
before update or delete on public.regular_promotion_revenue_ledger
for each row execute function public.reject_promotion_financial_mutation();

drop trigger if exists sponsored_pin_commission_immutable on public.sponsored_pin_commission_ledger;
create trigger sponsored_pin_commission_immutable
before update or delete on public.sponsored_pin_commission_ledger
for each row execute function public.reject_promotion_financial_mutation();

drop trigger if exists promoter_reward_liability_immutable on public.promoter_reward_liability_ledger;
create trigger promoter_reward_liability_immutable
before update or delete on public.promoter_reward_liability_ledger
for each row execute function public.reject_promotion_financial_mutation();

drop trigger if exists promotion_financial_operations_immutable on public.promotion_financial_operations;
create trigger promotion_financial_operations_immutable
before update or delete on public.promotion_financial_operations
for each row execute function public.reject_promotion_financial_mutation();

alter table public.promotion_wallet_accounts enable row level security;
alter table public.promotion_financial_operations enable row level security;
alter table public.promotion_wallet_transactions enable row level security;
alter table public.regular_promotion_revenue_ledger enable row level security;
alter table public.sponsored_pin_commission_ledger enable row level security;
alter table public.promoter_reward_liability_ledger enable row level security;

revoke all on public.promotion_wallet_accounts from anon, authenticated;
revoke all on public.promotion_financial_operations from anon, authenticated;
revoke all on public.promotion_wallet_transactions from anon, authenticated;
revoke all on public.regular_promotion_revenue_ledger from anon, authenticated;
revoke all on public.sponsored_pin_commission_ledger from anon, authenticated;
revoke all on public.promoter_reward_liability_ledger from anon, authenticated;

grant all on public.promotion_wallet_accounts to service_role;
grant all on public.promotion_financial_operations to service_role;
grant all on public.promotion_wallet_transactions to service_role;
grant all on public.regular_promotion_revenue_ledger to service_role;
grant all on public.sponsored_pin_commission_ledger to service_role;
grant all on public.promoter_reward_liability_ledger to service_role;

revoke all on function public.reject_promotion_financial_mutation() from public, anon, authenticated;
