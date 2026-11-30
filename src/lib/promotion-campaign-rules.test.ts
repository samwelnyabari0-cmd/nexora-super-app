import { describe, expect, it } from "vitest";
import {
  validateRegularPromotion,
  validateSponsoredPin,
  type SponsoredPinTier,
} from "./promotion-campaign-rules";

describe("validateRegularPromotion", () => {
  it("accepts the KES 200 minimum and treats the full budget as Nexora revenue", () => {
    expect(validateRegularPromotion({ totalBudgetMinor: 20_000, durationMinutes: 1_440 })).toEqual({
      kind: "regular",
      totalBudgetMinor: 20_000,
      durationMinutes: 1_440,
      nexoraRevenueMinor: 20_000,
      additionalCommissionMinor: 0,
    });
  });

  it("rejects a budget below KES 200", () => {
    expect(() => validateRegularPromotion({ totalBudgetMinor: 19_999, durationMinutes: 1_440 })).toThrow(
      "Regular Promotion minimum budget is KES 200",
    );
  });

  it.each([1_439, 43_201, 0, -1, 1.5])("rejects invalid regular duration %s minutes", (durationMinutes) => {
    expect(() => validateRegularPromotion({ totalBudgetMinor: 20_000, durationMinutes })).toThrow();
  });

  it("allows the maximum 30-day duration", () => {
    expect(validateRegularPromotion({ totalBudgetMinor: 20_000, durationMinutes: 43_200 }).durationMinutes).toBe(43_200);
  });

  it("rejects unsafe or fractional minor-unit amounts", () => {
    expect(() => validateRegularPromotion({ totalBudgetMinor: 20_000.5, durationMinutes: 1_440 })).toThrow();
    expect(() => validateRegularPromotion({ totalBudgetMinor: Number.MAX_SAFE_INTEGER + 1, durationMinutes: 1_440 })).toThrow();
  });
});

describe("validateSponsoredPin", () => {
  it.each([
    ["top6", 100_000],
    ["top10", 500_000],
    ["top20", 1_000_000],
  ] as const)("enforces the approved %s minimum and 10/90 split", (tier, minimum) => {
    const result = validateSponsoredPin({ tier, totalBudgetMinor: minimum, durationMinutes: 10_080 });
    expect(result).toMatchObject({ kind: "sponsored_pin", tier, totalBudgetMinor: minimum, durationMinutes: 10_080 });
    expect(result.commissionMinor + result.rewardPoolMinor).toBe(minimum);
    expect(result.commissionMinor).toBe(Math.round(minimum * 0.1));
    expect(result.rewardPoolMinor).toBe(minimum - result.commissionMinor);
  });

  it("rejects a budget below the selected tier minimum", () => {
    expect(() => validateSponsoredPin({ tier: "top10", totalBudgetMinor: 499_999, durationMinutes: 1_440 })).toThrow(
      "Sponsored Pin Top 10 minimum budget is KES 5,000",
    );
  });

  it.each([1_439, 20_161, 0, -1, 1.5])("rejects invalid Sponsored Pin duration %s minutes", (durationMinutes) => {
    expect(() => validateSponsoredPin({ tier: "top6", totalBudgetMinor: 100_000, durationMinutes })).toThrow();
  });

  it("allows the maximum 14-day duration", () => {
    expect(validateSponsoredPin({ tier: "top20", totalBudgetMinor: 1_000_000, durationMinutes: 20_160 }).durationMinutes).toBe(20_160);
  });

  it("rejects unsupported tiers and unsafe money values", () => {
    expect(() => validateSponsoredPin({ tier: "top3" as SponsoredPinTier, totalBudgetMinor: 100_000, durationMinutes: 1_440 })).toThrow();
    expect(() => validateSponsoredPin({ tier: "top6", totalBudgetMinor: Number.MAX_SAFE_INTEGER + 1, durationMinutes: 1_440 })).toThrow();
  });
});
