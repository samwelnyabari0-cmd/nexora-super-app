/**
 * Pure, deterministic financial calculations for Sponsored Pin campaigns.
 *
 * All amounts are integer minor units (KES cents where the provider uses
 * two-decimal currency precision). Database writes and wallet movements must
 * still be performed transactionally on the server.
 */

export type SponsoredPinTier = "top6" | "top10" | "top20";

export interface SponsoredPinRewardRecipient {
  promoterId: string;
}

export interface SponsoredPinRewardAllocation {
  promoterId: string;
  rank: number;
  weightPercent: number;
  amountMinor: number;
}

const RANK_WEIGHTS: Record<SponsoredPinTier, readonly number[]> = {
  top6: [30, 22, 16, 12, 11, 9],
  top10: [20, 15, 12, 10, 9, 8, 7, 7, 6, 6],
  top20: [18, 12, 8, 7, 6, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2],
};

function assertSafeMinorAmount(amountMinor: number, label: string): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer in minor units`);
  }
}

/**
 * Splits a gross Sponsored Pin campaign budget:
 * 10% Nexora commission (rounded half-up to a minor unit),
 * remainder reserved for promoter rewards.
 */
export function calculateSponsoredPinSplit(
  grossBudgetMinor: number,
): { commissionMinor: number; rewardPoolMinor: number } {
  if (!Number.isSafeInteger(grossBudgetMinor) || grossBudgetMinor <= 0) {
    throw new RangeError("Sponsored Pin budget must be a positive safe integer in minor units");
  }

  const gross = BigInt(grossBudgetMinor);
  const commission = (gross * 10n + 50n) / 100n;
  const rewardPool = gross - commission;

  return {
    commissionMinor: Number(commission),
    rewardPoolMinor: Number(rewardPool),
  };
}

export function getSponsoredPinRankWeights(tier: SponsoredPinTier): readonly number[] {
  const weights = RANK_WEIGHTS[tier];
  if (!weights) {
    throw new RangeError("Unsupported Sponsored Pin tier");
  }
  return [...weights];
}

/**
 * Allocates the complete reward pool among qualifying promoters in rank order.
 * When fewer promoters qualify than the tier capacity, their weights are
 * renormalized proportionally. Integer division floors each rank except the
 * final qualifying rank, which receives the exact remaining minor units.
 */
export function allocateRankRewards(
  rewardPoolMinor: number,
  tier: SponsoredPinTier,
  recipients: readonly SponsoredPinRewardRecipient[],
): SponsoredPinRewardAllocation[] {
  assertSafeMinorAmount(rewardPoolMinor, "Reward pool");
  const weights = getSponsoredPinRankWeights(tier);

  if (recipients.length > weights.length) {
    throw new RangeError("More qualifying promoters than the selected tier allows");
  }

  const seen = new Set<string>();
  for (const recipient of recipients) {
    if (!recipient.promoterId || !recipient.promoterId.trim()) {
      throw new TypeError("Every reward recipient must have a promoter ID");
    }
    if (seen.has(recipient.promoterId)) {
      throw new TypeError("Duplicate promoter identities are not allowed");
    }
    seen.add(recipient.promoterId);
  }

  if (recipients.length === 0) return [];

  const qualifyingWeights = weights.slice(0, recipients.length);
  const totalWeight = qualifyingWeights.reduce((sum, weight) => sum + weight, 0);
  const pool = BigInt(rewardPoolMinor);
  let remaining = pool;

  return recipients.map((recipient, index) => {
    const weight = qualifyingWeights[index];
    const amount =
      index === recipients.length - 1
        ? remaining
        : (pool * BigInt(weight)) / BigInt(totalWeight);

    remaining -= amount;
    return {
      promoterId: recipient.promoterId,
      rank: index + 1,
      weightPercent: weight,
      amountMinor: Number(amount),
    };
  });
}
