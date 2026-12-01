drop policy if exists promotion_wallet_accounts_select_owner on public.promotion_wallet_accounts;
create policy promotion_wallet_accounts_select_owner on public.promotion_wallet_accounts
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.promotion_wallet_accounts to authenticated;

create or replace function public.get_my_promotion_wallet()
returns table(promotional_balance_minor bigint, withdrawable_earnings_minor bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.promotional_balance_minor, a.withdrawable_earnings_minor
  from public.promotion_wallet_accounts a
  where a.user_id = (select auth.uid());
$$;
revoke all on function public.get_my_promotion_wallet() from public, anon;
grant execute on function public.get_my_promotion_wallet() to authenticated;
