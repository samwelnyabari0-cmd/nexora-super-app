import { describe, expect, it } from "vitest";
import { collectFeedStorageSigningPaths, createSignedStorageUrlMap, resolveFeedMediaItems } from "./feed-media-signing";

describe("feed media signing helpers", () => {
  it("deduplicates stored Supabase media paths and excludes R2 or already-public URLs", () => {
    const paths = collectFeedStorageSigningPaths([
      { media_storage_provider: "supabase", media_url: "posts/a.jpg", media_storage_key: "posts/a.jpg" },
      { media_storage_provider: "supabase", media_url: "posts/a.jpg", media_storage_key: "posts/a.jpg" },
      { media_storage_provider: "r2", media_url: "posts/r2.mp4", media_storage_key: "posts/r2.mp4" },
      { media_storage_provider: "supabase", media_url: "https://cdn.example/a.jpg" },
      { thumbnail_storage_provider: "supabase", thumbnail_url: "thumbs/a.jpg", thumbnail_storage_key: "thumbs/a.jpg" },
      { thumbnail_storage_provider: "supabase", thumbnail_url: "http://cdn.example/thumb.jpg" },
      { media_storage_provider: "supabase", media_url: null, media_storage_key: "posts/key-only.jpg" },
      { thumbnail_storage_provider: "supabase", thumbnail_url: null, thumbnail_storage_key: "thumbs/key-only.jpg" },
    ]);

    expect(paths).toEqual({
      mediaPaths: ["posts/a.jpg", "posts/key-only.jpg"],
      thumbnailPaths: ["thumbs/a.jpg", "thumbs/key-only.jpg"],
    });
  });

  it("collects every Supabase carousel slide path and legacy JSON-array media path", () => {
    const paths = collectFeedStorageSigningPaths([
      {
        media_url: JSON.stringify(["posts/legacy-a.jpg", "posts/legacy-b.jpg"]),
        media_storage_provider: "supabase",
      },
      {
        media_url: "posts/cover.jpg",
        media_items: [
          { storage_path: "posts/slide-a.jpg", storage_provider: "supabase" },
          { storage_path: "posts/slide-b.mp4", storage_provider: "supabase" },
          { storage_path: "r2/slide-c.mp4", storage_provider: "r2" },
        ],
      },
    ]);
    expect(paths.mediaPaths).toEqual([
      "posts/legacy-a.jpg", "posts/legacy-b.jpg", "posts/cover.jpg",
      "posts/slide-a.jpg", "posts/slide-b.mp4",
    ]);
  });

  it("resolves each carousel slide to its own signed source", () => {
    const resolved = resolveFeedMediaItems([
      { position: 0, storage_path: "posts/slide-a.jpg", storage_provider: "supabase", is_cover: true },
      { position: 1, storage_path: "posts/slide-b.mp4", storage_provider: "supabase", media_type: "video/mp4" },
    ], "posts/slide-a.jpg", "image/jpeg", new Map([
      ["posts/slide-a.jpg", "https://signed.example/slide-a"],
      ["posts/slide-b.mp4", "https://signed.example/slide-b"],
    ]));
    expect(resolved.map((item) => item.src)).toEqual([
      "https://signed.example/slide-a",
      "https://signed.example/slide-b",
    ]);
  });

  it("maps successful signed URL results by path and ignores missing URLs", () => {
    expect(createSignedStorageUrlMap([
      { path: "posts/a.jpg", signedUrl: "https://signed.example/a" },
      { path: "posts/b.jpg", signedUrl: null },
    ])).toEqual(new Map([["posts/a.jpg", "https://signed.example/a"]]));
  });
});
