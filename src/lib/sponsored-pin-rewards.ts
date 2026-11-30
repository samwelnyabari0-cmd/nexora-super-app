export type SponsoredPinTier = "top6" | "top10" | "top20";

export interface SponsoredPinRewardCandidate {
  participantId: string;
  promoterId: string;
  rank: number;
  score: number;
}

export interface SponsoredPinRewardAllocation extends SponsoredPinRewardCandidate {
  weight: number;
  rewardMinor: number;
}

export const SPONSORED_PIN_RANK_WEIGHTS: Record<SponsoredPinTier, readonly number[]> = {
  top6: [30, 22, 16, 12, 11, 9],
  top10: [20, 15, 12, 10, 9, 8, 7, 7, 6, 6],
  top20: [18, 12, 8, 7, 6, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2],
};

/**
 * Allocate the complete integer-minor-unit reward pool across eligible ranks.
 * If fewer than the tier capacity qualify, the available rank weights are
 * renormalized proportionally. Largest remainders are assigned by descending
 * fractional remainder, then ascending rank.
 */
export function allocateSponsoredPinRewards(
  tier: SponsoredPinTier,
  poolMinor: number,
  candidates: readonly SponsoredPinRewardCandidate[],
): SponsoredPinRewardAllocation[] {
  if (!Number.isSafeInteger(poolMinor) || poolMinor <= 0) {
    throw new RangeError("Reward pool must be a positive safe integer in minor units");
  }

  const seenParticipants = new Set<string>();
  const seenPromoters = new Set<string>();
  const sorted = [...candidates].sort((a, b) => a.rank - b.rank);
  if (sorted.length > SPONSORED_PIN_RANK_WEIGHTS[tier].length) {
    throw new RangeError("Candidate count exceeds the selected tier capacity");
  }

  sorted.forEach((candidate, index) => {
    if (!candidate.participantId.trim() || !candidate.promoterId.trim()
      || seenParticipants.has(candidate.participantId) || seenPromoters.has(candidate.promoterId)) {
      throw new TypeError("Participant and promoter identities must be non-empty and unique");
    }
    if (candidate.rank !== index + 1) {
      throw new RangeError("Candidate ranks must be contiguous from first place");
    }
    if (!Number.isFinite(candidate.score) || candidate.score <= 0 || candidate.score > 100) {
      throw new RangeError("Only eligible positive scores up to 100 may receive rewards");
    }
    seenParticipants.add(candidate.participantId);
    seenPromoters.add(candidate.promoterId);
  });

  if (sorted.length === 0) return [];

  const weights = SPONSORED_PIN_RANK_WEIGHTS[tier].slice(0, sorted.length);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const pool = BigInt(poolMinor);
  const denominator = BigInt(totalWeight);
  const rows = sorted.map((candidate, index) => {
    const weight = weights[index];
    const numerator = pool * BigInt(weight);
    const base = numerator / denominator;
    return {
      ...candidate,
      weight,
      rewardMinor: Number(base),
      remainder: numerator % denominator,
    };
  });
  const allocated = rows.reduce((sum, row) => sum + BigInt(row.rewardMinor), 0n);
  const leftover = Number(pool - allocated);
  const remainderOrder = [...rows].sort((a, b) =>
    a.remainder === b.remainder
      ? a.rank - b.rank
      : a.remainder > b.remainder ? -1 : 1,
  );
  for (let index = 0; index < leftover; index += 1) {
    const winner = remainderOrder[index];
    const row = rows.find((candidate) => candidate.rank === winner.rank);
    if (row) row.rewardMinor += 1;
  }

  const allocations = rows.map(({ remainder: _remainder, ...row }) => row);
  if (allocations.some((row) => row.rewardMinor <= 0)
    || allocations.reduce((sum, row) => sum + row.rewardMinor, 0) !== poolMinor) {
    throw new Error("Reward allocation failed to reconcile exactly");
  }
  return allocations;
}
