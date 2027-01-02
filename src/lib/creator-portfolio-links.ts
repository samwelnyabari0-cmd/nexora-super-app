export type CreatorPortfolioLink = { title: string; url: string };

export function getPublicPortfolioLinks(value: unknown): CreatorPortfolioLink[] {
  if (!Array.isArray(value)) return [];
  const links: CreatorPortfolioLink[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.url !== "string") continue;
    try {
      const url = new URL(record.url);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      const normalizedUrl = url.toString();
      const title = typeof record.title === "string" && record.title.trim()
        ? record.title.trim()
        : normalizedUrl.replace(/\/$/, "");
      if (links.some((link) => link.url === normalizedUrl)) continue;
      links.push({ title, url: normalizedUrl });
      if (links.length === 5) break;
    } catch {
      // Ignore malformed URLs while preserving other configured portfolio links.
    }
  }
  return links;
}
