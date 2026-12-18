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
  return [];
}
