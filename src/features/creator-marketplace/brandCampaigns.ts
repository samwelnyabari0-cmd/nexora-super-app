export function isValidMarketplaceBudgetRange(minimum: number, maximum: number): boolean {
  return Number.isFinite(minimum) && Number.isFinite(maximum) &&
    minimum >= 0 && maximum >= minimum && maximum <= 100_000_000;
}

export function assertMarketplaceCampaignCanPublish(
  status: string,
  applicationDeadline: string | null,
  now = Date.now(),
): void {
  if (!["draft", "paused"].includes(status)) {
    throw new Error("Only draft or paused campaigns can be published.");
  }
  if (applicationDeadline && new Date(applicationDeadline).getTime() <= now) {
    throw new Error("Choose an application deadline in the future before publishing.");
  }
}
