-- Merchant-controlled fulfillment transitions; payment state remains webhook-controlled.
create or replace function public.advance_store_order_fulfillment(
  p_order_id uuid,
  p_next_status text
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

  update public.store_orders
  set fulfillment_status = p_next_status
  where id = p_order_id;

  return jsonb_build_object('success',true,'order_id',p_order_id,'fulfillment_status',p_next_status);
end;
$function$;

revoke all on function public.advance_store_order_fulfillment(uuid,text) from public, anon;
grant execute on function public.advance_store_order_fulfillment(uuid,text) to authenticated;