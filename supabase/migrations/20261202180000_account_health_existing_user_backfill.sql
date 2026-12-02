-- One-time baseline evaluation for accounts that existed before automation shipped.
-- This does not suspend accounts or mutate wallet/payment state. Unverified checks
-- remain not_verified; reports/strikes only create moderator review items.
do $$
declare
  v_user_id uuid;
begin
  for v_user_id in
    select u.id
    from auth.users u
    order by u.created_at, u.id
  loop
    perform public.evaluate_account_health(v_user_id);
  end loop;
end;
$$;
