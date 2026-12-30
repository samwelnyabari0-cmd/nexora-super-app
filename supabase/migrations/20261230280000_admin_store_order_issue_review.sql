-- Add an audited, administrator-only review workflow for marketplace order issues.
alter table public.store_order_issues
  add column if not exists admin_decision text,
  add column if not exists admin_note text,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

alter table public.store_order_issues
  drop constraint if exists store_order_issues_admin_decision_check;
alter table public.store_order_issues
  add constraint store_order_issues_admin_decision_check
  check (admin_decision is null or admin_decision in (
    'refund_approved_pending_manual',
    'refund_declined',
    'resolved_no_refund',
    'needs_more_info'
  ));

create or replace function public.admin_get_store_order_issues(
  p_status text default 'all',
  p_limit integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null or public.is_platform_admin(v_actor) is distinct from true then
    raise exception 'Administrator access required';
  end if;

  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at desc), '[]'::jsonb)
  into v_result
  from (
    select
      i.id, i.order_id, i.buyer_id, i.business_id, i.request_type,
      i.description, i.status, i.merchant_response, i.admin_decision,
      i.admin_note, i.reviewed_at, i.created_at, i.updated_at,
      o.order_reference, o.total_amount, o.payment_status, o.fulfillment_status,
      coalesce(nullif(bp.display_name, ''), nullif(bp.handle, ''), 'NEXORA buyer') as buyer_name,
      bp.handle as buyer_handle,
      coalesce(nullif(mp.display_name, ''), nullif(mp.handle, ''), 'NEXORA merchant') as merchant_name,
      mp.handle as merchant_handle
    from public.store_order_issues i
    join public.store_orders o on o.id = i.order_id
    left join public.profiles bp on bp.id = i.buyer_id
    left join public.profiles mp on mp.id = i.business_id
    where p_status is null or p_status = 'all' or i.status = p_status
    order by i.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) rows;

  return v_result;
end;
$function$;

create or replace function public.admin_review_store_order_issue(
  p_issue_id uuid,
  p_decision text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_issue public.store_order_issues%rowtype;
  v_note text := trim(coalesce(p_note, ''));
  v_next_status text;
  v_message text;
begin
  if v_actor is null or public.is_platform_admin(v_actor) is distinct from true then
    raise exception 'Administrator access required';
  end if;
  if p_decision not in (
    'refund_approved_pending_manual',
    'refund_declined',
    'resolved_no_refund',
    'needs_more_info'
  ) then
    raise exception 'Invalid order issue decision';
  end if;
  if char_length(v_note) < 15 or char_length(v_note) > 1500 then
    raise exception 'Add an administrator note between 15 and 1,500 characters';
  end if;

  select * into v_issue
  from public.store_order_issues
  where id = p_issue_id
  for update;

  if not found then raise exception 'Order issue not found'; end if;
  if v_issue.status not in ('open', 'under_review') then
    raise exception 'This order issue has already been closed';
  end if;

  v_next_status := case
    when p_decision in ('refund_approved_pending_manual', 'needs_more_info') then 'under_review'
    else 'resolved'
  end;

  v_message := case p_decision
    when 'refund_approved_pending_manual' then 'NEXORA support has approved your refund request for manual payment review. No refund has been sent yet.'
    when 'refund_declined' then 'NEXORA support has reviewed your order issue and declined the refund request. See the case update for details.'
    when 'resolved_no_refund' then 'NEXORA support has marked your order issue as resolved without a refund.'
    else 'NEXORA support needs more information to continue reviewing your order issue.'
  end;

  update public.store_order_issues
  set admin_decision = p_decision,
      admin_note = v_note,
      reviewed_by = v_actor,
      reviewed_at = now(),
      status = v_next_status,
      updated_at = now()
  where id = p_issue_id;

  insert into public.platform_admin_audit_logs(
    actor_id, action, category, target_type, target_id, summary, metadata
  ) values (
    v_actor,
    'review_store_order_issue',
    'commerce',
    'store_order_issue',
    p_issue_id::text,
    'Reviewed marketplace order support case',
    jsonb_build_object('decision', p_decision, 'status', v_next_status, 'order_id', v_issue.order_id)
  );

  insert into public.notifications(recipient_id, actor_id, kind, body)
  values
    (v_issue.buyer_id, v_actor, 'system', v_message),
    (v_issue.business_id, v_actor, 'system', 'NEXORA support has updated a customer order support case.');

  return jsonb_build_object('success', true, 'status', v_next_status, 'decision', p_decision);
end;
$function$;

revoke all on function public.admin_get_store_order_issues(text,integer) from public, anon;
revoke all on function public.admin_review_store_order_issue(uuid,text,text) from public, anon;
grant execute on function public.admin_get_store_order_issues(text,integer) to authenticated;
grant execute on function public.admin_review_store_order_issue(uuid,text,text) to authenticated;
