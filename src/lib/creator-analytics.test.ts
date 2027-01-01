import { describe, expect, it } from "vitest";
import { buildCreatorAudienceReportCsv, formatCreatorTrafficSource, getCreatorRetentionMetrics, normalizeCreatorAttribution } from "./creator-analytics";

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

describe("creator audience report export", () => {
  it("exports aggregate metrics, traffic sources and daily follower trends", () => {
    const attribution = normalizeCreatorAttribution({
      new_follows: 4, unfollows: 1, net_followers: 3, unique_reach: 80, impressions: 120,
      watch_seconds: 240, watch_viewer_days: 4, completed_viewer_days: 3, replay_viewer_days: 1,
      traffic_sources: [{ source: "reels", views: 42 }],
      content: [{ post_id: "post-7", impressions: 90, unique_reach: 60, attributed_views: 40, average_watch_seconds: 12.5, completion_rate: 75, replay_rate: 20, traffic_sources: [{ source: "reels", views: 18 }] }],
      daily_followers: [{ date: "2027-01-01", follows: 4, unfollows: 1, net: 3 }],
    });
    const csv = buildCreatorAudienceReportCsv(attribution, "Last 30 days");
    expect(csv).toContain('"Summary","New follows","",4,"Last 30 days"');
    expect(csv).toContain('"Traffic source","Reels","reels",42,"Last 30 days"');
    expect(csv).toContain('"Daily growth","Net followers","2027-01-01",3,"Last 30 days"');
    expect(csv).toContain('"Content","Unique reach","post-7",60,"Last 30 days"');
    expect(csv).toContain('"Content","Completion rate percent","post-7",75,"Last 30 days"');
    expect(csv).toContain('"Content traffic source","Reels","post-7:reels",18,"Last 30 days"');
  });

  it("neutralizes spreadsheet formulas in text cells and quotes delimiters", () => {
    const attribution = normalizeCreatorAttribution({
      traffic_sources: [{ source: "=1+1", views: 1 }],
    });
    const csv = buildCreatorAudienceReportCsv(attribution, "Range, with comma");
    expect(csv).toContain("\"'=1+1\"");
    expect(csv).toContain('"Range, with comma"');
  });

  it("neutralizes formulas preceded by whitespace and control characters", () => {
    const attribution = normalizeCreatorAttribution({
      traffic_sources: [
        { source: " =1+1", views: 1 },
        { source: "\t+2+2", views: 1 },
        { source: "\r\n@SUM(1,2)", views: 1 },
      ],
    });
    const csv = buildCreatorAudienceReportCsv(attribution, "Last 30 days");
    expect(csv).toContain("\"' =1+1\"");
    expect(csv).toContain("\"'\t+2+2\"");
    expect(csv).toContain("\"'\r\n@SUM(1,2)\"");
  });
});
