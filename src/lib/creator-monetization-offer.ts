export type CreatorMembershipOffer = {
  tierName: string;
  monthlyPriceUsd: number;
};

export function normalizeCreatorMembershipOffer(
  tierName: string,
  monthlyPriceUsd: number,
): CreatorMembershipOffer | null {
  const normalizedName = tierName.trim();
  if (!normalizedName || normalizedName.length > 60 || !Number.isFinite(monthlyPriceUsd)) {
    return null;
  }

  const roundedPrice = Math.round(monthlyPriceUsd * 100) / 100;
  if (!Number.isFinite(roundedPrice) || roundedPrice < 2.99 || roundedPrice > 49.99) {
    return null;
  }

  return { tierName: normalizedName, monthlyPriceUsd: roundedPrice };
}

export function isCreatorMonetizationKycVerified(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return record.status === "verified" && record.age_assurance_status === "verified_18_plus";
}
