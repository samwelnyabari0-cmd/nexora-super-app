import { describe, expect, it } from "vitest";
import { evaluateVerificationPolicy, type VerificationPolicyInput } from "./policy";

const baseInput: VerificationPolicyInput = {
  capability: "paid_marketplace",
  policyVersion: "2026-12-08.1",
  requiredChecks: [
    { type: "person_identity", status: "verified" },
    { type: "age_assurance", status: "verified" },
    { type: "verified_email", status: "verified" },
    { type: "verified_phone", status: "verified" },
    { type: "account_standing", status: "verified" },
    { type: "payout_destination", status: "verified" },
  ],
  riskSignals: [],
};

describe("evaluateVerificationPolicy", () => {
  it("approves only when every capability prerequisite is verified and there are no risk signals", () => {
    expect(evaluateVerificationPolicy(baseInput)).toEqual({
      capability: "paid_marketplace",
      decision: "approved",
      policyVersion: "2026-12-08.1",
      reasonCodes: [],
    });
  });

  it("does not approve paid participation when age assurance is omitted", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      requiredChecks: baseInput.requiredChecks.filter((check) => check.type !== "age_assurance"),
    });
    expect(result.decision).toBe("pending");
    expect(result.reasonCodes).toContain("required_checks_missing");
  });

  it("does not approve paid participation when payout destination verification is omitted", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      requiredChecks: baseInput.requiredChecks.filter((check) => check.type !== "payout_destination"),
    });
    expect(result.decision).toBe("pending");
    expect(result.reasonCodes).toContain("required_checks_missing");
  });

  it("fails closed when a check result is duplicated", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      requiredChecks: [
        ...baseInput.requiredChecks,
        { type: "person_identity", status: "verified" },
      ],
    });
    expect(result.decision).toBe("pending");
    expect(result.reasonCodes).toContain("duplicate_check_result");
  });

  it("requires both business identity and representative authority for that capability", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      capability: "representative_authority",
      requiredChecks: [{ type: "representative_authority", status: "verified" }],
    });
    expect(result.decision).toBe("pending");
    expect(result.reasonCodes).toContain("required_checks_missing");
  });

  it("denies a capability when a required check has a conclusive negative result", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      requiredChecks: baseInput.requiredChecks.map((check) =>
        check.type === "person_identity" ? { ...check, status: "rejected" } : check
      ),
    });
    expect(result.decision).toBe("denied");
    expect(result.reasonCodes).toContain("required_check_rejected");
  });

  it("routes ambiguous results to manual review instead of approving", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      requiredChecks: baseInput.requiredChecks.map((check) =>
        check.type === "person_identity" ? { ...check, status: "review_required" } : check
      ),
    });
    expect(result.decision).toBe("review");
    expect(result.reasonCodes).toContain("required_check_needs_review");
  });

  it("routes possible duplicate and elevated-risk signals to review even when checks pass", () => {
    const result = evaluateVerificationPolicy({
      ...baseInput,
      riskSignals: ["possible_duplicate", "sanctions_alert"],
    });
    expect(result.decision).toBe("review");
    expect(result.reasonCodes).toEqual(["possible_duplicate", "sanctions_alert"]);
  });

  it.each(["pending", "provider_error"] as const)(
    "never approves while a required check is %s",
    (status) => {
      const result = evaluateVerificationPolicy({
        ...baseInput,
        requiredChecks: baseInput.requiredChecks.map((check) =>
          check.type === "person_identity" ? { ...check, status } : check
        ),
      });
      expect(result.decision).toBe("pending");
      expect(result.reasonCodes).toContain(status === "pending" ? "required_check_pending" : "provider_unavailable");
    },
  );

  it("fails closed when no required checks are supplied", () => {
    const result = evaluateVerificationPolicy({ ...baseInput, requiredChecks: [] });
    expect(result.decision).toBe("pending");
    expect(result.reasonCodes).toContain("required_checks_missing");
  });
});
