-- Grant only participant reads for customer and merchant order history.
-- RLS policies from the secure merchant orders migration still enforce row ownership.
revoke all on table public.store_orders from anon, authenticated;
grant select on table public.store_orders to authenticated;

revoke all on table public.store_order_items from anon, authenticated;
grant select on table public.store_order_items to authenticated;
