import { describe, expect, it } from "vitest";
import { getSplitPartAt, getSplitSegments } from "./cutStudioTimeline";

describe("Cut Studio split segments", () => {
  it("creates two contiguous, non-overlapping segments at the cut point", () => {
    expect(getSplitSegments(6, 2.5)).toEqual([
      { part: 0, start: 0, end: 2.5 },
      { part: 1, start: 2.5, end: 6 },
    ]);
  });

  it("selects the second independently editable segment at the cut boundary", () => {
    expect(getSplitPartAt(2.49, 2.5)).toBe(0);
    expect(getSplitPartAt(2.5, 2.5)).toBe(1);
    expect(getSplitPartAt(5, null)).toBe(0);
  });

  it("keeps a minimum visible duration for each segment", () => {
    expect(getSplitSegments(6, 0)).toEqual([
      { part: 0, start: 0, end: 0.1 },
      { part: 1, start: 0.1, end: 6 },
    ]);
  });
});
