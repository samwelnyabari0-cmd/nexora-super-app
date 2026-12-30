BEGIN;

SELECT plan(8);

INSERT INTO auth.users (id, email, raw_app_meta_data)
VALUES
  ('d1000000-0000-4000-8000-000000000001', 'nx-active-pro@example.test',
   '{"account_tier":"creator_pro","subscription_tier":"pro","subscription_expires_at":"2099-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000002', 'nx-expired-pro-creator@example.test',
   '{"account_tier":"creator_pro","subscription_tier":"pro","subscription_expires_at":"2000-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000003', 'nx-expired-studio-personal@example.test',
   '{"account_tier":"studio_vip","subscription_tier":"studio","subscription_expires_at":"2000-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000004', 'nx-active-studio@example.test',
   '{"account_tier":"studio_vip","subscription_tier":"studio","subscription_expires_at":"2099-01-01T00:00:00Z"}'::jsonb);

INSERT INTO public.profiles (id, account_type)
VALUES
  ('d1000000-0000-4000-8000-000000000001', 'personal'),
  ('d1000000-0000-4000-8000-000000000002', 'creator'),
  ('d1000000-0000-4000-8000-000000000003', 'personal'),
  ('d1000000-0000-4000-8000-000000000004', 'creator')
ON CONFLICT (id) DO UPDATE SET account_type = EXCLUDED.account_type;

INSERT INTO public.subscriptions
  (user_id, tier, status, current_period_start, current_period_end, last_payment_reference)
VALUES
  ('d1000000-0000-4000-8000-000000000001', 'pro', 'active', now() - interval '1 day', now() + interval '29 days', 'test-ref-1'),
  ('d1000000-0000-4000-8000-000000000002', 'pro', 'active', now() - interval '60 days', now() - interval '30 days', 'test-ref-2'),
  ('d1000000-0000-4000-8000-000000000003', 'studio', 'active', now() - interval '60 days', now() - interval '30 days', 'test-ref-3'),
  ('d1000000-0000-4000-8000-000000000004', 'studio', 'active', now() - interval '1 day', now() + interval '29 days', 'test-ref-4')
ON CONFLICT (user_id) DO UPDATE SET
  tier = EXCLUDED.tier,
  status = EXCLUDED.status,
  current_period_start = EXCLUDED.current_period_start,
  current_period_end = EXCLUDED.current_period_end;

SELECT is(
  private.daily_media_upload_limit('d1000000-0000-4000-8000-000000000001'),
  15,
  'an active Pro subscription receives 15 daily uploads'
);
SELECT is(
  private.account_storage_quota_bytes('d1000000-0000-4000-8000-000000000001'),
  50::bigint * 1024^3,
  'an active Pro subscription receives 50 GB storage'
);
SELECT is(
  private.daily_media_upload_limit('d1000000-0000-4000-8000-000000000002'),
  7,
  'an expired Pro subscription falls back to the free Creator allowance'
);
SELECT is(
  private.account_storage_quota_bytes('d1000000-0000-4000-8000-000000000002'),
  10::bigint * 1024^3,
  'an expired Pro subscription falls back to free Creator storage'
);
SELECT is(
  private.daily_media_upload_limit('d1000000-0000-4000-8000-000000000003'),
  3,
  'an expired Studio subscription falls back to the Personal upload allowance'
);
SELECT is(
  private.account_storage_quota_bytes('d1000000-0000-4000-8000-000000000003'),
  2::bigint * 1024^3,
  'an expired Studio subscription falls back to Personal storage'
);
SELECT is(
  private.daily_media_upload_limit('d1000000-0000-4000-8000-000000000004'),
  30,
  'an active Studio subscription receives 30 daily uploads'
);
SELECT is(
  private.account_storage_quota_bytes('d1000000-0000-4000-8000-000000000004'),
  250::bigint * 1024^3,
  'an active Studio subscription receives 250 GB storage'
);

SELECT * FROM finish();
ROLLBACK;
