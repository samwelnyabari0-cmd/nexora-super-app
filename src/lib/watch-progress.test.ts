import { describe, expect, it } from "vitest";
import { shouldSaveWatchProgress } from "./watch-progress";

describe("watch progress checkpoints", () => {
  it("uses an independent checkpoint for each title", () => {
    const lastSavedAtByTitle = { "long-film": 125 };

    expect(shouldSaveWatchProgress(lastSavedAtByTitle, "short-episode", 12)).toBe(true);
    expect(shouldSaveWatchProgress(lastSavedAtByTitle, "long-film", 130)).toBe(false);
    expect(shouldSaveWatchProgress(lastSavedAtByTitle, "long-film", 135)).toBe(true);
  });

  it("does not persist invalid or non-positive playback positions", () => {
    expect(shouldSaveWatchProgress({}, "film", Number.NaN)).toBe(false);
    expect(shouldSaveWatchProgress({}, "film", Number.POSITIVE_INFINITY)).toBe(false);
    expect(shouldSaveWatchProgress({}, "film", 0)).toBe(false);
  });
});
