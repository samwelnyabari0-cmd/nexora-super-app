import { describe, expect, it } from "vitest";
import { resolveMediaPostId } from "./media-post-id";

describe("resolveMediaPostId", () => {
  it("uses the canonical media row id when a feed card has a presentation id", () => {
    expect(resolveMediaPostId([
      { id: "feed-card-1", mediaPostId: "11111111-1111-4111-8111-111111111111" },
    ], "feed-card-1")).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("resolves a canonical id when it is passed directly", () => {
    expect(resolveMediaPostId([
      { id: "feed-card-1", mediaPostId: "11111111-1111-4111-8111-111111111111" },
    ], "11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("leaves an unmatched id unchanged", () => {
    expect(resolveMediaPostId([], "legacy-post")).toBe("legacy-post");
  });
});
