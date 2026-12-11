import { describe, expect, it } from "vitest";
import { shouldLikeOnDoubleTap } from "./feed-card-interactions";

describe("shouldLikeOnDoubleTap", () => {
  it("likes a post that is not already liked", () => {
    expect(shouldLikeOnDoubleTap(false)).toBe(true);
  });

  it("does not unlike a post that is already liked", () => {
    expect(shouldLikeOnDoubleTap(true)).toBe(false);
  });
});
