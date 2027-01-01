export function buildThumbnailCacheQuery(
  provider: string,
  providerIds: readonly string[],
): string | null {
  const uniqueIds = [...new Set(providerIds.filter((id) => id.length > 0))];
  if (!uniqueIds.length) return null;

  const quotedIds = uniqueIds.map((id) => {
    const escaped = id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}"`;
  });
  const params = new URLSearchParams({
    select: "provider_id,thumbnail_url,thumbnail_checked_at",
    provider: `eq.${provider}`,
    provider_id: `in.(${quotedIds.join(",")})`,
  });

  return `football_announcements?${params.toString()}`;
}
