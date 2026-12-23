import { describe, expect, it } from "vitest";
import type { ChronoClip, ChronoTrack } from "./chrono-project";
import { removeChronoClips, splitChronoClipAt } from "./chrono-editing";

const clip: ChronoClip = {
  id: "clip-a", type: "video", src: "blob:test", name: "A", start: 2, duration: 8,
  trim: { start: 1, end: 9 }, filter: "original", speed: 1,
};

describe("Chrono editing operations", () => {
  it("splits a clip at the playhead while preserving source trim continuity", () => {
    const result = splitChronoClipAt(clip, 6, "clip-b");
    expect(result).toEqual([
      { ...clip, duration: 4, trim: { start: 1, end: 5 } },
      { ...clip, id: "clip-b", name: "A · 2", start: 6, duration: 4, trim: { start: 5, end: 9 } },
    ]);
  });

  it("rejects a split at or too close to either edge", () => {
    expect(splitChronoClipAt(clip, 2.05, "clip-b")).toBeNull();
    expect(splitChronoClipAt(clip, 9.95, "clip-b")).toBeNull();
  });

  it("removes every selected clip across tracks without deleting other clips", () => {
    const tracks: ChronoTrack[] = [
      { id: "v", type: "video", name: "VIDEO", order: 0, muted: false, clips: [clip, { ...clip, id: "clip-c" }] },
      { id: "a", type: "audio", name: "AUDIO", order: 1, muted: false, clips: [{ ...clip, id: "clip-d", type: "audio" }] },
    ];
    expect(removeChronoClips(tracks, ["clip-a", "clip-d"]).map(t => t.clips.map(c => c.id)))
      .toEqual([["clip-c"], []]);
  });
});
