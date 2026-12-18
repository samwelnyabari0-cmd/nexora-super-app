import { describe, expect, it } from "vitest";
import { FEED_VIDEO_ACTIVE_THRESHOLD, isDoubleTap, shouldLikeOnDoubleTap } from "./feed-card-interactions";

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


describe("isDoubleTap", () => {
  it("recognises a second tap inside the 320ms window", () => {
    expect(isDoubleTap(1000, 1250)).toBe(true);
  });

  it("does not treat the first tap as a double tap", () => {
    expect(isDoubleTap(null, 1250)).toBe(false);
  });

  it("does not recognise taps outside the interaction window", () => {
    expect(isDoubleTap(1000, 1321)).toBe(false);
  });

  it("rejects timestamps that move backwards", () => {
    expect(isDoubleTap(1250, 1000)).toBe(false);
  });
});
