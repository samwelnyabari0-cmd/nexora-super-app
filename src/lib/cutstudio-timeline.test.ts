import { describe, expect, it } from "vitest";
import {
  deleteCutStudioClip,
  duplicateCutStudioClip,
  moveCutStudioClip,
  splitCutStudioClip,
  type CutStudioTimelineClip,
} from "./cutstudio-timeline";

const clips: CutStudioTimelineClip[] = [
  { id: "clip-a", sourceStart: 0, sourceEnd: 10 },
  { id: "clip-b", sourceStart: 10, sourceEnd: 18 },
];
const createId = (() => {
  let next = 0;
  return () => "new-" + ++next;
})();

describe("NEXORA Motion Studio timeline editing", () => {
  it("splits the selected source range into adjacent independent clips", () => {
    expect(splitCutStudioClip(clips, "clip-a", 4, createId)).toEqual([
      { id: "clip-a", sourceStart: 0, sourceEnd: 4 },
      { id: "new-1", sourceStart: 4, sourceEnd: 10 },
      clips[1],
    ]);
  });

  it("duplicates a clip immediately after its source with a fresh identity", () => {
    expect(duplicateCutStudioClip(clips, "clip-a", createId)).toEqual([
      clips[0],
      { ...clips[0], id: "new-2" },
      clips[1],
    ]);
  });

  it("deletes only the selected clip and safely handles a missing id", () => {
    expect(deleteCutStudioClip(clips, "clip-a")).toEqual([clips[1]]);
    expect(deleteCutStudioClip(clips, "missing")).toEqual(clips);
  });

  it("moves a selected clip earlier or later without changing its source range", () => {
    expect(moveCutStudioClip(clips, "clip-b", -1)).toEqual([clips[1], clips[0]]);
    expect(moveCutStudioClip(clips, "clip-a", 1)).toEqual([clips[1], clips[0]]);
  });

  it("keeps the timeline unchanged when a clip cannot move further", () => {
    expect(moveCutStudioClip(clips, "clip-a", -1)).toBe(clips);
    expect(moveCutStudioClip(clips, "clip-b", 1)).toBe(clips);
    expect(moveCutStudioClip(clips, "missing", 1)).toBe(clips);
  });

  it("does not split outside the selected source range", () => {
    expect(splitCutStudioClip(clips, "clip-a", 10, createId)).toEqual(clips);
  });
});
