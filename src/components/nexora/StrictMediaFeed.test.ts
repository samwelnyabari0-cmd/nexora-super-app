import { describe, expect, it } from "vitest";
import { isVideoAssetUrl, selectRankedMediaItems, STRICT_MEDIA_FEED_CANDIDATE_LIMIT, STRICT_MEDIA_FEED_ITEM_LIMIT } from "./StrictMediaFeed";

describe("isVideoAssetUrl", () => {
  it("rejects video extensions with query strings or fragments", () => {
    expect(isVideoAssetUrl("https://cdn.example/media/clip.mp4?token=abc")).toBe(true);
    expect(isVideoAssetUrl("https://cdn.example/media/clip.WEBM#poster")).toBe(true);
    expect(isVideoAssetUrl("https://cdn.example/media/clip.m4v")).toBe(true);
  });

  it("accepts image poster URLs and unrelated paths", () => {
    expect(isVideoAssetUrl("https://cdn.example/posters/cover.webp")).toBe(false);
    expect(isVideoAssetUrl("https://cdn.example/media/clip.mp4.jpg")).toBe(false);
    expect(isVideoAssetUrl(null)).toBe(false);
  });
});


describe("ranked media feed candidate bounds", () => {
  it("requests a bounded candidate window instead of downloading the 500-row ceiling", () => {
    expect(STRICT_MEDIA_FEED_CANDIDATE_LIMIT).toBe(120);
    expect(STRICT_MEDIA_FEED_CANDIDATE_LIMIT).toBeLessThan(500);
  });

  it("keeps the requested content type in ranked order and caps rendered items", () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({
      id: String(index),
      content_type: index % 2 === 0 ? "reel" as const : "video" as const,
    }));
    const selected = selectRankedMediaItems(rows, "reel");
    expect(selected).toHaveLength(STRICT_MEDIA_FEED_ITEM_LIMIT);
    expect(selected.every((row) => row.content_type === "reel")).toBe(true);
    expect(selected.map((row) => row.id)).toEqual(
      rows.filter((row) => row.content_type === "reel").slice(0, STRICT_MEDIA_FEED_ITEM_LIMIT).map((row) => row.id),
    );
  });

  it("handles empty and null ranking results without throwing", () => {
    expect(selectRankedMediaItems([], "video")).toEqual([]);
    expect(selectRankedMediaItems(null, "reel")).toEqual([]);
  });
});
