import { describe, expect, it } from "vitest";
import { isCaptionWithinLimit, NEXORA_CAPTION_MAX_LENGTH } from "./CaptionExperience";

describe("Nexora caption limit", () => {
  it("accepts captions at the 2,200-character limit", () => {
    expect(isCaptionWithinLimit("a".repeat(NEXORA_CAPTION_MAX_LENGTH))).toBe(true);
  });

  it("rejects captions longer than the platform-compatible limit", () => {
    expect(isCaptionWithinLimit("a".repeat(NEXORA_CAPTION_MAX_LENGTH + 1))).toBe(false);
  });
});
