import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, normalizePreferences } from "./preferences";

describe("account preference hydration", () => {
  it("restores saved accessibility and experience preferences", () => {
    expect(normalizePreferences({ reduceMotion: true, largeText: true, highContrast: true }))
      .toEqual({ ...DEFAULT_PREFERENCES, reduceMotion: true, largeText: true, highContrast: true });
  });

  it("uses safe defaults for missing or malformed preference values", () => {
    expect(normalizePreferences({ reduceMotion: "yes", largeText: null })).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });
});
