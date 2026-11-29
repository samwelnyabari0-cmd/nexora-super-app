-- Paid boost campaign escrow and delivery ledger. Applied to the Nexora Supabase project.
create table if not exists public.boost_campaigns (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 post_id uuid not null references public.user_media_posts(id) on delete cascade,
 goal text not null check(goal in ('views','profile','messages','pin')),
 daily_budget numeric(12,2) not null check(daily_budget>=100), total_budget numeric(12,2) not null check(total_budget>0),
 spent_amount numeric(12,4) not null default 0 check(spent_amount>=0), platform_fee numeric(12,2) not null default 0 check(platform_fee>=0),
 currency varchar(3) not null default 'KES' check(currency='KES'), duration_days integer not null check(duration_days between 1 and 30),
 targeting jsonb not null default '{}'::jsonb, payment_method text not null check(payment_method in ('wallet','paystack')),
 payment_reference text unique, status text not null default 'pending_payment' check(status in ('pending_payment','active','paused','completed','cancelled','payment_failed')),
 starts_at timestamptz, ends_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(spent_amount<=total_budget)
);
create index if not exists boost_campaigns_delivery_idx on public.boost_campaigns(status,starts_at,ends_at) where status='active';
create index if not exists boost_campaigns_owner_idx on public.boost_campaigns(owner_id,created_at desc);
alter table public.boost_campaigns enable row level security;
drop policy if exists boost_campaigns_select_owner on public.boost_campaigns;
create policy boost_campaigns_select_owner on public.boost_campaigns for select to authenticated using(owner_id=(select auth.uid()));
revoke all on public.boost_campaigns from anon,authenticated;
grant select on public.boost_campaigns to authenticated;
grant all on public.boost_campaigns to service_role;

create table if not exists public.boost_impressions(
 id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.boost_campaigns(id) on delete cascade,
 viewer_id uuid not null references auth.users(id) on delete cascade, viewed_on date not null default(now() at time zone 'UTC')::date,
 charged_amount numeric(12,4) not null default 0, action text check(action in('view','profile_visit','follow','message','click')),
 created_at timestamptz not null default now(), unique(campaign_id,viewer_id,viewed_on)
);
create index if not exists boost_impressions_campaign_date_idx on public.boost_impressions(campaign_id,viewed_on);
alter table public.boost_impressions enable row level security;
revoke all on public.boost_impressions from anon,authenticated;
grant all on public.boost_impressions to service_role;

create or replace function public.create_wallet_boost_campaign(p_post_id uuid,p_daily_budget numeric,p_duration_days integer,p_goal text,p_targeting jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_total numeric(12,2); v_balance numeric(12,2); v_id uuid;
begin
 if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
 if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
 if p_daily_budget<100 or p_daily_budget>5000 or p_duration_days not between 1 and 30 then raise exception 'Choose a valid daily budget and duration.'; end if;
 if p_goal not in('views','profile','messages','pin') then raise exception 'Invalid campaign goal.'; end if;
 if jsonb_typeof(coalesce(p_targeting,'{}'::jsonb))<>'object' then raise exception 'Invalid audience targeting.'; end if;
 if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then raise exception 'Choose your own published public post.'; end if;
 v_total:=p_daily_budget*p_duration_days;
 select coalesce(sum(case when kind='in' and status='completed' and verified_at is not null then amount when kind='out' and status='completed' then -amount else 0 end),0) into v_balance from public.wallet_txns where user_id=v_user and currency='KES';
 if v_balance<v_total then raise exception 'Insufficient Nexora Wallet balance. Top up or choose Paystack checkout.'; end if;
 insert into public.boost_campaigns(owner_id,post_id,goal,daily_budget,total_budget,duration_days,targeting,payment_method,status,starts_at,ends_at)
 values(v_user,p_post_id,p_goal,p_daily_budget,v_total,p_duration_days,coalesce(p_targeting,'{}'::jsonb),'wallet','active',now(),now()+make_interval(days=>p_duration_days)) returning id into v_id;
 insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
 values(v_user,'out',v_total,'Nexora boost escrow','Reserved campaign budget; unspent amount is refundable to Nexora Wallet.','KES','Nexora Wallet','completed',now());
 return v_id;
end; $$;
revoke all on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb) from public,anon;
grant execute on function public.create_wallet_boost_campaign(uuid,numeric,integer,text,jsonb) to authenticated;

