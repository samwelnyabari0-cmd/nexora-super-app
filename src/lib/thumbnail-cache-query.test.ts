import { describe, expect, it } from "vitest";
import { buildThumbnailCacheQuery } from "../../supabase/functions/football-content-sync/thumbnail-cache-query";

describe("publisher thumbnail cache query", () => {
  it("limits cache reads to the unique story IDs in the current feed", () => {
    const query = buildThumbnailCacheQuery("sky-sports-rss", [
      "story-a",
      "story-b",
      "story-a",
    ]);

    expect(query).not.toBeNull();
    const params = new URLSearchParams(query!.split("?")[1]);
    expect(params.get("provider")).toBe("eq.sky-sports-rss");
    expect(params.get("provider_id")).toBe('in.("story-a","story-b")');
    expect(params.get("select")).toBe("provider_id,thumbnail_url,thumbnail_checked_at");
    expect(params.has("limit")).toBe(false);
  });

  it("quotes and escapes values that contain PostgREST filter characters", () => {
    const query = buildThumbnailCacheQuery("provider", [
      "story,one",
      'story"two',
      "story\\three",
    ]);

    const params = new URLSearchParams(query!.split("?")[1]);
    expect(params.get("provider_id")).toBe('in.("story,one","story\\"two","story\\\\three")');
  });

  it("skips the database lookup when a publisher returned no stories", () => {
    expect(buildThumbnailCacheQuery("provider", [])).toBeNull();
  });
});
