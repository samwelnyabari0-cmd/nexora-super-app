export type VerificationCapability =
  | "person_identity"
  | "age_assurance"
  | "business_identity"
  | "representative_authority"
  | "marketplace_eligibility"
  | "paid_marketplace"
  | "payout_readiness";

export type VerificationCheckType =
  | "person_identity"
  | "age_assurance"
  | "business_identity"
  | "representative_authority"
  | "verified_email"
  | "verified_phone"
  | "account_standing"
  | "payout_destination"
  | "sanctions_screening";

export type VerificationCheckStatus =
  | "verified"
  | "rejected"
  | "review_required"
  | "pending"
  | "provider_error"
  | "not_started";

export type VerificationRiskSignal =
  | "possible_duplicate"
  | "sanctions_alert"
  | "pep_alert"
  | "document_tamper_suspected"
  | "representative_mismatch"
  | "conflicting_provider_results";

export type VerificationPolicyInput = {
  capability: VerificationCapability;
  policyVersion: string;
  requiredChecks: Array<{
    type: VerificationCheckType;
    status: VerificationCheckStatus;
  }>;
  riskSignals: VerificationRiskSignal[];
};

export type VerificationPolicyDecision = {
  capability: VerificationCapability;
  decision: "approved" | "denied" | "review" | "pending";
  policyVersion: string;
  reasonCodes: string[];
};

/**
 * Capability-specific prerequisites are enforced here rather than trusting a
 * caller to submit a complete list. Keep these aligned with the Stage 3 policy
 * and update the tests whenever a capability's assurance requirements change.
 */
const REQUIRED_CHECKS_BY_CAPABILITY: Record<
  VerificationCapability,
  readonly VerificationCheckType[]
> = {
  person_identity: ["person_identity"],
  age_assurance: ["age_assurance"],
  business_identity: ["business_identity"],
  representative_authority: ["business_identity", "representative_authority"],
  marketplace_eligibility: [
    "person_identity",
    "age_assurance",
    "verified_email",
    "verified_phone",
    "account_standing",
  ],
  paid_marketplace: [
    "person_identity",
    "age_assurance",
    "verified_email",
    "verified_phone",
    "account_standing",
    "payout_destination",
  ],
  payout_readiness: [
    "person_identity",
    "age_assurance",
    "verified_email",
    "verified_phone",
    "account_standing",
    "payout_destination",
  ],
};

export function evaluateVerificationPolicy(
  input: VerificationPolicyInput,
): VerificationPolicyDecision {
  const reasonCodes = new Set<string>();
  const checks = input.requiredChecks;

  if (!input.policyVersion.trim()) {
    reasonCodes.add("policy_version_missing");
    return {
      capability: input.capability,
      decision: "pending",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  if (checks.length === 0) {
    reasonCodes.add("required_checks_missing");
    return {
      capability: input.capability,
      decision: "pending",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  const checkCounts = new Map<VerificationCheckType, number>();
  for (const check of checks) {
    checkCounts.set(check.type, (checkCounts.get(check.type) ?? 0) + 1);
  }

  if ([...checkCounts.values()].some((count) => count > 1)) {
    reasonCodes.add("duplicate_check_result");
    return {
      capability: input.capability,
      decision: "pending",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  const missingChecks = REQUIRED_CHECKS_BY_CAPABILITY[input.capability].filter(
    (type) => !checkCounts.has(type),
  );
  if (missingChecks.length > 0) {
    reasonCodes.add("required_checks_missing");
    return {
      capability: input.capability,
      decision: "pending",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  for (const signal of input.riskSignals) reasonCodes.add(signal);

  const hasReviewResult = checks.some((check) => check.status === "review_required");
  if (input.riskSignals.length > 0 || hasReviewResult) {
    if (hasReviewResult) reasonCodes.add("required_check_needs_review");
    return {
      capability: input.capability,
      decision: "review",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  const hasRejectedCheck = checks.some((check) => check.status === "rejected");
  if (hasRejectedCheck) {
    reasonCodes.add("required_check_rejected");
    return {
      capability: input.capability,
      decision: "denied",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  const hasProviderError = checks.some((check) => check.status === "provider_error");
  if (hasProviderError) reasonCodes.add("provider_unavailable");

  const hasPendingCheck = checks.some((check) =>
    check.status === "pending" || check.status === "not_started"
  );
  if (hasPendingCheck) reasonCodes.add("required_check_pending");

  if (hasProviderError || hasPendingCheck) {
    return {
      capability: input.capability,
      decision: "pending",
      policyVersion: input.policyVersion,
      reasonCodes: [...reasonCodes],
    };
  }

  return {
    capability: input.capability,
    decision: "approved",
    policyVersion: input.policyVersion,
    reasonCodes: [],
  };
}
