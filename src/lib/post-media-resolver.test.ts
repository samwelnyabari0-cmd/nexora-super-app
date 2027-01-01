import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSignedUrl: vi.fn(),
  getFreshR2MediaPlaybackUrl: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: mocks.createSignedUrl,
      })),
    },
  },
}));
vi.mock("@/lib/r2-media-playback", () => ({
  getFreshR2MediaPlaybackUrl: mocks.getFreshR2MediaPlaybackUrl,
}));

import { firstPostMediaValue, resolvePostMediaAsset, resolvePostMediaPreview } from "./post-media-resolver";

describe("post media resolver", () => {
  beforeEach(() => {
    mocks.createSignedUrl.mockReset();
    mocks.getFreshR2MediaPlaybackUrl.mockReset();
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://signed.example/fresh" }, error: null });
    mocks.getFreshR2MediaPlaybackUrl.mockResolvedValue("https://r2.example/fresh");
  });

  it("normalizes legacy JSON media arrays to the first usable asset", () => {
    expect(firstPostMediaValue(JSON.stringify(["", "posts/second.jpg"]))).toBe("posts/second.jpg");
    expect(firstPostMediaValue("posts/single.jpg")).toBe("posts/single.jpg");
    expect(firstPostMediaValue(null)).toBeUndefined();
  });

  it("returns public URLs directly without trying to sign them", async () => {
    await expect(resolvePostMediaAsset({
      postId: "post-1", asset: "media", value: "https://cdn.example/photo.jpg",
    })).resolves.toBe("https://cdn.example/photo.jpg");
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("creates a fresh Supabase signature from the canonical storage key", async () => {
    await expect(resolvePostMediaAsset({
      postId: "post-2", asset: "media", value: "https://expired.example/photo.jpg",
      storageKey: "posts/photo.jpg", provider: "supabase",
    })).resolves.toBe("https://signed.example/fresh");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith("posts/photo.jpg", 3600);
  });

  it("refreshes legacy Supabase signed URLs when the storage key is embedded in the URL", async () => {
    await expect(resolvePostMediaAsset({
      postId: "post-legacy",
      asset: "media",
      value: "https://project.supabase.co/storage/v1/object/sign/post-media/posts%2Flegacy.jpg?token=expired",
    })).resolves.toBe("https://signed.example/fresh");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith("posts/legacy.jpg", 3600);
  });

  it("uses the R2 playback resolver for R2 assets", async () => {
    await expect(resolvePostMediaAsset({
      postId: "post-3", asset: "thumbnail", value: "posts/thumb.jpg", provider: "r2",
    })).resolves.toBe("https://r2.example/fresh");
    expect(mocks.getFreshR2MediaPlaybackUrl).toHaveBeenCalledWith("post-3", "thumbnail");
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("falls back to the media asset when a thumbnail is missing", async () => {
    mocks.createSignedUrl
      .mockResolvedValueOnce({ data: { signedUrl: "https://signed.example/media.jpg" }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error("thumbnail missing") });
    const result = await resolvePostMediaPreview({
      postId: "post-4",
      mediaUrl: "posts/media.jpg",
      thumbnailUrl: null,
      mediaStorageProvider: "supabase",
    });
    expect(result.previewSrc).toBe("https://signed.example/media.jpg");
  });
  it("reuses an unexpired Supabase signed URL across completed requests", async () => {
    const args = {
      postId: "post-cache",
      asset: "thumbnail" as const,
      value: "posts/cache.jpg",
      storageKey: "posts/cache.jpg",
      provider: "supabase" as const,
    };

    await expect(resolvePostMediaAsset(args)).resolves.toBe("https://signed.example/fresh");
    await expect(resolvePostMediaAsset({ ...args, postId: "another-post" })).resolves.toBe("https://signed.example/fresh");
    expect(mocks.createSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("requests a new Supabase signature after the cached URL safety window expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
    try {
      const args = {
        postId: "post-expiry",
        asset: "media" as const,
        value: "posts/expiry.jpg",
        storageKey: "posts/expiry.jpg",
        provider: "supabase" as const,
      };

      await resolvePostMediaAsset(args);
      vi.advanceTimersByTime(3_541_000);
      await resolvePostMediaAsset(args);

      expect(mocks.createSignedUrl).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shares an in-flight Supabase signing request for the same media asset", async () => {
    const args = {
      postId: "post-concurrent",
      asset: "media" as const,
      value: "posts/concurrent.jpg",
      storageKey: "posts/concurrent.jpg",
      provider: "supabase" as const,
    };

    const first = resolvePostMediaAsset(args);
    const second = resolvePostMediaAsset(args);

    expect(mocks.createSignedUrl).toHaveBeenCalledTimes(1);
    await expect(Promise.all([first, second])).resolves.toEqual([
      "https://signed.example/fresh",
      "https://signed.example/fresh",
    ]);
  });

});