create or replace function public.create_pending_paystack_boost_campaign(p_post_id uuid,p_daily_budget numeric,p_duration_days integer,p_goal text,p_targeting jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_id uuid;
begin
 if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
 if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
 if p_daily_budget<100 or p_daily_budget>5000 or p_duration_days not between 1 and 30 then raise exception 'Choose a valid daily budget and duration.'; end if;
 if p_goal not in('views','profile','messages','pin') then raise exception 'Invalid campaign goal.'; end if;
 if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then raise exception 'Choose your own published public post.'; end if;
 insert into public.boost_campaigns(owner_id,post_id,goal,daily_budget,total_budget,duration_days,targeting,payment_method,status)
 values(v_user,p_post_id,p_goal,p_daily_budget,p_daily_budget*p_duration_days,p_duration_days,coalesce(p_targeting,'{}'::jsonb),'paystack','pending_payment') returning id into v_id;
 return v_id;
end; $$;
revoke all on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb) from public,anon;
grant execute on function public.create_pending_paystack_boost_campaign(uuid,numeric,integer,text,jsonb) to authenticated;

create or replace function public.activate_paystack_boost_campaign(p_campaign_id uuid,p_owner_id uuid,p_reference text,p_paid_amount numeric)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_campaign public.boost_campaigns%rowtype;
begin
 if coalesce(current_setting('role',true),'')<>'service_role' then raise exception 'Server verification required.'; end if;
 select * into v_campaign from public.boost_campaigns where id=p_campaign_id and owner_id=p_owner_id for update;
 if not found then raise exception 'Campaign not found.'; end if;
 if v_campaign.status='active' and v_campaign.payment_reference=p_reference then return true; end if;
 if v_campaign.status<>'pending_payment' or v_campaign.payment_method<>'paystack' then raise exception 'Campaign is not awaiting payment.'; end if;
 if p_paid_amount<>v_campaign.total_budget then raise exception 'Verified payment amount does not match campaign budget.'; end if;
 update public.boost_campaigns set status='active',payment_reference=p_reference,starts_at=now(),ends_at=now()+make_interval(days=>duration_days),updated_at=now() where id=p_campaign_id;
 insert into public.wallet_txns(user_id,kind,amount,label,note,gateway_reference,currency,payment_channel,status,verified_at)
 values(p_owner_id,'in',p_paid_amount,'Paystack boost payment','Verified direct campaign payment.',p_reference,'KES','Paystack','completed',now()) on conflict(gateway_reference) where gateway_reference is not null do nothing;
 insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
 values(p_owner_id,'out',p_paid_amount,'Paystack boost escrow','Campaign budget reserved for paced delivery.','KES','Nexora Boost Escrow','completed',now());
 return true;
end; $$;
revoke all on function public.activate_paystack_boost_campaign(uuid,uuid,text,numeric) from public,anon,authenticated;
grant execute on function public.activate_paystack_boost_campaign(uuid,uuid,text,numeric) to service_role;

