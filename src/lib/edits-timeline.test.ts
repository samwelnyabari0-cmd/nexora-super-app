import { describe, expect, it } from "vitest";
import { getTimelineDuration } from "./edits-timeline";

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
