-- Customer order issue and refund-request intake. Money movement remains manual/controlled.
create table if not exists public.store_order_issues (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  business_id uuid not null references auth.users(id) on delete restrict,
  request_type text not null check (request_type in ('refund_request','not_received','damaged','wrong_item','missing_items','other')),
  description text not null check (char_length(description) between 15 and 2000),
  status text not null default 'open' check (status in ('open','under_review','resolved','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists store_order_issues_order_created_idx
  on public.store_order_issues(order_id, created_at desc);
create index if not exists store_order_issues_business_status_idx
  on public.store_order_issues(business_id, status, created_at desc);

create unique index if not exists store_order_issues_one_open_per_order_idx
  on public.store_order_issues(order_id)
  where status in ('open','under_review');

alter table public.store_order_issues enable row level security;
revoke all on table public.store_order_issues from anon, authenticated;
grant select on table public.store_order_issues to authenticated;

drop policy if exists store_order_issues_participant_read on public.store_order_issues;
create policy store_order_issues_participant_read
on public.store_order_issues for select to authenticated
using (
  buyer_id = (select auth.uid())
  or business_id = (select auth.uid())
);

create or replace function public.submit_store_order_issue(
  p_order_id uuid,
  p_request_type text,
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
  v_issue_id uuid;
  v_type text := lower(trim(coalesce(p_request_type, '')));
  v_description text := trim(coalesce(p_description, ''));
begin
  if v_actor is null then
    raise exception 'Sign in to contact the merchant about an order';
  end if;
  if v_type not in ('refund_request','not_received','damaged','wrong_item','missing_items','other') then
    raise exception 'Choose a valid order issue type';
  end if;
  if char_length(v_description) < 15 or char_length(v_description) > 2000 then
    raise exception 'Add between 15 and 2000 characters describing the issue';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;

  if not found or v_order.buyer_id is distinct from v_actor then
    raise exception 'Order not found';
  end if;
  if v_order.payment_status <> 'paid' then
    raise exception 'Only paid orders can have an issue or refund request submitted';
  end if;

  if exists (
    select 1 from public.store_order_issues
    where order_id = p_order_id and status in ('open','under_review')
  ) then
    raise exception 'This order already has an open support request';
  end if;

  insert into public.store_order_issues (
    order_id, buyer_id, business_id, request_type, description
  ) values (
    v_order.id, v_actor, v_order.business_id, v_type, v_description
  ) returning id into v_issue_id;

  insert into public.notifications (recipient_id, actor_id, kind, body)
  values (
    v_order.business_id,
    v_actor,
    'system',
    'A customer submitted an order support request for ' || v_order.order_reference || '. Review it in Business & Creator Suite.'
  );

  return jsonb_build_object(
    'success', true,
    'issue_id', v_issue_id,
    'status', 'open',
    'message', 'Your request has been sent to the merchant for review.'
  );
end;
$function$;

revoke all on function public.submit_store_order_issue(uuid,text,text) from public, anon;
grant execute on function public.submit_store_order_issue(uuid,text,text) to authenticated;
