import { describe, expect, it } from "vitest";
import {
  calculateSponsoredPinScore,
  rankSponsoredPinCandidates,
} from "./sponsored-pin-scoring";

describe("Sponsored Pin scoring", () => {
  it("normalizes verified results, genuine views and engagement against campaign maxima", () => {
    const result = calculateSponsoredPinScore(
      { verifiedResults: 10, genuineViews: 100, engagements: 20 },
      { verifiedResults: 10, genuineViews: 100, engagements: 20 },
    );
    expect(result.verifiedResultScore).toBe(40);
    expect(result.genuineViewScore).toBe(35);
    expect(result.engagementScore).toBe(25);
    expect(result.totalScore).toBe(100);
  });

  it("returns a campaign-relative score when a promoter has half of every maximum", () => {
    const result = calculateSponsoredPinScore(
      { verifiedResults: 5, genuineViews: 50, engagements: 10 },
      { verifiedResults: 10, genuineViews: 100, engagements: 20 },
    );
    expect(result.totalScore).toBe(50);
  });

  it("gives zero to a metric when the campaign maximum for that metric is zero", () => {
    const result = calculateSponsoredPinScore(
      { verifiedResults: 2, genuineViews: 0, engagements: 4 },
      { verifiedResults: 2, genuineViews: 0, engagements: 4 },
    );
    expect(result.verifiedResultScore).toBe(40);
    expect(result.genuineViewScore).toBe(0);
    expect(result.engagementScore).toBe(25);
    expect(result.totalScore).toBe(65);
  });

  it("ranks equal scores by the first time that exact score was achieved, then stable participant id", () => {
    const ranked = rankSponsoredPinCandidates([
      { participantId: "b", score: 80, firstAchievedAt: "2026-11-30T12:00:00.000Z" },
      { participantId: "c", score: 80, firstAchievedAt: "2026-11-30T12:00:00.000Z" },
      { participantId: "a", score: 80, firstAchievedAt: "2026-11-30T11:00:00.000Z" },
    ]);
    expect(ranked.map((row) => row.participantId)).toEqual(["a", "b", "c"]);
  });

  it("rejects negative, non-integer or unsafe metric values", () => {
    expect(() => calculateSponsoredPinScore(
      { verifiedResults: -1, genuineViews: 0, engagements: 0 },
      { verifiedResults: 1, genuineViews: 0, engagements: 0 },
    )).toThrow();
    expect(() => calculateSponsoredPinScore(
      { verifiedResults: 1.5, genuineViews: 0, engagements: 0 },
      { verifiedResults: 2, genuineViews: 0, engagements: 0 },
    )).toThrow();
  });
});
