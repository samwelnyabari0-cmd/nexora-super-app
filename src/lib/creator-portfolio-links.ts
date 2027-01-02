export type CreatorPortfolioLink = { title: string; url: string };

export function getPublicPortfolioLinks(value: unknown): CreatorPortfolioLink[] {
  if (!Array.isArray(value)) return [];
  const links: CreatorPortfolioLink[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
    try {
      const url = new URL(item.url);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      const normalizedUrl = url.toString();
      const title = typeof item.title === "string" && item.title.trim()
        ? item.title.trim()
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
