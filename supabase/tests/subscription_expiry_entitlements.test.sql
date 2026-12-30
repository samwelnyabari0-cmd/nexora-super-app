BEGIN;

SELECT plan(17);

INSERT INTO auth.users (id, email, raw_app_meta_data)
VALUES
  ('d1000000-0000-4000-8000-000000000001', 'nx-active-pro@example.test',
   '{"account_tier":"creator_pro","subscription_tier":"pro","subscription_expires_at":"2099-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000002', 'nx-expired-pro-creator@example.test',
   '{"account_tier":"creator_pro","subscription_tier":"pro","subscription_expires_at":"2000-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000003', 'nx-expired-studio-personal@example.test',
   '{"account_tier":"studio_vip","subscription_tier":"studio","subscription_expires_at":"2000-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000004', 'nx-active-studio@example.test',
   '{"account_tier":"studio_vip","subscription_tier":"studio","subscription_expires_at":"2099-01-01T00:00:00Z"}'::jsonb),
  ('d1000000-0000-4000-8000-000000000005', 'nx-renewal-test@example.test', '{}'::jsonb);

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

SELECT is(
  (public.process_subscription_payment('d1000000-0000-4000-8000-000000000005', 'nx-renewal-test-1', 'pro', 99900)->>'processed')::boolean,
  true,
  'a verified payment activates the first paid period'
);
SELECT ok(
  (SELECT current_period_end >= now() + interval '29 days'
   FROM public.subscriptions
   WHERE user_id = 'd1000000-0000-4000-8000-000000000005'),
  'the first payment grants one month of access'
);

CREATE TEMP TABLE subscription_renewal_checkpoint AS
SELECT current_period_end
FROM public.subscriptions
WHERE user_id = 'd1000000-0000-4000-8000-000000000005';

SELECT is(
  (public.process_subscription_payment('d1000000-0000-4000-8000-000000000005', 'nx-renewal-test-2', 'pro', 99900)->>'processed')::boolean,
  true,
  'a new verified payment is accepted as a renewal'
);
SELECT ok(
  (SELECT s.current_period_end >= c.current_period_end + interval '29 days'
   FROM public.subscriptions s
   CROSS JOIN subscription_renewal_checkpoint c
   WHERE s.user_id = 'd1000000-0000-4000-8000-000000000005'),
  'renewal extends the existing paid period by one month'
);

CREATE TEMP TABLE subscription_duplicate_checkpoint AS
SELECT current_period_end
FROM public.subscriptions
WHERE user_id = 'd1000000-0000-4000-8000-000000000005';

SELECT is(
  (public.process_subscription_payment('d1000000-0000-4000-8000-000000000005', 'nx-renewal-test-2', 'pro', 99900)->>'duplicate')::boolean,
  true,
  'replayed payment references are recognized as duplicates'
);
SELECT ok(
  (SELECT s.current_period_end = c.current_period_end
   FROM public.subscriptions s
   CROSS JOIN subscription_duplicate_checkpoint c
   WHERE s.user_id = 'd1000000-0000-4000-8000-000000000005'),
  'duplicate payment delivery never extends access twice'
);

UPDATE public.subscriptions
SET current_period_start = now() - interval '2 months',
    current_period_end = now() - interval '1 day'
WHERE user_id = 'd1000000-0000-4000-8000-000000000005';

SELECT is(
  (public.process_subscription_payment('d1000000-0000-4000-8000-000000000005', 'nx-renewal-test-3', 'pro', 99900)->>'processed')::boolean,
  true,
  'a verified payment after expiry reactivates the plan'
);
SELECT ok(
  (SELECT current_period_start >= now() - interval '1 minute'
      AND current_period_start <= now() + interval '1 minute'
   FROM public.subscriptions
   WHERE user_id = 'd1000000-0000-4000-8000-000000000005'),
  'payment after expiry starts a fresh billing period immediately'
);
SELECT ok(
  (SELECT current_period_end >= now() + interval '29 days'
   FROM public.subscriptions
   WHERE user_id = 'd1000000-0000-4000-8000-000000000005'),
  'payment after expiry restores one full month of access'
);

DO $
DECLARE
  v_result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-000000000002', true);
  BEGIN
    PERFORM public.reserve_account_storage(
      'r2', 'nexora-media',
      'd1000000-0000-4000-8000-000000000002/posts/expired-pro-too-large.mp4',
      3::bigint * 1024 * 1024 * 1024
    );
    RAISE EXCEPTION 'Expired Pro Creator unexpectedly reserved a 3GB file.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'This file exceeds your current plan maximum%' THEN RAISE; END IF;
  END;

  v_result := public.reserve_account_storage(
    'r2', 'nexora-media',
    'd1000000-0000-4000-8000-000000000002/posts/expired-pro-allowed.mp4',
    2::bigint * 1024 * 1024 * 1024
  );
  IF coalesce((v_result->>'reserved')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Expired Pro Creator should retain the free Creator 2GB file limit.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-000000000003', true);
  BEGIN
    PERFORM public.reserve_account_storage(
      'r2', 'nexora-media',
      'd1000000-0000-4000-8000-000000000003/posts/expired-studio-too-large.mp4',
      1::bigint * 1024 * 1024 * 1024
    );
    RAISE EXCEPTION 'Expired Studio Personal unexpectedly reserved a 1GB file.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'This file exceeds your current plan maximum%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-000000000004', true);
  v_result := public.reserve_account_storage(
    'r2', 'nexora-media',
    'd1000000-0000-4000-8000-000000000004/posts/studio-10gb.mp4',
    10::bigint * 1024 * 1024 * 1024
  );
  IF coalesce((v_result->>'reserved')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Active Studio should allow the 10GB file limit.';
  END IF;
END $;

SELECT * FROM finish();
ROLLBACK;
