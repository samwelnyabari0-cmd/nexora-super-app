import { describe, expect, it } from "vitest";
import {
  createVideosPlaybackSession,
  getOptionalTechnologyFeedError,
  mergeVideosSearch,
  validateVideosSearch,
  VIDEO_CATEGORY_LABELS,
  matchesVideosSearch,
} from "@/lib/videos-route-state";

describe("Videos route state", () => {
  it("opens a directly requested video from the post URL parameter", () => {
    expect(validateVideosSearch({ post: "video-123" }).post).toBe("video-123");
  });

  it("preserves unrelated URL search parameters when changing category or view", () => {
    const current = validateVideosSearch({
      post: "video-123",
      category: "Movies",
      view: "library",
      libraryFilter: "Episodes",
      returnTo: "/explore",
    });

    expect(mergeVideosSearch(current, { category: "Sports", view: undefined })).toEqual({
      post: "video-123",
      category: "Sports",
      view: undefined,
      libraryFilter: "Episodes",
      returnTo: "/explore",
    });
  });

  it("keeps all supported Videos categories available", () => {
    expect(VIDEO_CATEGORY_LABELS).toEqual([
      "Home",
      "Music",
      "Gaming",
      "Sports",
      "Movies",
      "Series & Shows",
      "Education",
      "News",
      "Technology",
      "Comedy",
    ]);
  });
});

describe("Videos playback lifecycle", () => {
  it("invalidates callbacks from the previous video when navigating to another", () => {
    const session = createVideosPlaybackSession();
    session.activate("video-one");
    expect(session.isCurrent("video-one")).toBe(true);

    session.activate("video-two");
    expect(session.isCurrent("video-one")).toBe(false);
    expect(session.isCurrent("video-two")).toBe(true);
  });

  it("invalidates playback callbacks and cleans up when leaving the Videos route", () => {
    const session = createVideosPlaybackSession();
    session.activate("video-one");
    session.dispose();

    expect(session.isCurrent("video-one")).toBe(false);
    session.activate("video-two");
    expect(session.isCurrent("video-two")).toBe(false);
  });
});

describe("optional Technology feeds", () => {
  it("keeps the successful feed usable when the other external feed fails", () => {
    expect(getOptionalTechnologyFeedError(true, false)).toBe("Technology stories are temporarily unavailable.");
    expect(getOptionalTechnologyFeedError(false, true)).toBe("Technology videos are temporarily unavailable.");
  });

  it("reports no optional-feed warning when both feeds succeed", () => {
    expect(getOptionalTechnologyFeedError(false, false)).toBe("");
  });

  it("reports a combined warning only when both optional feeds fail", () => {
    expect(getOptionalTechnologyFeedError(true, true)).toBe(
      "Technology feeds are temporarily unavailable. Please try again shortly.",
    );
  });
});


describe("Videos discovery search", () => {
  it("finds videos by creator display name and handle as well as caption", () => {
    expect(matchesVideosSearch("samwel", ["Building a mobile app", "Samwel Nyabari", "samwel.nx"])).toBe(true);
    expect(matchesVideosSearch("mobile", ["Building a mobile app", "Samwel Nyabari", "samwel.nx"])).toBe(true);
    expect(matchesVideosSearch("unknown", ["Building a mobile app", "Samwel Nyabari", "samwel.nx"])).toBe(false);
  });

  it("treats an empty search as matching every video", () => {
    expect(matchesVideosSearch("  ", ["Any creator", "Any caption"])).toBe(true);
  });
});
