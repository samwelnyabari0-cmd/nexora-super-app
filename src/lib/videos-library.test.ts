import { describe, expect, it } from "vitest";
import {
  addVideoToPlaylist,
  createVideoPlaylist,
  parseVideoPlaylists,
  recordVideoHistory,
  parseVideoHistory,
} from "@/lib/videos-library";

describe("Videos library state", () => {
  it("records the most recent watch once and keeps history newest-first", () => {
    const history = recordVideoHistory(
      [{ postId: "old", watchedAt: "2026-01-01T10:00:00.000Z" }],
      "video-1",
      "2026-01-02T10:00:00.000Z",
    );
    expect(history.map((entry) => entry.postId)).toEqual(["video-1", "old"]);
    expect(recordVideoHistory(history, "video-1", "2026-01-03T10:00:00.000Z")).toHaveLength(2);
  });

  it("rejects malformed history and caps stored entries", () => {
    expect(parseVideoHistory("not-json")).toEqual([]);
    const history = Array.from({ length: 110 }, (_, index) => ({
      postId: `video-${index}`,
      watchedAt: "2026-01-01T10:00:00.000Z",
    }));
    expect(recordVideoHistory(history, "new", "2026-01-02T10:00:00.000Z", 100)).toHaveLength(100);
  });

  it("creates named playlists and adds videos without duplicates", () => {
    const playlist = createVideoPlaylist([], "My favourites", "playlist-1");
    expect(playlist[0].name).toBe("My favourites");
    const added = addVideoToPlaylist(playlist, "playlist-1", "video-1");
    expect(addVideoToPlaylist(added, "playlist-1", "video-1")[0].postIds).toEqual(["video-1"]);
  });

  it("normalizes invalid playlist data and ignores blank playlist names", () => {
    expect(parseVideoPlaylists("{broken")).toEqual([]);
    expect(createVideoPlaylist([], "   ")).toEqual([]);
  });
});
