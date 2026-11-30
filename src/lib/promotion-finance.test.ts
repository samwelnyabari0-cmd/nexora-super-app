import { describe, expect, it } from "vitest";
import {
  allocateRankRewards,
  calculateSponsoredPinSplit,
  getSponsoredPinRankWeights,
  type SponsoredPinTier,
} from "./promotion-finance";

describe("calculateSponsoredPinSplit", () => {
  it("allocates 10% to Nexora and 90% to the promoter pool", () => {
    expect(calculateSponsoredPinSplit(100_000)).toEqual({
      commissionMinor: 10_000,
      rewardPoolMinor: 90_000,
    });
  });

  it("keeps every minor unit accounted for when the 10% split needs rounding", () => {
    expect(calculateSponsoredPinSplit(10_005)).toEqual({
      commissionMinor: 1_001,
      rewardPoolMinor: 9_004,
    });
  });

  it("supports a one-minor-unit budget without losing money", () => {
    expect(calculateSponsoredPinSplit(1)).toEqual({
      commissionMinor: 0,
      rewardPoolMinor: 1,
    });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid or unsafe budget %s",
    (amount) => {
      expect(() => calculateSponsoredPinSplit(amount)).toThrow();
    },
  );
});

describe("Sponsored Pin rank weights", () => {
  it.each([
    ["top6", [30, 22, 16, 12, 11, 9]],
    ["top10", [20, 15, 12, 10, 9, 8, 7, 7, 6, 6]],
    ["top20", [18, 12, 8, 7, 6, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2]],
  ] as const)("%s uses the approved whole-percentage curve", (tier, expected) => {
    const weights = getSponsoredPinRankWeights(tier);
    expect(weights).toEqual(expected);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });
});

describe("allocateRankRewards", () => {
  it("allocates the full pool according to the selected tier weights", () => {
    const result = allocateRankRewards(10_000, "top6", [
      { promoterId: "a" },
      { promoterId: "b" },
      { promoterId: "c" },
      { promoterId: "d" },
      { promoterId: "e" },
      { promoterId: "f" },
    ]);
    expect(result.map((item) => item.amountMinor)).toEqual([3_000, 2_200, 1_600, 1_200, 1_100, 900]);
    expect(result.reduce((sum, item) => sum + item.amountMinor, 0)).toBe(10_000);
  });

  it("redistributes an undersubscribed pool proportionally over qualifying ranks", () => {
    const result = allocateRankRewards(10_000, "top6", [
      { promoterId: "a" },
      { promoterId: "b" },
      { promoterId: "c" },
    ]);
    expect(result.map((item) => item.amountMinor)).toEqual([4_412, 3_235, 2_353]);
    expect(result.reduce((sum, item) => sum + item.amountMinor, 0)).toBe(10_000);
  });

  it("returns no allocations when nobody qualifies", () => {
    expect(allocateRankRewards(9_000, "top10", [])).toEqual([]);
  });

  it("distributes fractional minor-unit remainders deterministically by rank", () => {
    const result = allocateRankRewards(1, "top6", [
      { promoterId: "first" },
      { promoterId: "second" },
    ]);
    expect(result.map((item) => item.amountMinor)).toEqual([1, 0]);
  });

  it("rejects more qualifying promoters than the selected tier", () => {
    const promoters = Array.from({ length: 7 }, (_, index) => ({ promoterId: String(index) }));
    expect(() => allocateRankRewards(100, "top6", promoters)).toThrow();
  });

  it("rejects duplicate promoter identities and invalid pool amounts", () => {
    expect(() => allocateRankRewards(100, "top6", [{ promoterId: "same" }, { promoterId: "same" }])).toThrow();
    expect(() => allocateRankRewards(1.1, "top6", [{ promoterId: "a" }])).toThrow();
  });

  it("accepts only the three supported tiers", () => {
    expect(() => getSponsoredPinRankWeights("top3" as SponsoredPinTier)).toThrow();
  });
});
