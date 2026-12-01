export interface SponsoredPinMetrics {
  verifiedResults: number;
  genuineViews: number;
  engagements: number;
}

export interface SponsoredPinScoreComponents {
  verifiedResultScore: number;
  genuineViewScore: number;
  engagementScore: number;
  totalScore: number;
}

export interface SponsoredPinRankCandidate {
  participantId: string;
  score: number;
  firstAchievedAt: string;
}

const validateMetric = (value: number, label: string): void => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
};

/**
 * Campaign-relative normalization approved on 2026-12-01:
 * verified results 40%, genuine views 35%, engagement 25%.
 */
export function calculateSponsoredPinScore(
  metrics: SponsoredPinMetrics,
  campaignMaxima: SponsoredPinMetrics,
): SponsoredPinScoreComponents {
  const keys: (keyof SponsoredPinMetrics)[] = [
    "verifiedResults", "genuineViews", "engagements",
  ];
  for (const key of keys) {
    validateMetric(metrics[key], key);
    validateMetric(campaignMaxima[key], `maximum ${key}`);
    if (metrics[key] > campaignMaxima[key]) {
      throw new RangeError(`${key} cannot exceed its campaign maximum`);
    }
  }

  const component = (value: number, maximum: number, weight: number) =>
    maximum === 0 ? 0 : (value / maximum) * weight;

  const verifiedResultScore = component(
    metrics.verifiedResults, campaignMaxima.verifiedResults, 40,
  );
  const genuineViewScore = component(
    metrics.genuineViews, campaignMaxima.genuineViews, 35,
  );
  const engagementScore = component(
    metrics.engagements, campaignMaxima.engagements, 25,
  );
  const totalScore = verifiedResultScore + genuineViewScore + engagementScore;

  return {
    verifiedResultScore: Number(verifiedResultScore.toFixed(6)),
    genuineViewScore: Number(genuineViewScore.toFixed(6)),
    engagementScore: Number(engagementScore.toFixed(6)),
    totalScore: Number(totalScore.toFixed(6)),
  };
}

/**
 * Stable campaign ranking: score descending, then the first timestamp at which
 * the current exact score was achieved, then participant UUID ascending.
 */
export function rankSponsoredPinCandidates<T extends SponsoredPinRankCandidate>(
  candidates: readonly T[],
): (T & { rank: number })[] {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate.participantId.trim() || seen.has(candidate.participantId)) {
      throw new TypeError("Participant IDs must be non-empty and unique");
    }
    if (!Number.isFinite(candidate.score) || candidate.score < 0 || candidate.score > 100) {
      throw new RangeError("Scores must be between 0 and 100");
    }
    if (!Number.isFinite(Date.parse(candidate.firstAchievedAt))) {
      throw new TypeError("firstAchievedAt must be a valid timestamp");
    }
    seen.add(candidate.participantId);
  }
  return [...candidates]
    .sort((a, b) =>
      b.score - a.score
      || Date.parse(a.firstAchievedAt) - Date.parse(b.firstAchievedAt)
      || a.participantId.localeCompare(b.participantId),
    )
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}
