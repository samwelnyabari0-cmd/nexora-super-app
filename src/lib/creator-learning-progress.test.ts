import { describe, expect, it } from "vitest";
import {
  mergeCompletedLessonIds,
  mergeProfileSettings,
  normalizeCompletedLessonIds,
} from "./creator-learning-progress";

describe("creator learning progress", () => {
  const validIds = ["identity", "story", "analytics"];

  it("keeps only known, unique lesson IDs from stored values", () => {
    expect(normalizeCompletedLessonIds(["story", "unknown", "story", 4, "identity"], validIds))
      .toEqual(["story", "identity"]);
  });

  it("merges local and account progress without losing either device's completions", () => {
    expect(mergeCompletedLessonIds(["identity", "story"], ["story", "analytics"], validIds))
      .toEqual(["identity", "story", "analytics"]);
  });

  it("preserves unrelated profile settings when updating a progress key", () => {
    expect(mergeProfileSettings({ muted_profiles: ["creator-1"], themeMode: "obsidian" }, "creator_growth_completed", ["identity"]))
      .toEqual({ muted_profiles: ["creator-1"], themeMode: "obsidian", creator_growth_completed: ["identity"] });
  });

  it("handles malformed settings without throwing away the new progress", () => {
    expect(mergeProfileSettings(null, "creator_course_completed", ["identity"]))
      .toEqual({ creator_course_completed: ["identity"] });
  });
});
