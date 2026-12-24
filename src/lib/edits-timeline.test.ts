import { describe, expect, it } from "vitest";
import { alignClipsToBeats, getTimelineDuration } from "./edits-timeline";

describe("getTimelineDuration", () => {
  it("ends at the furthest clip edge instead of a fixed 30-second loop", () => {
    expect(getTimelineDuration([
      { start: 0, duration: 8 },
      { start: 8, duration: 12.5 },
      { start: 3, duration: 2 },
    ])).toBe(20.5);
  });

  it("keeps an empty project at the supplied minimum duration", () => {
    expect(getTimelineDuration([], 1)).toBe(1);
  });
});

describe("alignClipsToBeats", () => {
  it("uses a beat at or after the previous clip end, never an earlier beat", () => {
    const aligned = alignClipsToBeats(
      [{ start: 0, duration: 2 }, { start: 2, duration: 2 }, { start: 4, duration: 1 }],
      [0.5, 1.5, 2.5, 3.5, 4.5, 5.5],
      6,
    );

    expect(aligned).toEqual([0.5, 2.5, 4.5]);
    expect(aligned[1]).toBeGreaterThanOrEqual(aligned[0] + 2);
    expect(aligned[2]).toBeGreaterThanOrEqual(aligned[1] + 2);
  });

  it("keeps clips in order and within the sequence when no later beat fits", () => {
    const aligned = alignClipsToBeats(
      [{ start: 0, duration: 3 }, { start: 3, duration: 3 }],
      [0.5, 1.5, 2.5, 3.5],
      6,
    );

    expect(aligned).toEqual([0.5, 3.5]);
    expect(aligned[1] + 3).toBeLessThanOrEqual(6);
  });

  it("does not move a clip beyond the available sequence end", () => {
    expect(alignClipsToBeats([{ start: 0, duration: 4 }], [1, 2, 3], 4)).toEqual([0]);
  });
});
