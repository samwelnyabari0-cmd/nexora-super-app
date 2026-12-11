import { describe, expect, it } from "vitest";
import { appendUniqueFeedPosts, readFeedSessionCursor, shouldRotateFeedSession } from "./feed-session";

describe("stable Home feed session helpers", () => {
  it("uses the last server position and has_more flag instead of inferring from page length", () => {
    expect(readFeedSessionCursor([
      { session_position: 1, has_more: true },
      { session_position: 8, has_more: false },
    ], 0)).toEqual({ position: 8, hasMore: false });
  });

  it("does not advance the cursor when a page is empty", () => {
    expect(readFeedSessionCursor([], 40)).toEqual({ position: 40, hasMore: false });
  });

  it("rejects invalid or non-advancing server cursors so failed pages cannot skip content", () => {
    expect(() => readFeedSessionCursor([{ session_position: 40, has_more: true }], 40))
      .toThrow("Feed session returned a non-advancing position.");
    expect(() => readFeedSessionCursor([{ session_position: Number.NaN, has_more: true }], 0))
      .toThrow("Feed session returned a non-advancing position.");
  });

  it("starts a fresh session for newly published posts but keeps edits and deletes in the current snapshot", () => {\n    expect(shouldRotateFeedSession("INSERT")).toBe(true);\n    expect(shouldRotateFeedSession("UPDATE")).toBe(false);\n    expect(shouldRotateFeedSession("DELETE")).toBe(false);\n  });\n\n  it("appends only unseen post IDs while preserving the existing order", () => {
    const current = [{ id: "a" }, { id: "b" }];
    const incoming = [{ id: "b" }, { id: "c" }, { id: "c" }, { id: "d" }];

    expect(appendUniqueFeedPosts(current, incoming)).toEqual([
      { id: "a" }, { id: "b" }, { id: "c" }, { id: "d" },
    ]);
  });
});
