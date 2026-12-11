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