create or replace function public.set_boost_campaign_status(p_campaign_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_campaign public.boost_campaigns%rowtype; v_refund numeric(12,2);
begin
 select * into v_campaign from public.boost_campaigns where id=p_campaign_id and owner_id=v_user for update;
 if not found then raise exception 'Campaign not found.'; end if;
 if p_action='pause' and v_campaign.status='active' then update public.boost_campaigns set status='paused',updated_at=now() where id=p_campaign_id;
 elsif p_action='resume' and v_campaign.status='paused' and v_campaign.ends_at>now() and v_campaign.spent_amount<v_campaign.total_budget then update public.boost_campaigns set status='active',updated_at=now() where id=p_campaign_id;
 elsif p_action='cancel' and v_campaign.status in('active','paused','pending_payment') then
  if v_campaign.payment_method='wallet' then v_refund:=greatest(0,v_campaign.total_budget-v_campaign.spent_amount);
   if v_refund>0 then insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at) values(v_user,'in',v_refund,'Boost campaign refund','Unspent campaign escrow returned after cancellation.','KES','Nexora Wallet','completed',now()); end if;
  else v_refund:=0; end if;
  update public.boost_campaigns set status='cancelled',updated_at=now() where id=p_campaign_id;
  return jsonb_build_object('status','cancelled','wallet_refund',v_refund,'refund_note',case when v_campaign.payment_method='paystack' then 'Direct Paystack refund must be processed through the gateway.' else 'Unspent escrow returned to wallet.' end);
 else raise exception 'That campaign action is not available.'; end if;
 return jsonb_build_object('status',p_action);
end; $$;
revoke all on function public.set_boost_campaign_status(uuid,text) from public,anon;
grant execute on function public.set_boost_campaign_status(uuid,text) to authenticated;

create or replace function public.record_boost_impression(p_campaign_id uuid,p_action text default 'view')
returns boolean language plpgsql security definer set search_path='' as $$
declare v_viewer uuid:=auth.uid(); v_campaign public.boost_campaigns%rowtype; v_cpm numeric; v_charge numeric(12,4); v_daily numeric;
begin
 if v_viewer is null then return false; end if;
 select * into v_campaign from public.boost_campaigns where id=p_campaign_id and status='active' and starts_at<=now() and ends_at>now() for update;
 if not found or v_campaign.owner_id=v_viewer then return false; end if;
 v_cpm:=case v_campaign.goal when 'profile' then 220 when 'messages' then 300 when 'pin' then 200 else 150 end; v_charge:=v_cpm/1000.0;
 select coalesce(sum(charged_amount),0) into v_daily from public.boost_impressions where campaign_id=p_campaign_id and viewed_on=(now() at time zone 'UTC')::date;
 if v_daily+v_charge>v_campaign.daily_budget or v_campaign.spent_amount+v_charge>v_campaign.total_budget then return false; end if;
 insert into public.boost_impressions(campaign_id,viewer_id,charged_amount,action) values(p_campaign_id,v_viewer,v_charge,p_action) on conflict(campaign_id,viewer_id,viewed_on) do nothing;
 if not found then return false; end if;
 update public.boost_campaigns set spent_amount=spent_amount+v_charge,updated_at=now() where id=p_campaign_id;
 return true;
end; $$;
revoke all on function public.record_boost_impression(uuid,text) from public,anon;
grant execute on function public.record_boost_impression(uuid,text) to authenticated;

