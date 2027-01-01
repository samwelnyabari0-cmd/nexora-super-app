export type CreatorAnalyticsSource = "home_feed" | "reels" | "explore" | "search" | "profile" | "external" | "videos" | "unknown";

export type CreatorTrafficSource = {
  source: string;
  views: number;
};

export type CreatorContentMetric = {
  post_id: string;
  impressions: number;
  unique_reach: number;
  attributed_views: number;
  average_watch_seconds: number;
  completion_rate: number;
  replay_rate: number;
  traffic_sources: CreatorTrafficSource[];
};

export type CreatorAttribution = {
  newFollows: number;
  unfollows: number;
  netFollowers: number;
  impressions: number;
  uniqueReach: number;
  watchSeconds: number;
  viewerDays: number;
  completedViewerDays: number;
  replayViewerDays: number;
  averageWatchSeconds: number;
  completionRate: number;
  replayRate: number;
  dailyFollowers: Array<{ date: string; follows: number; unfollows: number; net: number }>;
  trafficSources: CreatorTrafficSource[];
  content: CreatorContentMetric[];
};

type RetentionInput = {
  watchSeconds?: number | null;
  viewerDays?: number | null;
  completedViewerDays?: number | null;
  replayViewerDays?: number | null;
};

const numeric = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

export function getCreatorRetentionMetrics(input: RetentionInput) {
  const watchSeconds = numeric(input.watchSeconds);
  const viewerDays = numeric(input.viewerDays);
  const completedViewerDays = numeric(input.completedViewerDays);
  const replayViewerDays = numeric(input.replayViewerDays);
  return {
    averageWatchSeconds: viewerDays ? Math.round((watchSeconds / viewerDays) * 10) / 10 : 0,
    completionRate: viewerDays ? Math.round((completedViewerDays / viewerDays) * 1000) / 10 : 0,
    replayRate: viewerDays ? Math.round((replayViewerDays / viewerDays) * 1000) / 10 : 0,
  };
}

export function formatCreatorTrafficSource(source: string) {
  const labels: Record<string, string> = {
    home_feed: "Home Feed",
    reels: "Reels",
    explore: "Explore",
    search: "Search",
    profile: "Profile",
    external: "External",
    videos: "Videos",
    unknown: "Unattributed",
  };
  return labels[source] ?? "Unattributed";
}

export function normalizeCreatorAttribution(value: unknown): CreatorAttribution {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const retention = getCreatorRetentionMetrics({
    watchSeconds: numeric(data.watch_seconds),
    viewerDays: numeric(data.watch_viewer_days),
    completedViewerDays: numeric(data.completed_viewer_days),
    replayViewerDays: numeric(data.replay_viewer_days),
  });
  const dailyFollowers = Array.isArray(data.daily_followers) ? data.daily_followers.map((entry) => {
    const row = entry as Record<string, unknown>;
    return {
      date: String(row.date ?? ""),
      follows: numeric(row.follows),
      unfollows: numeric(row.unfollows),
      net: Number(row.net) || 0,
    };
  }) : [];
  const trafficSources = Array.isArray(data.traffic_sources) ? data.traffic_sources.map((entry) => {
    const row = entry as Record<string, unknown>;
    return { source: String(row.source ?? "unknown"), views: numeric(row.views) };
  }) : [];
  const content = Array.isArray(data.content) ? data.content.map((entry) => {
    const row = entry as Record<string, unknown>;
    return {
      post_id: String(row.post_id ?? ""),
      impressions: numeric(row.impressions),
      unique_reach: numeric(row.unique_reach),
      attributed_views: numeric(row.attributed_views),
      average_watch_seconds: numeric(row.average_watch_seconds),
      completion_rate: numeric(row.completion_rate),
      replay_rate: numeric(row.replay_rate),
      traffic_sources: Array.isArray(row.traffic_sources) ? row.traffic_sources.map((source) => {
        const sourceRow = source as Record<string, unknown>;
        return { source: String(sourceRow.source ?? "unknown"), views: numeric(sourceRow.views) };
      }) : [],
    };
  }) : [];
  return {
    newFollows: numeric(data.new_follows),
    unfollows: numeric(data.unfollows),
    netFollowers: Number(data.net_followers) || 0,
    impressions: numeric(data.impressions),
    uniqueReach: numeric(data.unique_reach),
    watchSeconds: numeric(data.watch_seconds),
    viewerDays: numeric(data.watch_viewer_days),
    completedViewerDays: numeric(data.completed_viewer_days),
    replayViewerDays: numeric(data.replay_viewer_days),
    ...retention,
    dailyFollowers,
    trafficSources,
    content,
  };
}

/** Portable aggregate-only report; viewer identities and contact details are never exported. */
export function buildCreatorAudienceReportCsv(attribution: CreatorAttribution, periodLabel: string) {
  const rows: Array<Array<string | number>> = [
    ["Section", "Metric", "Date or source", "Value", "Period"],
    ["Summary", "New follows", "", attribution.newFollows, periodLabel],
    ["Summary", "Unfollows", "", attribution.unfollows, periodLabel],
    ["Summary", "Net followers", "", attribution.netFollowers, periodLabel],
    ["Summary", "Unique reach", "", attribution.uniqueReach, periodLabel],
    ["Summary", "Impressions", "", attribution.impressions, periodLabel],
    ["Summary", "Watch seconds", "", attribution.watchSeconds, periodLabel],
    ["Summary", "Average watch seconds per viewer-day", "", attribution.averageWatchSeconds, periodLabel],
    ["Summary", "Completion rate percent", "", attribution.completionRate, periodLabel],
    ["Summary", "Replay rate percent", "", attribution.replayRate, periodLabel],
  ];
  for (const source of attribution.trafficSources) rows.push(["Traffic source", formatCreatorTrafficSource(source.source), source.source, source.views, periodLabel]);
  for (const item of attribution.content) {
    rows.push(["Content", "Impressions", item.post_id, item.impressions, periodLabel]);
    rows.push(["Content", "Unique reach", item.post_id, item.unique_reach, periodLabel]);
    rows.push(["Content", "Attributed views", item.post_id, item.attributed_views, periodLabel]);
    rows.push(["Content", "Average watch seconds", item.post_id, item.average_watch_seconds, periodLabel]);
    rows.push(["Content", "Completion rate percent", item.post_id, item.completion_rate, periodLabel]);
    rows.push(["Content", "Replay rate percent", item.post_id, item.replay_rate, periodLabel]);
    for (const source of item.traffic_sources) {
      rows.push(["Content traffic source", formatCreatorTrafficSource(source.source), item.post_id + ":" + source.source, source.views, periodLabel]);
    }
  }
  for (const day of attribution.dailyFollowers) {
    rows.push(["Daily growth", "Follows", day.date, day.follows, periodLabel]);
    rows.push(["Daily growth", "Unfollows", day.date, day.unfollows, periodLabel]);
    rows.push(["Daily growth", "Net followers", day.date, day.net, periodLabel]);
  }
  const safeCell = (value: string | number) => {
    if (typeof value === "number") return String(value);
    // Excel and other spreadsheet tools may evaluate formulas after leading
    // whitespace/control characters, not only when the first character is
    // the formula marker. Neutralize those cells before CSV quoting.
    const formulaLike = /^[\u0000-\u0020\uFEFF]*[=+\-@]/.test(value);
    const safe = formulaLike ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return rows.map((row) => row.map(safeCell).join(",")).join(String.fromCharCode(13, 10));
}
