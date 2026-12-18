import { describe, expect, it } from "vitest";
import {
  isValidR2PostObjectKey,
  isValidR2ChannelObjectKey,
  isVerifiedR2Upload,
} from "./r2-media-policy";

describe("R2 media object validation and upload verification", () => {
  it("rejects object keys outside the owner's posts folder", () => {
    expect(isValidR2PostObjectKey("owner-1", "owner-1/posts/video.mp4")).toBe(true);
    expect(isValidR2PostObjectKey("owner-1", "owner-2/posts/video.mp4")).toBe(false);
    expect(isValidR2PostObjectKey("owner-1", "owner-1/posts/../secret")).toBe(false);
  });

  it("verifies uploads using the owner-scoped key, content type and file size without custom metadata", () => {
    const expected = { ownerId: "owner-1", contentType: "video/mp4", size: 1024 };
    const validObject = { ContentLength: 1024, ContentType: "video/mp4" };

    expect(isVerifiedR2Upload(expected, validObject)).toBe(true);
    expect(isVerifiedR2Upload(expected, { ...validObject, ContentLength: 100 })).toBe(false);
    expect(isVerifiedR2Upload(expected, { ...validObject, ContentType: "video/webm" })).toBe(false);
    expect(isVerifiedR2Upload(expected, { ContentType: "video/mp4" })).toBe(false);
  });
});

describe("R2 channel media object validation", () => {
  it("accepts only a single owner-scoped channel media object", () => {
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/channels/550e8400-e29b-41d4-a716-446655440000.webm")).toBe(true);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/channels/550e8400-e29b-41d4-a716-446655440001.jpg")).toBe(true);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-2/channels/550e8400-e29b-41d4-a716-446655440000.webm")).toBe(false);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/posts/550e8400-e29b-41d4-a716-446655440000.mp4")).toBe(false);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/channels/../secret.mp4")).toBe(false);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/channels/subdir/secret.mp4")).toBe(false);
    expect(isValidR2ChannelObjectKey("owner-1", "owner-1/channels/script.exe")).toBe(false);
  });
});
