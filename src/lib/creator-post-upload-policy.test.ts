import { describe, expect, it } from "vitest";
import { shouldUseR2ForCreatorPost } from "./creator-post-upload-policy";

describe("shouldUseR2ForCreatorPost", () => {
  it("keeps R2 disabled unless the production R2 integration is explicitly enabled", () => {
    expect(shouldUseR2ForCreatorPost({
      enabled: false,
      mediaCount: 1,
      mediaType: "video/mp4",
      size: 18 * 1024 * 1024,
    })).toBe(false);
  });

  it("uses R2 for a supported single media file when the integration is enabled", () => {
    expect(shouldUseR2ForCreatorPost({
      enabled: true,
      mediaCount: 1,
      mediaType: "video/mp4",
      size: 18 * 1024 * 1024,
    })).toBe(true);
  });

  it("does not route multi-file posts or unsupported formats through R2", () => {
    expect(shouldUseR2ForCreatorPost({
      enabled: true,
      mediaCount: 2,
      mediaType: "video/mp4",
      size: 18 * 1024 * 1024,
    })).toBe(false);
    expect(shouldUseR2ForCreatorPost({
      enabled: true,
      mediaCount: 1,
      mediaType: "application/octet-stream",
      size: 18 * 1024 * 1024,
    })).toBe(false);
  });
});
