import { describe, expect, it } from "vitest";
import { buildWeeklyProfileTrends } from "./profile-insights";

describe("buildWeeklyProfileTrends", () => {
  it("groups follower changes and interactions into four Monday-based weeks", () => {
    expect(buildWeeklyProfileTrends(
      [
        { date: "2026-12-01", follows: 4, unfollows: 1 },
        { date: "2026-12-08", follows: 2, unfollows: 3 },
      ],
      ["2026-12-01T08:00:00Z", "2026-12-02T08:00:00Z", "2026-12-08T08:00:00Z"],
      "2026-12-01",
      "2026-12-20",
    )).toEqual([
      { weekStart: "2026-11-30", follows: 4, unfollows: 1, netFollowers: 3, interactions: 2 },
      { weekStart: "2026-12-07", follows: 2, unfollows: 3, netFollowers: -1, interactions: 1 },
      { weekStart: "2026-12-14", follows: 0, unfollows: 0, netFollowers: 0, interactions: 0 },
      { weekStart: "2026-12-21", follows: 0, unfollows: 0, netFollowers: 0, interactions: 0 },
    ]);
  });

  it("ignores invalid dates and clamps invalid event counters to zero", () => {
    expect(buildWeeklyProfileTrends(
      [{ date: "not-a-date", follows: 8, unfollows: 2 }, { date: "2026-12-02", follows: -2, unfollows: 1 }],
      ["bad-date", "2026-12-02T10:00:00Z"],
      "2026-12-01",
      "2026-12-07",
    )).toEqual([
      { weekStart: "2026-11-30", follows: 0, unfollows: 1, netFollowers: -1, interactions: 1 },
    ]);
  });
});
