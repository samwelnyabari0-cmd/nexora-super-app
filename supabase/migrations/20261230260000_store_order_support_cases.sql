-- Buyer-submitted marketplace order issues. Refunds remain a separately reviewed action.
create table if not exists public.store_order_support_cases (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('not_received','damaged','wrong_item','not_as_described','payment_problem','other')),
  description text not null check (char_length(trim(description)) between 20 and 2000),
  status text not null default 'submitted' check (status in ('submitted','under_review','resolved','declined','closed')),
  staff_response text,
  merchant_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_order_support_cases_buyer_created_idx
  on public.store_order_support_cases(buyer_id, created_at desc);
create index if not exists store_order_support_cases_business_created_idx
  on public.store_order_support_cases(business_id, created_at desc);
create unique index if not exists store_order_support_cases_one_open_per_order_idx
  on public.store_order_support_cases(order_id)
  where status in ('submitted','under_review');

alter table public.store_order_support_cases enable row level security;
drop policy if exists store_order_support_cases_participant_read on public.store_order_support_cases;
create policy store_order_support_cases_participant_read
  on public.store_order_support_cases for select to authenticated
  using (buyer_id = (select auth.uid()) or business_id = (select auth.uid()));
revoke all on public.store_order_support_cases from anon, authenticated;
grant select on public.store_order_support_cases to authenticated;

create or replace function public.create_store_order_support_case(
  p_order_id uuid,
  p_reason text,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.store_orders%rowtype;
  v_case_id uuid;
  v_description text := trim(coalesce(p_description, ''));
begin
  if v_actor is null then raise exception 'Sign in to contact marketplace support'; end if;
  if p_reason not in ('not_received','damaged','wrong_item','not_as_described','payment_problem','other') then
    raise exception 'Choose a valid order issue reason';
  end if;
  if char_length(v_description) < 20 or char_length(v_description) > 2000 then
    raise exception 'Describe the issue in 20 to 2000 characters';
  end if;

  select * into v_order from public.store_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.buyer_id is distinct from v_actor then raise exception 'Only the buyer can open a support case'; end if;
  if v_order.created_at < now() - interval '90 days' then raise exception 'This order is outside the 90-day support window'; end if;

  insert into public.store_order_support_cases(order_id,buyer_id,business_id,reason,description)
  values (v_order.id,v_actor,v_order.business_id,p_reason,v_description)
  returning id into v_case_id;

  insert into public.notifications(recipient_id,actor_id,kind,body)
  values (v_order.business_id,v_actor,'system','A buyer has submitted a support request for order ' || v_order.order_reference || '.');

  return jsonb_build_object('success',true,'case_id',v_case_id,'status','submitted');
exception
  when unique_violation then
    raise exception 'There is already an open support request for this order';
end;
$function$;
revoke all on function public.create_store_order_support_case(uuid,text,text) from public, anon;
grant execute on function public.create_store_order_support_case(uuid,text,text) to authenticated;

create or replace function public.respond_store_order_support_case(
  p_case_id uuid,
  p_response text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_case public.store_order_support_cases%rowtype;
  v_response text := trim(coalesce(p_response, ''));
begin
  if v_actor is null then raise exception 'Sign in to respond to support requests'; end if;
  if char_length(v_response) < 20 or char_length(v_response) > 1500 then
    raise exception 'Your response must be 20 to 1,500 characters';
  end if;
  select * into v_case from public.store_order_support_cases where id = p_case_id for update;
  if not found then raise exception 'Support request not found'; end if;
  if v_case.business_id is distinct from v_actor then raise exception 'Only the merchant can respond to this request'; end if;
  if v_case.status not in ('submitted','under_review') then raise exception 'This support request is no longer open'; end if;
  update public.store_order_support_cases
  set merchant_response = v_response, status = 'under_review', updated_at = now()
  where id = p_case_id;
  insert into public.notifications(recipient_id,actor_id,kind,body)
  values (v_case.buyer_id,v_actor,'system','The merchant has responded to your Nexora order support request.');
  return jsonb_build_object('success',true,'status','under_review');
end;
$function$;
revoke all on function public.respond_store_order_support_case(uuid,text) from public, anon;
grant execute on function public.respond_store_order_support_case(uuid,text) to authenticated;
