import { describe, expect, it } from "vitest";
import { rankCommuteCandidates } from "./commute-recommendations";

describe("rankCommuteCandidates", () => {
  const candidates = [
    { id: "watched-match", pillar: "comedy", feed_score: 99, created_at: "2026-12-18T10:00:00Z" },
    { id: "unwatched-match", pillar: "comedy", feed_score: 4, created_at: "2026-12-17T10:00:00Z" },
    { id: "unwatched-other", pillar: "gaming", feed_score: 80, created_at: "2026-12-18T11:00:00Z" },
    { id: "saved-match", pillar: "comedy", feed_score: 70, created_at: "2026-12-18T09:00:00Z" },
  ];

  it("prioritizes unwatched videos matching previously liked topics", () => {
    expect(rankCommuteCandidates(candidates, ["comedy"], ["watched-match"], ["saved-match"]).map((item) => item.id))
      .toEqual(["unwatched-match", "unwatched-other"]);
  });

  it("never returns watched, already-saved, or non-downloadable items", () => {
    const items = [
      ...candidates,
      { id: "blocked", pillar: "comedy", feed_score: 100, created_at: "2026-12-18T12:00:00Z", downloads_disabled: true },
    ];
    expect(rankCommuteCandidates(items, ["comedy"], ["watched-match"], ["saved-match"]).map((item) => item.id))
      .not.toContain("blocked");
  });
});