create or replace function public.get_sponsored_boost_reels(p_limit integer default 2)
returns table(campaign_id uuid,post_id uuid,owner_id uuid,caption text,media_url text,media_type text,thumbnail_url text,media_storage_provider text,media_storage_key text,thumbnail_storage_provider text,thumbnail_storage_key text,created_at timestamptz,goal text)
language sql stable security definer set search_path='' as $$
 select c.id,m.id,m.user_id,m.caption,m.media_url,m.media_type,m.thumbnail_url,m.media_storage_provider,m.media_storage_key,m.thumbnail_storage_provider,m.thumbnail_storage_key,m.created_at,c.goal
 from public.boost_campaigns c join public.user_media_posts m on m.id=c.post_id left join public.profiles p on p.id=m.user_id
 where auth.uid() is not null and c.status='active' and c.starts_at<=now() and c.ends_at>now() and c.owner_id<>auth.uid()
 and m.audience='public' and m.content_type='reel' and coalesce(p.private_profile,false)=false and c.spent_amount<c.total_budget
 and not exists(select 1 from public.boost_impressions i where i.campaign_id=c.id and i.viewer_id=auth.uid() and i.viewed_on=(now() at time zone 'UTC')::date)
 and (select coalesce(sum(i.charged_amount),0) from public.boost_impressions i where i.campaign_id=c.id and i.viewed_on=(now() at time zone 'UTC')::date)<c.daily_budget
 and (coalesce(c.targeting->>'interest','all')='all' or coalesce(c.targeting->>'interest','')='' or m.tags @> array[c.targeting->>'interest']::text[] or exists(select 1 from public.profiles vp where vp.id=auth.uid() and vp.interests @> array[c.targeting->>'interest']::text[]))
 order by (c.daily_budget-(select coalesce(sum(i.charged_amount),0) from public.boost_impressions i where i.campaign_id=c.id and i.viewed_on=(now() at time zone 'UTC')::date)) desc,c.created_at asc
 limit greatest(0,least(coalesce(p_limit,2),5));
$$;
revoke all on function public.get_sponsored_boost_reels(integer) from public,anon;
grant execute on function public.get_sponsored_boost_reels(integer) to authenticated;


create or replace function public.get_my_boost_campaign_stats()
returns table(campaign_id uuid,impressions bigint,profile_visits bigint,follows bigint,messages bigint,clicks bigint,recorded_spend numeric)
language sql stable security definer set search_path='' as $$
 select c.id,count(i.id),count(i.id) filter(where i.action='profile_visit'),count(i.id) filter(where i.action='follow'),
 count(i.id) filter(where i.action='message'),count(i.id) filter(where i.action='click'),coalesce(sum(i.charged_amount),0)
 from public.boost_campaigns c left join public.boost_impressions i on i.campaign_id=c.id
 where c.owner_id=auth.uid() group by c.id;
$$;
revoke all on function public.get_my_boost_campaign_stats() from public,anon;
grant execute on function public.get_my_boost_campaign_stats() to authenticated;

