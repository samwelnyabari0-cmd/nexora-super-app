begin;

select plan(6);

insert into auth.users (id, email, raw_app_meta_data)
values
  ('d2000000-0000-4000-8000-000000000001', 'nx-fee-pro@example.test', '{}'::jsonb),
  ('d2000000-0000-4000-8000-000000000002', 'nx-fee-studio@example.test', '{}'::jsonb),
  ('d2000000-0000-4000-8000-000000000003', 'nx-fee-expired@example.test', '{}'::jsonb),
  ('d2000000-0000-4000-8000-000000000004', 'nx-fee-free@example.test', '{}'::jsonb);

insert into public.subscriptions
  (user_id, tier, status, current_period_start, current_period_end, last_payment_reference)
values
  ('d2000000-0000-4000-8000-000000000001', 'pro', 'active', now() - interval '1 day', now() + interval '29 days', 'fee-test-pro'),
  ('d2000000-0000-4000-8000-000000000002', 'studio', 'active', now() - interval '1 day', now() + interval '29 days', 'fee-test-studio'),
  ('d2000000-0000-4000-8000-000000000003', 'studio', 'active', now() - interval '60 days', now() - interval '30 days', 'fee-test-expired');

select is(
  private.creator_platform_fee_percent('d2000000-0000-4000-8000-000000000001'),
  10::numeric,
  'an active Pro creator pays a 10 percent platform commission'
);

select is(
  private.creator_platform_fee_percent('d2000000-0000-4000-8000-000000000002'),
  5::numeric,
  'an active Studio creator pays a 5 percent platform commission'
);

select is(
  private.creator_platform_fee_percent('d2000000-0000-4000-8000-000000000003'),
  15::numeric,
  'an expired Studio creator falls back to the 15 percent Free commission'
);

select is(
  private.creator_platform_fee_percent('d2000000-0000-4000-8000-000000000004'),
  15::numeric,
  'a creator without a paid subscription pays the 15 percent Free commission'
);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'creator_earnings_ledger'
      and column_name = 'platform_fee_percent'
      and is_nullable = 'NO'
  ),
  'the earnings ledger stores a non-null commission-rate snapshot'
);

select like(
  pg_get_functiondef('private.process_creator_monetization_payment(text,text,numeric)'::regprocedure),
  '%private.creator_platform_fee_percent(v_payment.creator_id)%',
  'the verified payment processor uses the creator plan commission'
);

select * from finish();
rollback;
