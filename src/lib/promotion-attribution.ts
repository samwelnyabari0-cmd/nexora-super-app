export interface SponsoredPinAttributionClick {
  clickId: string;
  promoterId: string;
  clickedAt: string;
  visitorId: string | null;
}

export interface SelectLastClickAttributionInput {
  clicks: readonly SponsoredPinAttributionClick[];
  conversionAt: string;
  conversionActorId: string;
  campaignOwnerId: string;
}

export interface SelectedSponsoredPinAttribution {
  clickId: string;
  promoterId: string;
}

const ATTRIBUTION_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Resolve the last eligible promoter click for a verified conversion.
 * Clicks outside the 24-hour window, future-dated clicks, owner/promoter
 * self-clicks, and owner/promoter self-conversions are never credited.
 * Equal timestamps are resolved by ascending click ID for deterministic replay.
 */
export function selectLastClickAttribution(
  input: SelectLastClickAttributionInput,
): SelectedSponsoredPinAttribution | null {
  const conversionTime = Date.parse(input.conversionAt);
  if (!Number.isFinite(conversionTime) || !input.conversionActorId || !input.campaignOwnerId) {
    return null;
  }

  if (input.conversionActorId === input.campaignOwnerId) return null;

  const eligible = input.clicks.filter((click) => {
    if (!click.clickId || !click.promoterId || click.promoterId === input.campaignOwnerId) {
      return false;
    }
    if (input.conversionActorId === click.promoterId) return false;
    if (click.visitorId === input.campaignOwnerId || click.visitorId === click.promoterId) {
      return false;
    }

    const clickedTime = Date.parse(click.clickedAt);
    if (!Number.isFinite(clickedTime)) return false;
    const age = conversionTime - clickedTime;
    return age >= 0 && age <= ATTRIBUTION_WINDOW_MS;
  });

  eligible.sort((a, b) => {
    const timeDifference = Date.parse(b.clickedAt) - Date.parse(a.clickedAt);
    return timeDifference || a.clickId.localeCompare(b.clickId);
  });

  const selected = eligible[0];
  return selected
    ? { clickId: selected.clickId, promoterId: selected.promoterId }
    : null;
}
