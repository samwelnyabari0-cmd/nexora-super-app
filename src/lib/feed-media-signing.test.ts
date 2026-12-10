import { describe, expect, it } from "vitest";
import { collectFeedStorageSigningPaths, createSignedStorageUrlMap } from "./feed-media-signing";

describe("feed media signing helpers", () => {
  it("deduplicates stored Supabase media paths and excludes R2 or already-public URLs", () => {
    const paths = collectFeedStorageSigningPaths([
      { media_storage_provider: "supabase", media_url: "posts/a.jpg", media_storage_key: "posts/a.jpg" },
      { media_storage_provider: "supabase", media_url: "posts/a.jpg", media_storage_key: "posts/a.jpg" },
      { media_storage_provider: "r2", media_url: "posts/r2.mp4", media_storage_key: "posts/r2.mp4" },
      { media_storage_provider: "supabase", media_url: "https://cdn.example/a.jpg" },
      { thumbnail_storage_provider: "supabase", thumbnail_url: "thumbs/a.jpg", thumbnail_storage_key: "thumbs/a.jpg" },
      { thumbnail_storage_provider: "supabase", thumbnail_url: "http://cdn.example/thumb.jpg" },
    ]);

    expect(paths).toEqual({
      mediaPaths: ["posts/a.jpg"],
      thumbnailPaths: ["thumbs/a.jpg"],
    });
  });

  it("maps successful signed URL results by path and ignores missing URLs", () => {
    expect(createSignedStorageUrlMap([
      { path: "posts/a.jpg", signedUrl: "https://signed.example/a" },
      { path: "posts/b.jpg", signedUrl: null },
    ])).toEqual(new Map([["posts/a.jpg", "https://signed.example/a"]]));
  });
});
