export interface SponsoredPinMetricInput {
  promoterId: string;
  verifiedResults: number;
  genuineViews: number;
  engagement: number;
  firstAchievedAt: string | null;
  joinedAt: string;
}

export interface SponsoredPinNormalizedScore extends SponsoredPinMetricInput {
  verifiedComponent: number;
  viewsComponent: number;
  engagementComponent: number;
  score: number;
  rank: number;
}

const SCORE_SCALE = 1_000_000;

function roundScore(value: number): number {
  return Math.round((value + Number.EPSILON) * SCORE_SCALE) / SCORE_SCALE;
}

function compareTimestamp(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return new Date(a).getTime() - new Date(b).getTime();
}

/**
 * Campaign-relative score normalization:
 * 40% verified results, 35% genuine views, 25% engagement.
 * A promoter needs at least one verified result to qualify.
 */
export function calculateSponsoredPinNormalizedScores(
  metrics: readonly SponsoredPinMetricInput[],
): SponsoredPinNormalizedScore[] {
  const seen = new Set<string>();
  for (const item of metrics) {
    if (!item.promoterId.trim() || seen.has(item.promoterId)) {
      throw new TypeError("Promoter IDs must be non-empty and unique");
    }
    seen.add(item.promoterId);
    for (const [label, value] of [
      ["verified results", item.verifiedResults],
      ["genuine views", item.genuineViews],
      ["engagement", item.engagement],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError(`${label} must be a non-negative safe integer`);
      }
    }
    if (!Number.isFinite(new Date(item.joinedAt).getTime())) {
      throw new TypeError("joinedAt must be a valid timestamp");
    }
    if (item.firstAchievedAt !== null && !Number.isFinite(new Date(item.firstAchievedAt).getTime())) {
      throw new TypeError("firstAchievedAt must be null or a valid timestamp");
    }
  }

  const eligible = metrics.filter((item) => item.verifiedResults > 0);
  if (eligible.length === 0) return [];

  const maxVerified = Math.max(...eligible.map((item) => item.verifiedResults));
  const maxViews = Math.max(...eligible.map((item) => item.genuineViews));
  const maxEngagement = Math.max(...eligible.map((item) => item.engagement));

  return eligible
    .map((item) => {
      const verifiedComponent = roundScore((item.verifiedResults / maxVerified) * 100);
      const viewsComponent = maxViews === 0 ? 0 : roundScore((item.genuineViews / maxViews) * 100);
      const engagementComponent = maxEngagement === 0 ? 0 : roundScore((item.engagement / maxEngagement) * 100);
      const score = roundScore(
        verifiedComponent * 0.4 + viewsComponent * 0.35 + engagementComponent * 0.25,
      );
      return { ...item, verifiedComponent, viewsComponent, engagementComponent, score, rank: 0 };
    })
    .sort((a, b) =>
      b.score - a.score
      || compareTimestamp(a.firstAchievedAt, b.firstAchievedAt)
      || new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime()
      || a.promoterId.localeCompare(b.promoterId),
    )
    .map((item, index) => ({ ...item, rank: index + 1 }));
}
