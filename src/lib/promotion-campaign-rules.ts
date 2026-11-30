export type SponsoredPinTier = "top6" | "top10" | "top20";

export interface RegularPromotionInput {
  totalBudgetMinor: number;
  durationMinutes: number;
}

export interface SponsoredPinInput {
  tier: SponsoredPinTier;
  totalBudgetMinor: number;
  durationMinutes: number;
}

export function validateRegularPromotion(_input: RegularPromotionInput): never {
  throw new Error("Regular Promotion rules are not implemented");
}

export function validateSponsoredPin(_input: SponsoredPinInput): never {
  throw new Error("Sponsored Pin rules are not implemented");
}
