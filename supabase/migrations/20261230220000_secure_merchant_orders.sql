-- Secure customer orders, immutable line-item snapshots and expiring stock reservations.
alter table public.store_orders
  add column if not exists reservation_expires_at timestamptz;

create table if not exists public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  product_id uuid references public.merchant_products(id) on delete set null,
  product_name text not null,
  sku text,
  product_type text not null check (product_type in ('physical','service')),
  unit_price_kes numeric(12,2) not null check (unit_price_kes > 0),
  quantity integer not null check (quantity between 1 and 99),
  line_total_kes numeric(12,2) not null check (line_total_kes > 0),
  selected_variant text,
  created_at timestamptz not null default now()
);
create index if not exists store_order_items_order_idx on public.store_order_items(order_id);
create index if not exists store_orders_buyer_created_idx on public.store_orders(buyer_id, created_at desc);
create index if not exists store_orders_business_created_idx on public.store_orders(business_id, created_at desc);

alter table public.store_order_items enable row level security;
drop policy if exists store_order_items_participant_read on public.store_order_items;
create policy store_order_items_participant_read on public.store_order_items
for select to authenticated
using (exists (
  select 1 from public.store_orders o
  where o.id = store_order_items.order_id
    and (o.buyer_id = (select auth.uid()) or o.business_id = (select auth.uid()))
));

drop policy if exists store_orders_participant_read on public.store_orders;
create policy store_orders_participant_read on public.store_orders
for select to authenticated
using (buyer_id = (select auth.uid()) or business_id = (select auth.uid()));

drop policy if exists store_orders_merchant_fulfillment_update on public.store_orders;
create policy store_orders_merchant_fulfillment_update on public.store_orders
for update to authenticated
using (business_id = (select auth.uid()) and payment_status = 'paid')
with check (
  business_id = (select auth.uid())
  and payment_status = 'paid'
  and fulfillment_status in ('processing','shipped','delivered','cancelled')
);

create or replace function private.release_expired_store_order_reservations()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order record;
  v_released integer := 0;
begin
  for v_order in
    select id from public.store_orders
    where payment_status = 'pending'
      and reservation_expires_at is not null
      and reservation_expires_at <= now()
    for update skip locked
  loop
    update public.merchant_products p
    set inventory_quantity = p.inventory_quantity + i.quantity,
        updated_at = now()
    from public.store_order_items i
    where i.order_id = v_order.id
      and i.product_id = p.id
      and i.product_type = 'physical';

    update public.store_orders
    set payment_status = 'failed',
        fulfillment_status = 'cancelled'
    where id = v_order.id and payment_status = 'pending';
    v_released := v_released + 1;
  end loop;
  return v_released;
end;
$function$;
revoke all on function private.release_expired_store_order_reservations() from public, anon, authenticated;
grant execute on function private.release_expired_store_order_reservations() to service_role;

create or replace function public.create_store_order(
  p_business_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_buyer uuid := auth.uid();
  v_item jsonb;
  v_product public.merchant_products%rowtype;
  v_order_id uuid;
  v_reference text;
  v_total numeric(12,2) := 0;
  v_quantity integer;
  v_product_id uuid;
  v_variant text;
  v_count integer := 0;
  v_lines jsonb := '[]'::jsonb;
begin
  if v_buyer is null then raise exception 'Sign in to place an order'; end if;
  if p_business_id is null or p_business_id = v_buyer then raise exception 'Invalid merchant'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    raise exception 'Choose between 1 and 20 products';
  end if;

  perform private.release_expired_store_order_reservations();

  if not exists (
    select 1 from public.merchant_accounts m
    where m.business_id = p_business_id and m.is_verified = true
      and m.paystack_subaccount_code is not null
      and m.platform_fee_percentage between 5 and 7
  ) then raise exception 'Merchant checkout is not ready'; end if;

  v_order_id := gen_random_uuid();
  v_reference := 'nx-order-' || replace(v_order_id::text, '-', '');

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    v_variant := nullif(left(trim(coalesce(v_item->>'variant','')),120),'');
    if v_quantity is null or v_quantity < 1 or v_quantity > 99 then raise exception 'Invalid product quantity'; end if;

    select * into v_product
    from public.merchant_products
    where id = v_product_id and business_id = p_business_id and status = 'active'
    for update;
    if not found then raise exception 'A selected product is no longer available'; end if;

    if v_product.product_type = 'physical' then
      update public.merchant_products
      set inventory_quantity = inventory_quantity - v_quantity, updated_at = now()
      where id = v_product.id and inventory_quantity >= v_quantity;
      if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    end if;

    if v_product.variants <> '[]'::jsonb and v_variant is null then
      raise exception 'Choose an option for %', v_product.name;
    end if;
    if v_variant is not null and not exists (
      select 1 from jsonb_array_elements_text(v_product.variants) as option(value) where option.value = v_variant
    ) then raise exception 'Invalid option for %', v_product.name; end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object('product_id',v_product.id,'product_name',v_product.name,'sku',v_product.sku,'product_type',v_product.product_type,'unit_price_kes',v_product.price_kes,'quantity',v_quantity,'line_total_kes',v_product.price_kes * v_quantity,'selected_variant',v_variant));
    v_total := v_total + (v_product.price_kes * v_quantity);
    v_count := v_count + 1;
  end loop;

  if v_total < 10 or v_total > 10000000 then raise exception 'Order total is outside the supported checkout range'; end if;
  insert into public.store_orders(id, order_reference, buyer_id, business_id, total_amount, payment_status, fulfillment_status, reservation_expires_at)
  values (v_order_id, v_reference, v_buyer, p_business_id, v_total, 'pending', 'unfulfilled', now() + interval '20 minutes');

  insert into public.store_order_items(order_id, product_id, product_name, sku, product_type, unit_price_kes, quantity, line_total_kes, selected_variant)
  select v_order_id, (line->>'product_id')::uuid, line->>'product_name', line->>'sku', line->>'product_type', (line->>'unit_price_kes')::numeric, (line->>'quantity')::integer, (line->>'line_total_kes')::numeric, line->>'selected_variant'
  from jsonb_array_elements(v_lines) line;

  return jsonb_build_object('order_id',v_order_id,'order_reference',v_reference,'total_amount_kes',v_total,'reservation_expires_at',now() + interval '20 minutes');
end;
$function$;

revoke all on function public.create_store_order(uuid,jsonb) from public, anon;
grant execute on function public.create_store_order(uuid,jsonb) to authenticated;

-- Expired pending reservations are released automatically every minute.
select cron.schedule(
  'nexora-release-expired-store-reservations',
  '* * * * *',
  $$select private.release_expired_store_order_reservations();$$
);
