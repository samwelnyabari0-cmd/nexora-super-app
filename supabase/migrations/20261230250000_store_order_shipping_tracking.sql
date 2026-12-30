-- Add private merchant shipment details and buyer-visible delivery notifications.
alter table public.store_orders
  add column if not exists shipping_carrier text,
  add column if not exists tracking_number text,
  add column if not exists tracking_url text,
  add column if not exists shipped_at timestamptz,
  add column if not exists delivered_at timestamptz;

drop function if exists public.advance_store_order_fulfillment(uuid, text);

create or replace function public.advance_store_order_fulfillment(
  p_order_id uuid,
  p_next_status text,
  p_shipping_carrier text default null,
  p_tracking_number text default null,
  p_tracking_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.store_orders%rowtype;
  v_allowed boolean := false;
  v_carrier text := nullif(trim(coalesce(p_shipping_carrier, '')), '');
  v_tracking text := nullif(trim(coalesce(p_tracking_number, '')), '');
  v_url text := nullif(trim(coalesce(p_tracking_url, '')), '');
  v_has_physical_items boolean := false;
  v_body text;
begin
  if v_actor is null then raise exception 'Sign in to manage orders'; end if;
  if p_next_status not in ('processing','shipped','delivered') then
    raise exception 'Unsupported fulfillment status';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;

  if not found then raise exception 'Order not found'; end if;
  if v_order.business_id is distinct from v_actor then
    raise exception 'Only the merchant can update this order';
  end if;
  if v_order.payment_status <> 'paid' then
    raise exception 'Only paid orders can be fulfilled';
  end if;

  v_allowed := (v_order.fulfillment_status = 'unfulfilled' and p_next_status = 'processing')
    or (v_order.fulfillment_status = 'processing' and p_next_status = 'shipped')
    or (v_order.fulfillment_status = 'shipped' and p_next_status = 'delivered');
  if not v_allowed then raise exception 'Invalid fulfillment status transition'; end if;

  if p_next_status = 'shipped' then
    select exists (
      select 1 from public.store_order_items
      where order_id = p_order_id and product_type = 'physical'
    ) into v_has_physical_items;

    if v_has_physical_items and (v_carrier is null or v_tracking is null) then
      raise exception 'A carrier and tracking number are required for physical shipments';
    end if;
    if length(coalesce(v_carrier, '')) > 80
      or length(coalesce(v_tracking, '')) > 120
      or length(coalesce(v_url, '')) > 1000 then
      raise exception 'Shipping details exceed the supported length';
    end if;
    if v_url is not null and v_url !~* '^https?://[^[:space:]]+$' then
      raise exception 'Tracking links must use HTTP or HTTPS';
    end if;
  end if;

  update public.store_orders
  set fulfillment_status = p_next_status,
      shipping_carrier = case when p_next_status = 'shipped' then v_carrier else shipping_carrier end,
      tracking_number = case when p_next_status = 'shipped' then v_tracking else tracking_number end,
      tracking_url = case when p_next_status = 'shipped' then v_url else tracking_url end,
      shipped_at = case when p_next_status = 'shipped' then now() else shipped_at end,
      delivered_at = case when p_next_status = 'delivered' then now() else delivered_at end
  where id = p_order_id;

  v_body := case p_next_status
    when 'processing' then 'Your Nexora order ' || v_order.order_reference || ' is being prepared.'
    when 'shipped' then 'Your Nexora order ' || v_order.order_reference || ' has shipped.'
    else 'Your Nexora order ' || v_order.order_reference || ' has been marked delivered.'
  end;

  if v_order.buyer_id is not null then
    insert into public.notifications (recipient_id, actor_id, kind, body)
    values (v_order.buyer_id, v_actor, 'system', v_body);
  end if;

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'fulfillment_status', p_next_status,
    'shipping_carrier', case when p_next_status = 'shipped' then v_carrier else v_order.shipping_carrier end,
    'tracking_number', case when p_next_status = 'shipped' then v_tracking else v_order.tracking_number end
  );
end;
$function$;

revoke all on function public.advance_store_order_fulfillment(uuid, text, text, text, text) from public, anon;
grant execute on function public.advance_store_order_fulfillment(uuid, text, text, text, text) to authenticated;
