-- Restricted finance queue snapshot for the Admin-App. No client role can execute this RPC.
create or replace function public.get_promotion_withdrawal_admin_queue(
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_rows jsonb;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'Invalid withdrawal queue page size.';
  end if;
  select coalesce(jsonb_agg(row_to_json(q)::jsonb order by q.requested_at asc),'[]'::jsonb)
  into v_rows
  from (
    select id,user_id,method,destination_snapshot,
      requested_amount_minor::text as requested_amount_minor,
      fee_amount_minor::text as fee_amount_minor,
      payout_amount_minor::text as payout_amount_minor,
      currency,status,hold_reason,provider_reference,
      requested_at,reviewed_at,processed_at,completed_at
    from public.promotion_withdrawal_requests
    where status in ('pending','held_for_review','processing','queued')
    order by requested_at asc
    limit p_limit
  ) q;
  return jsonb_build_object(
    'withdrawals',v_rows,
    'counts',(select jsonb_build_object(
      'pending',count(*) filter(where status='pending'),
      'held_for_review',count(*) filter(where status='held_for_review'),
      'processing',count(*) filter(where status='processing'),
      'queued',count(*) filter(where status='queued')
    ) from public.promotion_withdrawal_requests),
    'generated_at',now()
  );
end;
$$;
revoke all on function public.get_promotion_withdrawal_admin_queue(integer)
  from public, anon, authenticated;
grant execute on function public.get_promotion_withdrawal_admin_queue(integer)
  to service_role;
