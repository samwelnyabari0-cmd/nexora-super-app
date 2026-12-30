-- Apply creator marketplace commission using the creator's verified, unexpired Nexora plan.
-- Free = 15%, Pro = 10%, Studio = 5%. The fee snapshot is stored per earning row.

create or replace function private.creator_platform_fee_percent(p_creator_id uuid)
returns numeric(5,2)
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    (
      select case
        when lower(s.tier) = 'studio' then 5
        when lower(s.tier) = 'pro' then 10
        else 15
      end
      from public.subscriptions s
      where s.user_id = p_creator_id
        and s.status in ('active', 'trialing')
        and s.current_period_end is not null
        and s.current_period_end > now()
      order by s.current_period_end desc, s.updated_at desc
      limit 1
    ),
    15
  )::numeric(5,2);
$function$;

revoke execute on function private.creator_platform_fee_percent(uuid) from public, anon, authenticated;

alter table public.creator_earnings_ledger
  add column if not exists platform_fee_percent numeric(5,2);

-- Preserve the effective historical rate for existing ledger entries.
update public.creator_earnings_ledger
set platform_fee_percent = case
  when gross_amount_kes > 0 then round(platform_fee_kes * 100 / gross_amount_kes, 2)
  else 0
end
where platform_fee_percent is null;

alter table public.creator_earnings_ledger
  alter column platform_fee_percent set not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.creator_earnings_ledger'::regclass
      and conname = 'creator_earnings_ledger_platform_fee_percent_range'
  ) then
    alter table public.creator_earnings_ledger
      add constraint creator_earnings_ledger_platform_fee_percent_range
      check (platform_fee_percent >= 0 and platform_fee_percent <= 100);
  end if;
end;
$constraint$;

create or replace function private.snapshot_creator_earnings_fee_percent()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.platform_fee_percent := case
    when new.gross_amount_kes > 0
      then round(new.platform_fee_kes * 100 / new.gross_amount_kes, 2)
    else 0
  end;
  return new;
end;
$function$;

drop trigger if exists creator_earnings_fee_percent_snapshot
  on public.creator_earnings_ledger;

create trigger creator_earnings_fee_percent_snapshot
before insert on public.creator_earnings_ledger
for each row
execute function private.snapshot_creator_earnings_fee_percent();

-- Keep the existing payment processor and wallet-credit logic intact, changing
-- only the source of the fee rate from one global setting to the creator's plan.
do $commission$
declare
  v_definition text;
  v_updated_definition text;
begin
  select pg_get_functiondef(
    'private.process_creator_monetization_payment(text,text,numeric)'::regprocedure
  )
  into v_definition;

  v_updated_definition := regexp_replace(
    v_definition,
    'select platform_fee_percent[[:space:]]+into v_fee_percent[[:space:]]+from public[.]creator_monetization_platform_config[[:space:]]+where id = true;',
    'select private.creator_platform_fee_percent(v_payment.creator_id) into v_fee_percent;',
    'i'
  );

  if v_updated_definition = v_definition then
    raise exception 'Could not locate the platform fee lookup in private.process_creator_monetization_payment; refusing to apply a partial commission migration.';
  end if;

  execute v_updated_definition;
end;
$commission$;

comment on column public.creator_earnings_ledger.platform_fee_percent is
  'Commission percentage applied when this earning was processed; immutable historical snapshot.';
