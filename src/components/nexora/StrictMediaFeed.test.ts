import { describe, expect, it } from "vitest";
import { isVideoAssetUrl } from "./StrictMediaFeed";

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
