import { describe, expect, it } from "vitest";
import {
  clampPlayhead,
  getClipFilter,
  getFrameCount,
  normalizeProjectDocument,
  type AuroraProjectDocument,
} from "./aurora-edit-engine";

describe("Aurora edit engine", () => {
  it("uses one effect filter definition for preview and export", () => {
    expect(getClipFilter({ effect: "vivid", brightness: 1.2, contrast: 1.1, saturation: 1.4, temperature: 12, tint: -4 }))
      .toBe("brightness(1.2) contrast(1.1) saturate(1.4) sepia(0.12) hue-rotate(-4deg) saturate(1.7) contrast(1.08)");
  });

  it("keeps frame counts exact and clamps playback to the final visual frame", () => {
    expect(getFrameCount(10.01, 30)).toBe(301);
    expect(clampPlayhead(12, 10.01, 30)).toBe(10);
    expect(clampPlayhead(-2, 10.01, 30)).toBe(0);
  });

  it("normalizes persisted projects without inventing starter clips", () => {
    const project = normalizeProjectDocument({ version: 1, ratio: "16:9", clips: [] });
    expect(project.ratio).toBe("16:9");
    expect(project.clips).toEqual([]);
    expect(project.version).toBe(2);
  });

  it("repairs invalid clip timing and preserves valid effect settings", () => {
    const input = {
      version: 1, ratio: "9:16",
      clips: [{ id: "a", track: "video", title: "A", start: -3, duration: 0, effect: "glow", brightness: 1.3 }],
    } as unknown as AuroraProjectDocument;
    const result = normalizeProjectDocument(input);
    expect(result.clips[0]).toMatchObject({ start: 0, duration: 0.25, effect: "glow", brightness: 1.3 });
  });
});
