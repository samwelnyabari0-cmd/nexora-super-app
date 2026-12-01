import { calculateSponsoredPinSplit } from "./promotion-finance";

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

export interface ValidatedRegularPromotion {
  kind: "regular";
  totalBudgetMinor: number;
  durationMinutes: number;
  nexoraRevenueMinor: number;
  additionalCommissionMinor: 0;
}

export interface ValidatedSponsoredPin {
  kind: "sponsored_pin";
  tier: SponsoredPinTier;
  totalBudgetMinor: number;
  durationMinutes: number;
  commissionMinor: number;
  rewardPoolMinor: number;
}

const REGULAR_MINIMUM_MINOR = 20_000;
const REGULAR_MIN_DURATION_MINUTES = 24 * 60;
const REGULAR_MAX_DURATION_MINUTES = 30 * 24 * 60;

const PIN_MINIMUMS_MINOR: Record<SponsoredPinTier, number> = {
  top6: 100_000,
  top10: 500_000,
  top20: 1_000_000,
};
const PIN_MIN_DURATION_MINUTES = 24 * 60;
const PIN_MAX_DURATION_MINUTES = 14 * 24 * 60;

function assertPositiveSafeMinorAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new RangeError("Campaign budget must be a positive safe integer in minor units");
  }
}

function assertDuration(
  durationMinutes: number,
  minimum: number,
  maximum: number,
  label: string,
): void {
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes < minimum || durationMinutes > maximum) {
    throw new RangeError(
      `${label} duration must be between ${minimum} and ${maximum} minutes`,
    );
  }
}

/**
 * Validates a Regular Promotion using its total campaign budget.
 * The full budget is Nexora revenue; no extra 10% commission is charged.
 */
export function validateRegularPromotion(
  input: RegularPromotionInput,
): ValidatedRegularPromotion {
  assertPositiveSafeMinorAmount(input.totalBudgetMinor);
  if (input.totalBudgetMinor < REGULAR_MINIMUM_MINOR) {
    throw new RangeError("Regular Promotion minimum budget is KES 200");
  }
  assertDuration(
    input.durationMinutes,
    REGULAR_MIN_DURATION_MINUTES,
    REGULAR_MAX_DURATION_MINUTES,
    "Regular Promotion",
  );

  return {
    kind: "regular",
    totalBudgetMinor: input.totalBudgetMinor,
    durationMinutes: input.durationMinutes,
    nexoraRevenueMinor: input.totalBudgetMinor,
    additionalCommissionMinor: 0,
  };
}

/** Validates a Sponsored Pin total budget, tier and 24-hour to 14-day duration. */
export function validateSponsoredPin(
  input: SponsoredPinInput,
): ValidatedSponsoredPin {
  if (!Object.hasOwn(PIN_MINIMUMS_MINOR, input.tier)) {
    throw new RangeError("Unsupported Sponsored Pin tier");
  }
  assertPositiveSafeMinorAmount(input.totalBudgetMinor);
  const minimumMinor = PIN_MINIMUMS_MINOR[input.tier];
  if (input.totalBudgetMinor < minimumMinor) {
    const minimumKes = minimumMinor / 100;
    const formattedMinimum = minimumKes.toLocaleString("en-KE");
    const tierLabel = input.tier === "top6" ? "Top 6" : input.tier === "top10" ? "Top 10" : "Top 20";
    throw new RangeError(`Sponsored Pin ${tierLabel} minimum budget is KES ${formattedMinimum}`);
  }
  assertDuration(
    input.durationMinutes,
    PIN_MIN_DURATION_MINUTES,
    PIN_MAX_DURATION_MINUTES,
    "Sponsored Pin",
  );

  const split = calculateSponsoredPinSplit(input.totalBudgetMinor);
  return {
    kind: "sponsored_pin",
    tier: input.tier,
    totalBudgetMinor: input.totalBudgetMinor,
    durationMinutes: input.durationMinutes,
    commissionMinor: split.commissionMinor,
    rewardPoolMinor: split.rewardPoolMinor,
  };
}
