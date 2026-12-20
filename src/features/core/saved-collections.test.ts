import { describe, expect, it } from "vitest";
import { normalizeSavedCollections, withSavedCollections } from "./saved-collections";

describe("saved collection persistence", () => {
  it("keeps valid named collections and unique non-empty post IDs", () => {
    expect(
      normalizeSavedCollections({
        Favorites: ["post-1", "post-1", "", 4],
        "Watch later": ["post-2"],
        "All saved": ["post-3"],
        "   ": ["post-4"],
      }),
    ).toEqual({ Favorites: ["post-1"], "Watch later": ["post-2"] });
  });

  it("returns an empty collection map for malformed stored data", () => {
    expect(normalizeSavedCollections(null)).toEqual({});
    expect(normalizeSavedCollections(["not", "a", "record"])).toEqual({});
  });

  it("merges saved collections without replacing unrelated profile settings", () => {
    expect(
      withSavedCollections(
        { dm_privacy: "followers", share: { interests: true }, saved_collections: { Old: ["x"] } },
        { Favorites: ["post-1"] },
      ),
    ).toEqual({
      dm_privacy: "followers",
      share: { interests: true },
      saved_collections: { Favorites: ["post-1"] },
    });
  });
});
