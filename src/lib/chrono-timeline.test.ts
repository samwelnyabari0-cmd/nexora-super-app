import { describe, expect, it } from "vitest";
import type { ChronoClip, ChronoTrack } from "./chrono-project";
import {
  clampChronoFrame,
  getChronoClipKeyframeMarkers,
  getChronoKeyframeTimelineFrame,
  chronoFrameToSeconds,
  chronoSecondsToFrame,
  getChronoTimelineEndFrame,
} from "./chrono-timeline";

function track(type: ChronoTrack["type"], clips: ChronoClip[]): ChronoTrack {
  return { id: type, type, name: type, order: 0, muted: false, clips };
}
function clip(id: string, type: ChronoClip["type"], start: number, duration: number): ChronoClip {
  return {
    id, type, src: "", start, duration, trim: { start: 0, end: duration },
    filter: "original", opacity: 1,
  };
}

describe("Chrono frame-accurate timeline", () => {
  it("round-trips timeline positions on integer frame boundaries", () => {
    expect(chronoSecondsToFrame(1.25, 30)).toBe(38);
    expect(chronoFrameToSeconds(38, 30)).toBeCloseTo(38 / 30);
  });

  it("ends playback at the final visual clip, not longer audio or captions", () => {
    const tracks = [
      track("video", [clip("v1", "video", 0, 12.25), clip("v2", "video", 12.25, 4.5)]),
      track("audio", [clip("a1", "audio", 0, 60)]),
      track("text", [clip("t1", "text", 2, 40)]),
    ];
    expect(getChronoTimelineEndFrame(tracks, 30)).toBe(503);
  });

  it("uses audio as the boundary for audio-only projects", () => {
    expect(getChronoTimelineEndFrame([
      track("audio", [clip("a1", "audio", 1, 18)]),
      track("text", [clip("t1", "text", 0, 4)]),
    ], 24)).toBe(456);
  });

  it("clamps scrubbing to the exact sequence end", () => {
    expect(clampChronoFrame(999, 165)).toBe(165);
    expect(clampChronoFrame(-3, 165)).toBe(0);
  });

  it("returns zero for an empty project", () => {
    expect(getChronoTimelineEndFrame([], 30)).toBe(0);
  });

  it("converts clip-local keyframe times to clamped absolute timeline frames", () => {
    expect(getChronoKeyframeTimelineFrame(8.5, 1.25, 30, 600)).toBe(293);
    expect(getChronoKeyframeTimelineFrame(19, 2, 30, 600)).toBe(600);
    expect(getChronoKeyframeTimelineFrame(Number.NaN, Number.NaN, 30, 600)).toBe(0);
  });

  it("groups clip and effect keyframes into sorted timeline markers", () => {
    const markers = getChronoClipKeyframeMarkers({
      duration: 5,
      keyframes: [
        { time: 2, property: "opacity", value: 0.5 },
        { time: 1, property: "scale", value: 1.2 },
        { time: 2, property: "x", value: 12 },
        { time: 8, property: "y", value: 4 },
      ],
      effectLayers: [
        { id: "fx-1", kind: "blur", enabled: true, intensity: 0.5, keyframes: [{ time: 2, intensity: 0.8 }] },
        { id: "fx-2", kind: "sepia", enabled: true, intensity: 0.2, keyframes: [{ time: 4, intensity: 0.6 }] },
      ],
    });

    expect(markers).toEqual([
      { time: 1, properties: ["scale"] },
      { time: 2, properties: ["opacity", "x", "effect intensity"] },
      { time: 4, properties: ["effect intensity"] },
    ]);
  });

  it("ignores non-finite and out-of-range keyframe times", () => {
    expect(getChronoClipKeyframeMarkers({
      duration: 3,
      keyframes: [
        { time: -1, property: "x", value: 0 },
        { time: Number.NaN, property: "y", value: 0 },
        { time: 3, property: "opacity", value: 1 },
        { time: 4, property: "scale", value: 1 },
      ],
    })).toEqual([{ time: 3, properties: ["opacity"] }]);
  });
});