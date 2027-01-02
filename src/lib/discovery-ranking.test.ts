import { describe, expect, it } from "vitest";
import { rankWithCreatorDiversity, scoreMeaningfulEngagement } from "./discovery-ranking";

describe("rankWithCreatorDiversity", () => {
  it("keeps recommendations relevant while limiting creator concentration", () => {
    const items = [
      { id: "a1", creatorId: "a", score: 100 },
      { id: "a2", creatorId: "a", score: 95 },
      { id: "a3", creatorId: "a", score: 90 },
      { id: "b1", creatorId: "b", score: 80 },
      { id: "c1", creatorId: "c", score: 70 },
    ];
    expect(rankWithCreatorDiversity(items, (item) => item.score).map((item) => item.id))
      .toEqual(["a1", "a2", "b1", "c1"]);
  });

  it("treats items without creator IDs independently and removes duplicate IDs", () => {
    const items = [
      { id: "one", score: 4 },
      { id: "one", score: 3 },
      { id: "two", score: 2 },
    ];
    expect(rankWithCreatorDiversity(items, (item) => item.score).map((item) => item.id))
      .toEqual(["one", "two"]);
  });

  it("rejects invalid creator caps", () => {
    expect(() => rankWithCreatorDiversity([], () => 0, 0)).toThrow(RangeError);
  });

  it("surfaces more distinct creators when the discovery surface uses a one-per-creator pass", () => {
    const items = [
      { id: "a1", creatorId: "a", score: 100 },
      { id: "a2", creatorId: "a", score: 99 },
      { id: "b1", creatorId: "b", score: 90 },
      { id: "c1", creatorId: "c", score: 80 },
      { id: "d1", creatorId: "d", score: 70 },
    ];
    expect(rankWithCreatorDiversity(items, (item) => item.score, 1).map((item) => item.id))
      .toEqual(["a1", "b1", "c1", "d1"]);
  });
});


describe("scoreMeaningfulEngagement", () => {
  it("uses meaningful actions and never raw view totals as a ranking signal", () => {
    const baseline = scoreMeaningfulEngagement({ likes: 2, comments: 1, shares: 1, reposts: 0, saves: 1 });
    expect(scoreMeaningfulEngagement({ likes: 2, comments: 1, shares: 1, reposts: 0, saves: 1, views: 1 })).toBe(baseline);
    expect(scoreMeaningfulEngagement({ likes: 2, comments: 1, shares: 1, reposts: 0, saves: 1, views: 1_000_000 })).toBe(baseline);
    expect(scoreMeaningfulEngagement({ likes: 3, comments: 1, shares: 1, reposts: 0, saves: 1 })).toBeGreaterThan(baseline);
  });
});
