-- Merchant product catalogue foundation.
-- Public product rows are discoverable; only verified merchant owners can manage them.
create table if not exists public.merchant_products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default 'General' check (char_length(category) between 2 and 60),
  sku text,
  product_type text not null default 'physical' check (product_type in ('physical','service')),
  price_kes numeric(12,2) not null check (price_kes > 0),
  compare_at_price_kes numeric(12,2) check (compare_at_price_kes is null or compare_at_price_kes > price_kes),
  inventory_quantity integer not null default 0 check (inventory_quantity >= 0),
  image_url text check (image_url is null or image_url ~ '^https://'),
  image_path text,
  variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  status text not null default 'draft' check (status in ('draft','active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint merchant_products_sku_unique unique (business_id, sku)
);

create index if not exists merchant_products_public_catalog_idx
  on public.merchant_products (status, category, created_at desc);
create index if not exists merchant_products_owner_idx
  on public.merchant_products (business_id, updated_at desc);

alter table public.merchant_products enable row level security;
revoke all on public.merchant_products from anon, authenticated;
grant select on public.merchant_products to anon, authenticated;
grant insert, update, delete on public.merchant_products to authenticated;

drop policy if exists merchant_products_public_active_read on public.merchant_products;
create policy merchant_products_public_active_read
  on public.merchant_products for select
  to anon, authenticated
  using (status = 'active' or business_id = (select auth.uid()));

create or replace function private.is_verified_merchant_owner(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id = (select auth.uid())
    and exists (
      select 1 from public.merchant_accounts ma
      where ma.business_id = p_user_id and ma.is_verified = true
    );
$function$;

revoke all on function private.is_verified_merchant_owner(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_verified_merchant_owner(uuid) to authenticated;

drop policy if exists merchant_products_verified_owner_insert on public.merchant_products;
create policy merchant_products_verified_owner_insert
  on public.merchant_products for insert
  to authenticated
  with check (
    business_id = (select auth.uid())
    and (select private.is_verified_merchant_owner((select auth.uid())))
  );

drop policy if exists merchant_products_verified_owner_update on public.merchant_products;
create policy merchant_products_verified_owner_update
  on public.merchant_products for update
  to authenticated
  using (
    business_id = (select auth.uid())
    and (select private.is_verified_merchant_owner((select auth.uid())))
  )
  with check (
    business_id = (select auth.uid())
    and (select private.is_verified_merchant_owner((select auth.uid())))
  );

drop policy if exists merchant_products_verified_owner_delete on public.merchant_products;
create policy merchant_products_verified_owner_delete
  on public.merchant_products for delete
  to authenticated
  using (
    business_id = (select auth.uid())
    and (select private.is_verified_merchant_owner((select auth.uid())))
  );


