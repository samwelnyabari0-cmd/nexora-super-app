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

import {
  firstPostMediaValue,
  resolvePostMediaAsset,
  resolvePostMediaPreview,
} from "./post-media-resolver";

describe("post media resolver", () => {
  beforeEach(() => {
    mocks.createSignedUrl.mockReset();
    mocks.getFreshR2MediaPlaybackUrl.mockReset();
    mocks.createSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://signed.example/fresh" },
      error: null,
    });
    mocks.getFreshR2MediaPlaybackUrl.mockResolvedValue("https://r2.example/fresh");
  });

  it("normalizes legacy JSON media arrays to the first usable asset", () => {
    expect(firstPostMediaValue(JSON.stringify(["", "posts/second.jpg"]))).toBe("posts/second.jpg");
    expect(firstPostMediaValue("posts/single.jpg")).toBe("posts/single.jpg");
    expect(firstPostMediaValue(null)).toBeUndefined();
  });

  it("returns public URLs directly without trying to sign them", async () => {
    await expect(
      resolvePostMediaAsset({
        postId: "post-1",
        asset: "media",
        value: "https://cdn.example/photo.jpg",ֻǱ˞