create or replace function public.record_boost_action(p_campaign_id uuid,p_action text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or p_action not in('profile_visit','follow','message','click') then return false; end if;
 update public.boost_impressions i set action=p_action from public.boost_campaigns c
 where i.campaign_id=c.id and i.campaign_id=p_campaign_id and i.viewer_id=v_user
 and i.viewed_on=(now() at time zone 'UTC')::date and c.owner_id<>v_user and i.action='view';
 return found;
end; $$;
revoke all on function public.record_boost_action(uuid,text) from public,anon;
grant execute on function public.record_boost_action(uuid,text) to authenticated;


-- Serialize wallet-funded launches, settle expired campaigns and close budgets at cap.
create or replace function public.create_wallet_boost_campaign(p_post_id uuid,p_daily_budget numeric,p_duration_days integer,p_goal text,p_targeting jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_total numeric(12,2); v_balance numeric(12,2); v_id uuid;
begin
 if v_user is null then raise exception 'Sign in to launch a promotion.'; end if;
 if public.is_my_account_suspended() is distinct from false then raise exception 'Account status does not allow promotions.'; end if;
 if p_daily_budget<100 or p_daily_budget>5000 or p_duration_days not between 1 and 30 then raise exception 'Choose a valid daily budget and duration.'; end if;
 if p_goal not in('views','profile','messages','pin') then raise exception 'Invalid campaign goal.'; end if;
 if jsonb_typeof(coalesce(p_targeting,'{}'::jsonb))<>'object' then raise exception 'Invalid audience targeting.'; end if;
 if not exists(select 1 from public.user_media_posts m where m.id=p_post_id and m.user_id=v_user and m.audience='public') then raise exception 'Choose your own published public post.'; end if;
 perform 1 from public.profiles where id=v_user for update;
 v_total:=p_daily_budget*p_duration_days;
 select coalesce(sum(case when kind='in' and status='completed' and verified_at is not null then amount when kind='out' and status='completed' then -amount else 0 end),0) into v_balance from public.wallet_txns where user_id=v_user and currency='KES';
 if v_balance<v_total then raise exception 'Insufficient Nexora Wallet balance. Top up or choose Paystack checkout.'; end if;
 insert into public.boost_campaigns(owner_id,post_id,goal,daily_budget,total_budget,duration_days,targeting,payment_method,status,starts_at,ends_at)
 values(v_user,p_post_id,p_goal,p_daily_budget,v_total,p_duration_days,coalesce(p_targeting,'{}'::jsonb),'wallet','active',now(),now()+make_interval(days=>p_duration_days)) returning id into v_id;
 insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
 values(v_user,'out',v_total,'Nexora boost escrow','Reserved campaign budget; unspent amount is refundable to Nexora Wallet.','KES','Nexora Wallet','completed',now());
 return v_id;
end; $$;

create or replace function public.record_boost_impression(p_campaign_id uuid,p_action text default 'view')
returns boolean language plpgsql security definer set search_path='' as $$
declare v_viewer uuid:=auth.uid(); v_campaign public.boost_campaigns%rowtype; v_cpm numeric; v_charge numeric(12,4); v_daily numeric;
begin
 if v_viewer is null then return false; end if;
 select * into v_campaign from public.boost_campaigns where id=p_campaign_id and status='active' and starts_at<=now() and ends_at>now() for update;
 if not found or v_campaign.owner_id=v_viewer then return false; end if;
 v_cpm:=case v_campaign.goal when 'profile' then 220 when 'messages' then 300 when 'pin' then 200 else 150 end; v_charge:=v_cpm/1000.0;
 select coalesce(sum(charged_amount),0) into v_daily from public.boost_impressions where campaign_id=p_campaign_id and viewed_on=(now() at time zone 'UTC')::date;
 if v_daily+v_charge>v_campaign.daily_budget or v_campaign.spent_amount+v_charge>v_campaign.total_budget then return false; end if;
 insert into public.boost_impressions(campaign_id,viewer_id,charged_amount,action) values(p_campaign_id,v_viewer,v_charge,p_action) on conflict(campaign_id,viewer_id,viewed_on) do nothing;
 if not found then return false; end if;
 update public.boost_campaigns set spent_amount=spent_amount+v_charge,status=case when spent_amount+v_charge>=total_budget then 'completed' else status end,updated_at=now() where id=p_campaign_id;
 return true;
end; $$;

create or replace function public.settle_my_expired_boost_campaigns()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_campaign record; v_refund numeric(12,2):=0; v_total_refund numeric(12,2):=0; v_count integer:=0;
begin
 if v_user is null then raise exception 'Sign in required.'; end if;
 for v_campaign in select * from public.boost_campaigns where owner_id=v_user and status='active' and ends_at<=now() for update loop
  if v_campaign.payment_method='wallet' then
   v_refund:=greatest(0,v_campaign.total_budget-v_campaign.spent_amount); v_total_refund:=v_total_refund+v_refund;
   if v_refund>0 then insert into public.wallet_txns(user_id,kind,amount,label,note,currency,payment_channel,status,verified_at)
    values(v_user,'in',v_refund,'Boost campaign completion refund','Unspent campaign escrow returned after scheduled campaign end.','KES','Nexora Wallet','completed',now()); end if;
  end if;
  update public.boost_campaigns set status='completed',updated_at=now() where id=v_campaign.id;
  v_count:=v_count+1;
 end loop;
 return jsonb_build_object('completed_campaigns',v_count,'wallet_refund',v_total_refund);
end; $$;
revoke all on function public.settle_my_expired_boost_campaigns() from public,anon;
grant execute on function public.settle_my_expired_boost_campaigns() to authenticated;
