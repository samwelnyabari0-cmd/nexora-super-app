import { describe, expect, it } from "vitest";
import { getVerifiedPromotionalTopUpAmount } from "./promotion-topup";

const valid = {
  status: "success",
  reference: "nx-promo-wallet-test-123",
  amount: 12500,
  currency: "KES",
  metadata: {
    app: "nexora",
    kind: "nexora_promotional_balance_top_up",
    user_id: "user-1",
    expected_amount_minor: 12500,
  },
};

describe("getVerifiedPromotionalTopUpAmount", () => {
  it("accepts a successful exact KES payment for the signed-in owner", () => {
    expect(getVerifiedPromotionalTopUpAmount(valid, valid.reference, "user-1")).toBe(12500);
  });

  it.each([
    [{ ...valid, status: "pending" }],
    [{ ...valid, reference: "another-reference" }],
    [{ ...valid, currency: "USD" }],
    [{ ...valid, amount: 12501 }],
    [{ ...valid, metadata: { ...valid.metadata, user_id: "other-user" } }],
    [{ ...valid, metadata: { ...valid.metadata, kind: "subscription" } }],
    [{ ...valid, metadata: { ...valid.metadata, expected_amount_minor: 12501 } }],
    [{ ...valid, amount: 12.5 }],
    [{ ...valid, amount: Number.MAX_SAFE_INTEGER + 1 }],
  ])("rejects mismatched or unsafe transaction details", (transaction) => {
    expect(getVerifiedPromotionalTopUpAmount(transaction, valid.reference, "user-1")).toBeNull();
  });
});
