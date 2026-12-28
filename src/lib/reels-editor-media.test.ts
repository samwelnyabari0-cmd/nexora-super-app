import { describe, expect, it } from "vitest";
import {
  getReelsAudioSchedule,
  getReelsExportDimensions,
  getReelsFrameOpacity,
  getReelsFinalFrameTime,
  getReelsCropAt,
  getReelsPreviewOpacity,
  getReelsMimeType,
  getReelsRatioValue,
  getReelsVideoFilter,
  type ReelsAudioTiming,
} from "./reels-editor-media";

const audioTrack: ReelsAudioTiming = {
  offset: 4,
  trimStart: 1,
  trimEnd: 6,
  gain: 0.75,
  fadeIn: 0.5,
  fadeOut: 1,
  muted: false,
};

describe("Reels editor media helpers", () => {
  it("supports social crop ratios and resolves source ratio from media dimensions", () => {
    expect(getReelsRatioValue("9:16")).toBeCloseTo(9 / 16);
    expect(getReelsRatioValue("4:5")).toBeCloseTo(4 / 5);
    expect(getReelsRatioValue("source", 1920, 1080)).toBeCloseTo(16 / 9);
  });

  it("keeps the audio offset and trim window aligned to the video export range", () => {
    expect(getReelsAudioSchedule(audioTrack, 2, 12)).toMatchObject({
      startDelay: 3,
      bufferOffset: 1,
      duration: 5,
      gain: 0.75,
      fadeInDuration: 0.5,
      fadeOutStart: 4,
      fadeOutDuration: 1,
    });
    expect(getReelsAudioSchedule(audioTrack, 6, 10)).toMatchObject({
      startDelay: 0,
      bufferOffset: 2,
      duration: 4,
      fadeInDuration: 0,
      fadeOutStart: 3,
      fadeOutDuration: 1,
    });
    expect(getReelsAudioSchedule(audioTrack, 10, 12)).toBeNull();
  });

  it("starts a trimmed audio track at its current fade-out gain without jumping back to full volume", () => {
    expect(getReelsAudioSchedule({
      ...audioTrack,
      offset: 0,
      trimStart: 0,
      trimEnd: 6,
      fadeIn: 0,
      fadeOut: 2,
      gain: 1,
    }, 5, 6)).toMatchObject({
      startDelay: 0,
      bufferOffset: 5,
      duration: 1,
      initialGain: 0.5,
      fadeOutStart: 0,
      fadeOutDuration: 1,
    });
  });

  it("shortens overlapping fades proportionally so the envelope stays chronological", () => {
    expect(getReelsAudioSchedule({
      ...audioTrack,
      offset: 0,
      trimStart: 0,
      trimEnd: 1,
      fadeIn: 1,
      fadeOut: 1,
      gain: 1,
    }, 0, 1)).toMatchObject({
      fadeInDuration: 0.5,
      fadeOutStart: 0.5,
      fadeOutDuration: 0.5,
    });
  });

  it("silences muted layers and clamps invalid gain values", () => {
    expect(getReelsAudioSchedule({ ...audioTrack, muted: true }, 2, 9)?.gain).toBe(0);
    expect(getReelsAudioSchedule({ ...audioTrack, gain: 8 }, 2, 9)?.gain).toBe(2);
  });

  it("clamps playback and export to the last real frame before the out point", () => {
    expect(getReelsFinalFrameTime(0, 8, 24)).toBeCloseTo(8 - 1 / 24);
    expect(getReelsFinalFrameTime(2, 2.01, 30)).toBe(2);
    expect(getReelsFinalFrameTime(2, 8, 0)).toBeCloseTo(8 - 1);
  });

  it("interpolates animated crop framing and clamps crop bounds", () => {
    const keys = [
      { time: 0, x: 50, y: 50, zoom: 100 },
      { time: 4, x: 80, y: 20, zoom: 200 },
    ];
    expect(getReelsCropAt(2, keys, { x: 50, y: 50, zoom: 100 })).toEqual({
      x: 65, y: 35, zoom: 150,
    });
    expect(getReelsCropAt(1, keys, { x: 50, y: 50, zoom: 100 })).toMatchObject({
      x: 54.6875, y: 45.3125, zoom: 115.625,
    });
    expect(getReelsCropAt(0, [], { x: 140, y: -10, zoom: 350 })).toEqual({
      x: 100, y: 0, zoom: 300,
    });
  });

  it("calculates clip fade transitions at the start and end of the selected range", () => {
    expect(getReelsFrameOpacity(0, 0, 8, "fade", 2)).toBe(0);
    expect(getReelsFrameOpacity(1, 0, 8, "fade", 2)).toBeCloseTo(0.5);
    expect(getReelsFrameOpacity(4, 0, 8, "fade", 2)).toBe(1);
    expect(getReelsFrameOpacity(7, 0, 8, "fade", 2)).toBeCloseTo(0.5);
    expect(getReelsFrameOpacity(4, 0, 8, "none", 2)).toBe(1);
  });

  it("keeps the first frame visible while paused but preserves the fade during playback", () => {
    expect(getReelsPreviewOpacity(0, 0, 8, "fade", 2, false)).toBe(1);
    expect(getReelsPreviewOpacity(0, 0, 8, "fade", 2, true)).toBe(0);
    expect(getReelsPreviewOpacity(1, 0, 8, "fade", 2, false)).toBeCloseTo(0.5);
    expect(getReelsPreviewOpacity(4, 0, 8, "fade", 2, false)).toBe(1);
  });

  it("limits the exported frame size without changing its crop ratio", () => {
    expect(getReelsExportDimensions(9 / 16, 720)).toEqual({ width: 406, height: 720 });
    expect(getReelsExportDimensions(16 / 9, 720)).toEqual({ width: 720, height: 406 });
  });

  it("applies effect presets and manual colour controls to the same export filter", () => {
    const vivid = getReelsVideoFilter("vivid", {
      brightness: 120,
      contrast: 110,
      saturation: 80,
      blur: 2,
    });
    expect(vivid).toContain("brightness(1.248)");
    expect(vivid).toContain("contrast(1.276)");
    expect(vivid).toContain("saturate(1.024)");
    expect(vivid).toContain("blur(2.0px)");
    expect(getReelsVideoFilter("mono", {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      blur: 0,
    })).toContain("grayscale(1.000)");
  });

  it("selects the first recorder format supported by the active browser", () => {
    expect(getReelsMimeType((type) => type === "video/mp4")).toBe("video/mp4");
    expect(getReelsMimeType((type) => type === "video/webm;codecs=vp8")).toBe("video/webm;codecs=vp8");
    expect(getReelsMimeType(() => false)).toBeNull();
  });
});
