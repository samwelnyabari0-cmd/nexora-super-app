import { describe, expect, it } from "vitest";
import { sortProfileGridPosts } from "./profile-grid-order";

describe("sortProfileGridPosts", () => {
  it("puts pinned posts first and sorts each group newest to oldest", () => {
    const posts = [
      { id: "old", created_at: "2025-01-01T00:00:00Z", is_pinned: false },
      { id: "new", created_at: "2025-03-01T00:00:00Z", is_pinned: false },
      { id: "pinned-old", created_at: "2024-01-01T00:00:00Z", is_pinned: true },
      { id: "pinned-new", created_at: "2025-02-01T00:00:00Z", is_pinned: true },
    ];

    expect(sortProfileGridPosts(posts).map((post) => post.id)).toEqual([
      "pinned-new", "pinned-old", "new", "old",
    ]);
  });

  it("sorts by upload time without pin priority when requested", () => {
    const posts = [
      { id: "pinned-old", createdAt: "2024-01-01T00:00:00Z", is_pinned: true },
      { id: "new", createdAt: "2025-03-01T00:00:00Z", is_pinned: false },
    ];

    expect(sortProfileGridPosts(posts, false).map((post) => post.id)).toEqual([
      "new", "pinned-old",
    ]);
  });
});
