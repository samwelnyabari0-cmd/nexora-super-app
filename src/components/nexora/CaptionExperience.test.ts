import { describe, expect, it } from "vitest";
import { getNexoraHashtagCount, isCaptionWithinHashtagLimit, isCaptionWithinLimit, NEXORA_CAPTION_MAX_LENGTH } from "./CaptionExperience";

describe("Nexora caption limit", () => {
  it("accepts captions at the 2,200-character limit", () => {
    expect(isCaptionWithinLimit("a".repeat(NEXORA_CAPTION_MAX_LENGTH))).toBe(true);
  });

  it("rejects captions longer than the platform-compatible limit", () => {
    expect(isCaptionWithinLimit("a".repeat(NEXORA_CAPTION_MAX_LENGTH + 1))).toBe(false);
  });

  it("allows up to five hashtags", () => {
    expect(getNexoraHashtagCount("#one #two #three #four #five")).toBe(5);
    expect(isCaptionWithinHashtagLimit("#one #two #three #four #five")).toBe(true);
  });

  it("rejects a sixth hashtag", () => {
    expect(getNexoraHashtagCount("#one #two #three #four #five #six")).toBe(6);
    expect(isCaptionWithinHashtagLimit("#one #two #three #four #five #six")).toBe(false);
  });
});
