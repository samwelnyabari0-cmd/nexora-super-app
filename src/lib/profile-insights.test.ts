import { describe, expect, it } from "vitest";
import { summarizeProfileInsights } from "./profile-insights";

describe("summarizeProfileInsights", () => {
  it("totals views and visible interactions across published posts", () => {
    expect(summarizeProfileInsights([
      { view_count: 120, like_count: 10, comment_count: 3, share_count: 2 },
      { view_count: 80, like_count: 5, comment_count: 1, share_count: 4 },
    ])).toEqual({ views: 200, engagements: 25 });
  });
  it("treats missing, invalid and negative counters as zero", () => {
    expect(summarizeProfileInsights([
      { view_count: null, like_count: -1, comment_count: Number.NaN, share_count: 2 },
    ])).toEqual({ views: 0, engagements: 2 });
  });
});
