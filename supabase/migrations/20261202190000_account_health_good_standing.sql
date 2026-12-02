-- Separate everyday account standing from formal identity, age and payment verification.
-- New accounts start in good standing. Only evidence-based review triggers or moderator
-- decisions change standing; sensitive services remain separately gated.

CREATE OR REPLACE FUNCTION public.evaluate_account_health(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email_confirmed_at timestamptz;
  v_phone_confirmed_at timestamptz;
  v_contact_verified boolean := false;
  v_strike_count integer := 0;
  v_reporter_count integer := 0;
  v_signals jsonb;
  v_area text;
  v_status text;
  v_reason text;
  v_previous_status text;
  v_trigger_code text;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required';
  END IF;

  SELECT u.email_confirmed_at, u.phone_confirmed_at
    INTO v_email_confirmed_at, v_phone_confirmed_at
  FROM auth.users u
  WHERE u.id = p_user_id;

  IF NOT FOUND THEN RETURN; END IF;

  v_contact_verified := v_email_confirmed_at IS NOT NULL
    OR v_phone_confirmed_at IS NOT NULL;

  SELECT count(*)::integer INTO v_strike_count
  FROM public.account_strikes s
  WHERE s.user_id = p_user_id;

  SELECT count(DISTINCT r.reporter_id)::integer INTO v_reporter_count
  FROM public.reports r
  WHERE r.status IN ('open', 'reviewing')
    AND r.created_at >= now() - interval '7 days'
    AND (
      (r.target_type = 'post' AND EXISTS (
        SELECT 1 FROM public.posts p
        WHERE p.id::text = r.target_id AND p.author_id = p_user_id
      ))
      OR
      (r.target_type = 'comment' AND EXISTS (
        SELECT 1 FROM public.post_comments c
        WHERE c.id::text = r.target_id AND c.user_id = p_user_id
      ))
    );

  v_signals := jsonb_build_object(
    'baseline_standing', 'good_standing',
    'contact_verified', v_contact_verified,
    'email_confirmed', v_email_confirmed_at IS NOT NULL,
    'phone_confirmed', v_phone_confirmed_at IS NOT NULL,
    'account_strike_count', v_strike_count,
    'distinct_open_reporters_7d', v_reporter_count,
    'reports_are_unverified', true
  );

  FOREACH v_area IN ARRAY ARRAY[
    'content_messages',
    'recommendations_discovery',
    'monetization_wallet',
    'mini_apps_wallet_services',
    'age_safety'
  ]
  LOOP
    v_trigger_code := NULL;

    IF v_area IN ('content_messages', 'recommendations_discovery') THEN
      IF v_strike_count > 0 THEN
        v_status := 'under_review';
        v_reason := 'An existing account strike requires moderator review. This signal does not automatically restrict the account.';
        v_trigger_code := 'account_strike_present';
      ELSIF v_reporter_count >= 3 THEN
        v_status := 'under_review';
        v_reason := 'Three or more distinct users have open reports against this account within seven days. Reports are unverified and require moderator review.';
        v_trigger_code := 'report_threshold_3_distinct_7d';
      ELSE
        v_status := 'eligible';
        v_reason := 'New and existing accounts start in good standing for everyday content, messaging and recommendations. This is baseline access, not identity, age or payout verification.';
      END IF;
    ELSIF v_area = 'monetization_wallet' THEN
      v_status := 'not_verified';
      v_reason := 'Creator monetization and withdrawals require separate identity, creator, payout-destination and risk checks. Good standing does not authorize payouts.';
    ELSIF v_area = 'mini_apps_wallet_services' THEN
      v_status := 'not_verified';
      v_reason := 'Ordinary Mini-App access is available while the account is in good standing. Paystack, M-Pesa and other sensitive payment services require their own checks.';
    ELSE
      v_status := 'not_verified';
      v_reason := 'The account starts in good standing with age-appropriate protections active. Age-restricted features require the dedicated age-assurance process.';
    END IF;

    SELECT e.status INTO v_previous_status
    FROM public.account_health_automated_evaluations e
    WHERE e.user_id = p_user_id AND e.area = v_area;

    INSERT INTO public.account_health_automated_evaluations
      (user_id, area, status, reason, rule_version, signals, evaluated_at)
    VALUES
      (p_user_id, v_area, v_status, v_reason, '2026-12-02.v2', v_signals, now())
    ON CONFLICT (user_id, area) DO UPDATE
      SET status = excluded.status,
          reason = excluded.reason,
          rule_version = excluded.rule_version,
          signals = excluded.signals,
          evaluated_at = excluded.evaluated_at;

    IF v_previous_status IS DISTINCT FROM v_status THEN
      INSERT INTO public.account_health_evaluation_events
        (user_id, area, previous_status, new_status, reason, rule_version, signals)
      VALUES
        (p_user_id, v_area, v_previous_status, v_status, v_reason, '2026-12-02.v2', v_signals);
    END IF;

    IF v_trigger_code IS NULL THEN
      UPDATE public.account_health_review_queue
      SET queue_status = 'dismissed', resolved_at = now()
      WHERE user_id = p_user_id AND area = v_area
        AND queue_status = 'open'
        AND trigger_code IN ('account_strike_present', 'report_threshold_3_distinct_7d');
    ELSE
      UPDATE public.account_health_review_queue
      SET queue_status = 'dismissed', resolved_at = now()
      WHERE user_id = p_user_id AND area = v_area
        AND queue_status = 'open' AND trigger_code <> v_trigger_code
        AND trigger_code IN ('account_strike_present', 'report_threshold_3_distinct_7d');
    END IF;

    IF v_trigger_code IS NOT NULL THEN
      INSERT INTO public.account_health_review_queue
        (user_id, area, trigger_code, reason, priority, first_seen_at, last_seen_at)
      VALUES
        (p_user_id, v_area, v_trigger_code, v_reason,
          CASE WHEN v_trigger_code = 'account_strike_present' THEN 20 ELSE 40 END,
          now(), now())
      ON CONFLICT (user_id, area, trigger_code)
        WHERE queue_status IN ('open', 'claimed')
      DO UPDATE SET reason = excluded.reason, last_seen_at = now();
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_account_health(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_account_health(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_my_account_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_checks jsonb;
  v_overall text;
  v_overall_standing text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  WITH areas(area, title, description, sort_order) AS (
    VALUES
      ('content_messages', 'Content & messages', 'Everyday posting, messaging and interactions.', 1),
      ('recommendations_discovery', 'Recommendations & discovery', 'Eligibility for feed, search and discovery recommendations.', 2),
      ('monetization_wallet', 'Monetization & wallet', 'Creator monetization eligibility and payout standing.', 3),
      ('mini_apps_wallet_services', 'Mini-Apps & wallet services', 'Mini-App access and Paystack / M-Pesa service availability.', 4),
      ('age_safety', 'Age & safety settings', 'Age-related protections and age-restricted feature access.', 5)
  ),
  effective AS (
    SELECT
      a.area, a.title, a.description, a.sort_order,
      CASE
        WHEN d.status = 'restricted' THEN 'restricted'
        WHEN d.status = 'under_review' THEN 'under_review'
        WHEN e.evaluated_at IS NOT NULL
          AND (d.reviewed_at IS NULL OR e.evaluated_at > d.reviewed_at) THEN e.status
        ELSE coalesce(d.status, e.status, 'not_verified')
      END AS status,
      CASE
        WHEN d.status IN ('restricted', 'under_review') THEN d.reason
        WHEN e.evaluated_at IS NOT NULL
          AND (d.reviewed_at IS NULL OR e.evaluated_at > d.reviewed_at) THEN e.reason
        ELSE coalesce(d.reason, e.reason)
      END AS reason,
      greatest(
        coalesce(d.reviewed_at, '-infinity'::timestamptz),
        coalesce(e.evaluated_at, '-infinity'::timestamptz)
      ) AS updated_at
    FROM areas a
    LEFT JOIN public.account_health_decisions d
      ON d.area = a.area AND d.user_id = v_user_id
    LEFT JOIN public.account_health_automated_evaluations e
      ON e.area = a.area AND e.user_id = v_user_id
  ),
  presented AS (
    SELECT *,
      CASE
        WHEN status = 'restricted' THEN 'restricted'
        WHEN status = 'under_review' THEN 'under_review'
        ELSE 'good_standing'
      END AS standing_status,
      CASE
        WHEN area IN ('content_messages', 'recommendations_discovery') THEN status
        WHEN area = 'mini_apps_wallet_services' AND status NOT IN ('restricted', 'under_review') THEN 'eligible'
        ELSE status
      END AS feature_access_status,
      CASE
        WHEN area IN ('content_messages', 'recommendations_discovery') THEN 'not_required'
        WHEN status = 'eligible' THEN 'verified'
        ELSE 'required'
      END AS verification_status,
      CASE
        WHEN area = 'mini_apps_wallet_services' AND status NOT IN ('restricted', 'under_review') THEN 'required'
        ELSE 'not_applicable'
      END AS payment_verification_status
    FROM effective
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'area', area,
      'title', title,
      'description', description,
      'status', status,
      'standing_status', standing_status,
      'feature_access_status', feature_access_status,
      'verification_status', verification_status,
      'payment_verification_status', payment_verification_status,
      'reason', reason,
      'reviewed_at', updated_at
    ) ORDER BY sort_order
  )
  INTO v_checks
  FROM presented;

  WITH areas(area) AS (
    VALUES
      ('content_messages'), ('recommendations_discovery'),
      ('monetization_wallet'), ('mini_apps_wallet_services'), ('age_safety')
  ),
  effective AS (
    SELECT
      CASE
        WHEN d.status = 'restricted' THEN 'restricted'
        WHEN d.status = 'under_review' THEN 'under_review'
        WHEN e.evaluated_at IS NOT NULL
          AND (d.reviewed_at IS NULL OR e.evaluated_at > d.reviewed_at) THEN e.status
        ELSE coalesce(d.status, e.status, 'not_verified')
      END AS status
    FROM areas a
    LEFT JOIN public.account_health_decisions d
      ON d.area = a.area AND d.user_id = v_user_id
    LEFT JOIN public.account_health_automated_evaluations e
      ON e.area = a.area AND e.user_id = v_user_id
  )
  SELECT
    CASE
      WHEN bool_or(status = 'restricted') THEN 'restricted'
      WHEN bool_or(status = 'under_review') THEN 'under_review'
      WHEN count(*) FILTER (WHERE status = 'eligible') = 5 THEN 'eligible'
      ELSE 'not_verified'
    END,
    CASE
      WHEN bool_or(status = 'restricted') THEN 'restricted'
      WHEN bool_or(status = 'under_review') THEN 'under_review'
      ELSE 'good_standing'
    END
  INTO v_overall, v_overall_standing
  FROM effective;

  RETURN jsonb_build_object(
    'overall_status', v_overall,
    'overall_standing', v_overall_standing,
    'checks', coalesce(v_checks, '[]'::jsonb),
    'verified_at', greatest(
      coalesce((SELECT max(reviewed_at) FROM public.account_health_decisions WHERE user_id = v_user_id), '-infinity'::timestamptz),
      coalesce((SELECT max(evaluated_at) FROM public.account_health_automated_evaluations WHERE user_id = v_user_id), '-infinity'::timestamptz)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_account_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_account_health() TO authenticated;
