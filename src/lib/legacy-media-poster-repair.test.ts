import { describe, expect, it } from "vitest";
import {
  LEGACY_MEDIA_POSTER_TARGETS,
  shouldRepairLegacyMediaPoster,
} from "./legacy-media-poster-repair";

describe("legacy media poster repair", () => {
  it("targets only the two audited legacy posts", () => {
    expect(LEGACY_MEDIA_POSTER_TARGETS.map((item) => item.label)).toEqual([
      "Hello",
      "Not verified 😕",
    ]);
  });

  it("repairs only R2 videos that have no thumbnail URL or storage key", () => {
    expect(
      shouldRepairLegacyMediaPoster({
        media_storage_provider: "r2",
        media_storage_key: "owner/posts/source.mp4",
        thumbnail_url: null,
        thumbnail_storage_key: null,
      }),
    ).toBe(true);
  });

  it("never overwrites an existing thumbnail reference", () => {
    expect(
      shouldRepairLegacyMediaPoster({
        media_storage_provider: "r2",
        media_storage_key: "owner/posts/source.mp4",
        thumbnail_url: null,
        thumbnail_storage_key: "owner/posts/poster.webp",
      }),
    ).toBe(false);
    expect(
      shouldRepairLegacyMediaPoster({
        media_storage_provider: "r2",
        media_storage_key: "owner/posts/source.mp4",
        thumbnail_url: "https://example.invalid/poster.jpg",
        thumbnail_storage_key: null,
      }),
    ).toBe(false);
  });

  it("does not repair rows without a verified R2 source reference", () => {
    expect(
      shouldRepairLegacyMediaPoster({
        media_storage_provider: "supabase",
        media_storage_key: "owner/posts/source.mp4",
        thumbnail_url: null,
        thumbnail_storage_key: null,
      }),
    ).toBe(false);
    expect(
      shouldRepairLegacyMediaPoster({
        media_storage_provider: "r2",
        media_storage_key: null,
        thumbnail_url: null,
        thumbnail_storage_key: null,
      }),
    ).toBe(false);
    expect(shouldRepairLegacyMediaPoster(null)).toBe(false);
  });
});
