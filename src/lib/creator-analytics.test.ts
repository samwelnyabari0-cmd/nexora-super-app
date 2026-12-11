import { describe, expect, it } from "vitest";
import { formatCreatorTrafficSource, getCreatorRetentionMetrics, normalizeCreatorAttribution } from "./creator-analytics";

describe("creator analytics metrics", () => {
  it("calculates average watch duration and viewer-day completion and replay rates", () => {
    expect(getCreatorRetentionMetrics({
      watchSeconds: 240,
      viewerDays: 4,
      completedViewerDays: 3,
      replayViewerDays: 1,
    })).toEqual({ averageWatchSeconds: 60, completionRate: 75, replayRate: 25 });
  });

  it("returns zero rates when no watch signals exist", () => {
    expect(getCreatorRetentionMetrics({ watchSeconds: 0, viewerDays: 0 }))
      .toEqual({ averageWatchSeconds: 0, completionRate: 0, replayRate: 0 });
  });

  it("normalizes source labels and protects empty analytics payloads", () => {
    expect(formatCreatorTrafficSource("home_feed")).toBe("Home Feed");
    expect(formatCreatorTrafficSource("unexpected")).toBe("Unattributed");
    expect(normalizeCreatorAttribution(null)).toMatchObject({
      newFollows: 0,
      unfollows: 0,
      netFollowers: 0,
      impressions: 0,
      uniqueReach: 0,
      trafficSources: [],
      content: [],
    });
  });

  it("preserves negative net follower movement and content attribution", () => {
    const result = normalizeCreatorAttribution({
      new_follows: 2,
      unfollows: 5,
      net_followers: -3,
      content: [{ post_id: "post-1", impressions: 8, unique_reach: 4, attributed_views: 6, traffic_sources: [{ source: "reels", views: 4 }] }],
    });
    expect(result.netFollowers).toBe(-3);
    expect(result.content[0]).toMatchObject({ post_id: "post-1", impressions: 8, unique_reach: 4, traffic_sources: [{ source: "reels", views: 4 }] });
  });
});
