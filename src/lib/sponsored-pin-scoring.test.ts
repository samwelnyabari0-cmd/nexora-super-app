import { describe, expect, it } from "vitest";
import { calculateSponsoredPinNormalizedScores } from "./sponsored-pin-scoring";

const joinedAt = "2026-11-30T10:00:00.000Z";

describe("calculateSponsoredPinNormalizedScores", () => {
  it("applies the approved 40/35/25 campaign-relative formula", () => {
    const result = calculateSponsoredPinNormalizedScores([
      { promoterId: "a", verifiedResults: 4, genuineViews: 1, engagement: 3, firstAchievedAt: "2026-11-30T10:01:00Z", joinedAt },
      { promoterId: "b", verifiedResults: 2, genuineViews: 2, engagement: 1, firstAchievedAt: "2026-11-30T10:02:00Z", joinedAt },
    ]);
    expect(result.map((item) => item.score)).toEqual([82.5, 63.333333]);
    expect(result.map((item) => item.rank)).toEqual([1, 2]);
    expect(result[0]).toMatchObject({
      verifiedComponent: 100,
      viewsComponent: 50,
      engagementComponent: 100,
    });
  });

  it("requires a verified result even when views and engagement are high", () => {
    const result = calculateSponsoredPinNormalizedScores([
      { promoterId: "qualified", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: null, joinedAt },
      { promoterId: "unqualified", verifiedResults: 0, genuineViews: 100, engagement: 100, firstAchievedAt: null, joinedAt },
    ]);
    expect(result.map((item) => item.promoterId)).toEqual(["qualified"]);
    expect(result[0].score).toBe(100);
  });

  it("uses zero for a metric when every eligible promoter has zero of that metric", () => {
    const result = calculateSponsoredPinNormalizedScores([
      { promoterId: "a", verifiedResults: 2, genuineViews: 0, engagement: 0, firstAchievedAt: null, joinedAt },
      { promoterId: "b", verifiedResults: 1, genuineViews: 0, engagement: 0, firstAchievedAt: null, joinedAt },
    ]);
    expect(result.map((item) => item.score)).toEqual([100, 40]);
    expect(result[1].viewsComponent).toBe(0);
    expect(result[1].engagementComponent).toBe(0);
  });

  it("uses the earliest time the final tied score was first achieved", () => {
    const result = calculateSponsoredPinNormalizedScores([
      { promoterId: "later", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: "2026-11-30T10:05:00Z", joinedAt },
      { promoterId: "earlier", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: "2026-11-30T10:04:00Z", joinedAt },
    ]);
    expect(result.map((item) => item.promoterId)).toEqual(["earlier", "later"]);
  });

  it("uses joined time and promoter ID for deterministic exact timestamp ties", () => {
    const result = calculateSponsoredPinNormalizedScores([
      { promoterId: "z", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: null, joinedAt: "2026-11-30T10:02:00Z" },
      { promoterId: "b", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: null, joinedAt: "2026-11-30T10:01:00Z" },
      { promoterId: "a", verifiedResults: 1, genuineViews: 1, engagement: 1, firstAchievedAt: null, joinedAt: "2026-11-30T10:01:00Z" },
    ]);
    expect(result.map((item) => item.promoterId)).toEqual(["a", "b", "z"]);
  });

  it("returns no ranked promoters when nobody has a verified result", () => {
    expect(calculateSponsoredPinNormalizedScores([
      { promoterId: "a", verifiedResults: 0, genuineViews: 100, engagement: 100, firstAchievedAt: null, joinedAt },
    ])).toEqual([]);
  });

  it("rejects invalid metric counts and duplicate promoter identities", () => {
    expect(() => calculateSponsoredPinNormalizedScores([
      { promoterId: "a", verifiedResults: -1, genuineViews: 0, engagement: 0, firstAchievedAt: null, joinedAt },
    ])).toThrow();
    expect(() => calculateSponsoredPinNormalizedScores([
      { promoterId: "a", verifiedResults: 1, genuineViews: 0, engagement: 0, firstAchievedAt: null, joinedAt },
      { promoterId: "a", verifiedResults: 1, genuineViews: 0, engagement: 0, firstAchievedAt: null, joinedAt },
    ])).toThrow();
  });
});
