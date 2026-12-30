-- Allow merchants to reply to buyer-submitted order issues without controlling refund or case resolution.
alter table public.store_order_issues
  add column if not exists merchant_response text;

create or replace function public.respond_to_store_order_issue(
  p_issue_id uuid,
  p_response text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_issue public.store_order_issues%rowtype;
  v_response text := trim(coalesce(p_response, ''));
begin
  if v_actor is null then raise exception 'Sign in to respond to an order issue'; end if;
  if char_length(v_response) < 15 or char_length(v_response) > 1500 then
    raise exception 'Your response must be between 15 and 1,500 characters';
  end if;

  select * into v_issue
  from public.store_order_issues
  where id = p_issue_id
  for update;

  if not found then raise exception 'Order issue not found'; end if;
  if v_issue.business_id is distinct from v_actor then
    raise exception 'Only the merchant can respond to this order issue';
  end if;
  if v_issue.status not in ('open','under_review') then
    raise exception 'This order issue is no longer open';
  end if;

  update public.store_order_issues
  set merchant_response = v_response,
      status = 'under_review',
      updated_at = now()
  where id = p_issue_id;

  insert into public.notifications(recipient_id, actor_id, kind, body)
  values (
    v_issue.buyer_id,
    v_actor,
    'system',
    'The merchant has responded to your Nexora order support request.'
  );

  return jsonb_build_object('success', true, 'status', 'under_review');
end;
$function$;

revoke all on function public.respond_to_store_order_issue(uuid,text) from public, anon;
grant execute on function public.respond_to_store_order_issue(uuid,text) to authenticated;
