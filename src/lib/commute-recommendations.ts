export type CommuteCandidate = {
  id: string;
  pillar?: string | null;
  feed_score?: number | null;
  created_at?: string | null;
  downloads_disabled?: boolean | null;
};

export function rankCommuteCandidates<T extends CommuteCandidate>(
  candidates: readonly T[],
  likedPillars: readonly string[],
  watchedIds: readonly string[],
  savedIds: readonly string[],
): T[] {
  const liked = new Set(likedPillars.filter(Boolean));
  const watched = new Set(watchedIds);
  const saved = new Set(savedIds);

  return candidates
    .filter((item) => !watched.has(item.id) && !saved.has(item.id) && !item.downloads_disabled)
    .sort((a, b) => {
      const interestDifference = Number(liked.has(b.pillar ?? "")) - Number(liked.has(a.pillar ?? ""));
      if (interestDifference !== 0) return interestDifference;
      const scoreDifference = Number(b.feed_score ?? 0) - Number(a.feed_score ?? 0);
      if (scoreDifference !== 0) return scoreDifference;
      return Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "");
    });
}
