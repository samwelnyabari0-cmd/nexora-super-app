import { describe, expect, it } from "vitest";
import { allocateSponsoredPinRewards } from "./sponsored-pin-rewards";

const candidates = (count: number) => Array.from({ length: count }, (_, index) => ({
  participantId: `participant-${index + 1}`,
  promoterId: `promoter-${index + 1}`,
  rank: index + 1,
  score: 100 - index,
}));

describe("allocateSponsoredPinRewards", () => {
  it("allocates the complete Top 6 pool by the approved rank weights", () => {
    const result = allocateSponsoredPinRewards("top6", 100_000, candidates(6));
    expect(result.map((row) => row.rewardMinor)).toEqual([30_000, 22_000, 16_000, 12_000, 11_000, 9_000]);
    expect(result.reduce((sum, row) => sum + row.rewardMinor, 0)).toBe(100_000);
  });

  it("redistributes an under-subscribed pool proportionally among qualifying ranks", () => {
    const result = allocateSponsoredPinRewards("top6", 90_000, candidates(2));
    expect(result.map((row) => row.rewardMinor)).toEqual([51_923, 38_077]);
    expect(result.reduce((sum, row) => sum + row.rewardMinor, 0)).toBe(90_000);
  });

  it("assigns largest-remainder ties by rank order", () => {
    const result = allocateSponsoredPinRewards("top6", 5, candidates(2));
    expect(result.map((row) => row.rewardMinor)).toEqual([3, 2]);
  });

  it("uses the exact approved Top 10 and Top 20 weight arrays", () => {
    expect(allocateSponsoredPinRewards("top10", 100_000, candidates(10)).map((row) => row.rewardMinor))
      .toEqual([20_000, 15_000, 12_000, 10_000, 9_000, 8_000, 7_000, 7_000, 6_000, 6_000]);
    expect(allocateSponsoredPinRewards("top20", 100_000, candidates(20)).map((row) => row.weight))
      .toEqual([18, 12, 8, 7, 6, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2]);
  });

  it("returns no allocations when no promoter qualifies", () => {
    expect(allocateSponsoredPinRewards("top6", 100_000, [])).toEqual([]);
  });

  it("rejects invalid pool sizes, non-contiguous ranks and duplicate identities", () => {
    expect(() => allocateSponsoredPinRewards("top6", 0, candidates(1))).toThrow();
    expect(() => allocateSponsoredPinRewards("top6", 100, [{ ...candidates(1)[0], rank: 2 }])).toThrow();
    expect(() => allocateSponsoredPinRewards("top6", 100, [
      candidates(1)[0], { ...candidates(1)[0], rank: 2, participantId: "participant-2" },
    ])).toThrow();
  });

  it("enforces tier capacity", () => {
    expect(() => allocateSponsoredPinRewards("top6", 1_000, candidates(7))).toThrow();
  });
});
