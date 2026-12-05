-- Treat the initial generic "review initiated" placeholders as pending verification,
-- not as moderator findings. Preserve every decision and audit row; only ignore these
-- exact bootstrap reasons when calculating current standing. Real moderator decisions
-- and restrictions continue to take precedence over automation.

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
      AND d.reason NOT IN (
        'Account health review initiated. This area is pending review of relevant account evidence against applicable Nexora policies. No restriction or eligibility approval is being made at this stage.',
        'Recommendations and discovery review initiated. Relevant recommendation, discovery and visibility evidence is pending assessment against applicable Nexora policies. No restriction or eligibility approval is being made at this stage.',
        'Monetization and wallet review initiated. Relevant monetization eligibility, wallet activity and applicable policy evidence is pending assessment. No payout approval, wallet restriction or eligibility decision is being made at this stage.',
        'Age and safety review initiated. Relevant age-assurance, safety and applicable policy evidence is pending assessment. No age-related restriction or eligibility approval is being made at this stage.',
        'Mini-Apps and wallet services review initiated. Relevant mini-app functionality, service access and applicable policy evidence is pending assessment. No service restriction or eligibility approval is being made at this stage.'
      )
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
        WHEN area = 'mini_apps_wallet_services' THEN 'required'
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
      'reason', reason,
      'standing_status', standing_status,
      'feature_access_status', feature_access_status,
      'verification_status', verification_status,
      'payment_verification_status', payment_verification_status,
      'reviewed_at', updated_at
    ) ORDER BY sort_order
  )
  INTO v_checks
  FROM presented;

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
  FROM (
    SELECT
      CASE
        WHEN d.status = 'restricted' THEN 'restricted'
        WHEN d.status = 'under_review' THEN 'under_review'
        WHEN e.evaluated_at IS NOT NULL
          AND (d.reviewed_at IS NULL OR e.evaluated_at > d.reviewed_at) THEN e.status
        ELSE coalesce(d.status, e.status, 'not_verified')
      END AS status
    FROM (VALUES
      ('content_messages'), ('recommendations_discovery'),
      ('monetization_wallet'), ('mini_apps_wallet_services'), ('age_safety')
    ) AS a(area)
    LEFT JOIN public.account_health_decisions d
      ON d.area = a.area AND d.user_id = v_user_id
      AND d.reason NOT IN (
        'Account health review initiated. This area is pending review of relevant account evidence against applicable Nexora policies. No restriction or eligibility approval is being made at this stage.',
        'Recommendations and discovery review initiated. Relevant recommendation, discovery and visibility evidence is pending assessment against applicable Nexora policies. No restriction or eligibility approval is being made at this stage.',
        'Monetization and wallet review initiated. Relevant monetization eligibility, wallet activity and applicable policy evidence is pending assessment. No payout approval, wallet restriction or eligibility decision is being made at this stage.',
        'Age and safety review initiated. Relevant age-assurance, safety and applicable policy evidence is pending assessment. No age-related restriction or eligibility approval is being made at this stage.',
        'Mini-Apps and wallet services review initiated. Relevant mini-app functionality, service access and applicable policy evidence is pending assessment. No service restriction or eligibility approval is being made at this stage.'
      )
    LEFT JOIN public.account_health_automated_evaluations e
      ON e.area = a.area AND e.user_id = v_user_id
  ) effective;
  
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
