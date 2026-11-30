create or replace function public.get_my_promotion_wallet()
returns table(promotional_balance_minor bigint, withdrawable_earnings_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(a.promotional_balance_minor, 0),
    coalesce(a.withdrawable_earnings_minor, 0)
  from (select (select auth.uid()) as user_id) u
  left join public.promotion_wallet_accounts a on a.user_id = u.user_id
  where u.user_id is not null;
$$;
revoke all on function public.get_my_promotion_wallet() from public, anon;
grant execute on function public.get_my_promotion_wallet() to authenticated;
