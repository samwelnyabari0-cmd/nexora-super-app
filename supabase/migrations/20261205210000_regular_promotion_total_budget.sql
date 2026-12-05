-- Regular Promotion budgets are campaign totals, not daily charges.
-- daily_budget remains a derived pacing hint for legacy delivery/reporting code.
alter table public.boost_campaigns
  drop constraint if exists boost_campaigns_daily_budget_check;

create or replace function public.create_wallet_boost_campaign(
  p_post_id uuid,
  p_daily_budget numeric,
  p_duration_days integer,
  p_goal text,
  p_targeting jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_total numeric(12,2);
  v_balance numeric(12,2);
  v_id uuid;
begin
  if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
  if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
  if p_daily_budget < 200 or p_daily_budget > 1000000 or p_duration_days not between 1 and 30 then
    raise exception 'Choose a total campaign budget from KES 200 to KES 1,000,000 and a duration from 1 to 30 days.';
  end if;
  if p_goal not in ('views','profile','messages') then
    raise exception 'Sponsored Pin competitions use the separate Sponsored Pin campaign flow.';
  end if;
  if jsonb_typeof(coalesce(p_targeting,'{}'::jsonb)) <> 'object' then raise exception 'Invalid audience targeting.'; end if;
  if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then
    raise exception 'Choose your own published public post.';
  end if;

  perform 1 from public.profiles where id=v_user for update;
  v_total := p_daily_budget;
  select coalesce(sum(case
    when kind='in' and status='completed' and verified_at is not null then amount
    when kind='out' and status='completed' then -amount
    else 0 end),0)
  into v_balance
  from public.wallet_txns where user_id=v_user and currency='KES';
  if v_balance < v_total then raise exception 'Insufficient Nexora Wallet balance. Top up or choose Paystack checkout.'; end if;

  insert into public.boost_campaigns(
    owner_id,post_id,goal,daily_budget,total_budget,duration_days,targeting,
    payment_method,status,starts_at,ends_at
  ) values (
    v_user,p_post_id,p_goal,round(v_total/p_duration_days,2),v_total,p_duration_days,
    coalesce(p_targeting,'{}'::jsonb),'wallet','active',now(),
    now()+make_interval(days=>p_duration_days)
  ) returning id into v_id;

  insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
  values(v_user,'out',v_total,'Nexora promotion escrow',
    'Total campaign budget reserved; delivery is paced across the selected duration. Unspent funds are refundable.',
    'KES','Nexora Wallet','completed',now());
  return v_id;
end;
$function$;

create or replace function public.create_pending_paystack_boost_campaign(
  p_post_id uuid,
  p_daily_budget numeric,
  p_duration_days integer,
  p_goal text,
  p_targeting jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
  if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
  if p_daily_budget < 200 or p_daily_budget > 1000000 or p_duration_days not between 1 and 30 then
    raise exception 'Choose a total campaign budget from KES 200 to KES 1,000,000 and a duration from 1 to 30 days.';
  end if;
  if p_goal not in ('views','profile','messages') then
    raise exception 'Sponsored Pin competitions use the separate Sponsored Pin campaign flow.';
  end if;
  if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then
    raise exception 'Choose your own published public post.';
  end if;
  insert into public.boost_campaigns(
    owner_id,post_id,goal,daily_budget,total_budget,duration_days,targeting,payment_method,status
  ) values (
    v_user,p_post_id,p_goal,round(p_daily_budget/p_duration_days,2),p_daily_budget,
    p_duration_days,coalesce(p_targeting,'{}'::jsonb),'paystack','pending_payment'
  ) returning id into v_id;
  return v_id;
end;
$function$;

revoke all on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb) from public, anon;
grant execute on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb) to authenticated;
revoke all on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb) from public, anon;
grant execute on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb) to authenticated;
