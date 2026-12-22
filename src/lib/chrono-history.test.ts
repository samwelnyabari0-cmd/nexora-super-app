import { describe, expect, it } from "vitest";
import { createChronoProject } from "./chrono-project";
import {
  createChronoHistory,
  getChronoAnimatedValue,
  pushChronoHistory,
  redoChronoHistory,
  undoChronoHistory,
} from "./chrono-history";

describe("Chrono undo and redo history", () => {
  it("bounds snapshots and clears redo after a new edit", () => {
    const initial = createChronoProject({ id: "p", ownerId: "u", now: 1 });
    const history = pushChronoHistory(createChronoHistory(), initial, 2);
    const next = { ...initial, title: "Second" };
    const bounded = pushChronoHistory(history, next, 1);
    expect(bounded.past).toHaveLength(1);
    expect(bounded.future).toEqual([]);
  });

  it("undoes and redoes project snapshots", () => {
    const first = createChronoProject({ id: "p", ownerId: "u", now: 1 });
    const second = { ...first, title: "Second", updatedAt: 2 };
    const history = pushChronoHistory(createChronoHistory(), first);
    const undone = undoChronoHistory(history, second);
    expect(undone?.project).toEqual(first);
    const redone = undone && redoChronoHistory(undone.history, first);
    expect(redone?.project).toEqual(second);
  });

  it("interpolates opacity and scale keyframes at the playhead", () => {
    const keyframes = [
      { time: 0, property: "opacity" as const, value: 0 },
      { time: 4, property: "opacity" as const, value: 1 },
    ];
    expect(getChronoAnimatedValue(keyframes, "opacity", 2, 1)).toBe(0.5);
    expect(getChronoAnimatedValue(keyframes, "scale", 2, 1)).toBe(1);
  });
});
