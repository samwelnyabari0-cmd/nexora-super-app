import { describe, expect, it } from "vitest";
import { FEED_VIDEO_ACTIVE_THRESHOLD, shouldLikeOnDoubleTap } from "./feed-card-interactions";

describe("shouldLikeOnDoubleTap", () => {
  it("likes a post that is not already liked", () => {
    expect(shouldLikeOnDoubleTap(false)).toBe(true);
  });

  it("does not unlike a post that is already liked", () => {
    expect(shouldLikeOnDoubleTap(true)).toBe(false);
  });
});

describe("FEED_VIDEO_ACTIVE_THRESHOLD", () => {
  it("requires at least 70 percent visibility before autoplay", () => {
    expect(FEED_VIDEO_ACTIVE_THRESHOLD).toBe(0.7);
  });
});
