import { describe, expect, it } from "vitest";
import { shouldRestoreOfflineDraftOnReconnect } from "./offline-publish";

describe("shouldRestoreOfflineDraftOnReconnect", () => {
  it("restores a queued composition when connectivity returns without publishing it", () => {
    expect(shouldRestoreOfflineDraftOnReconnect(true, true)).toBe(true);
  });

  it("does not restore while offline or for an ordinary saved draft", () => {
    expect(shouldRestoreOfflineDraftOnReconnect(false, true)).toBe(false);
    expect(shouldRestoreOfflineDraftOnReconnect(true, false)).toBe(false);
    expect(shouldRestoreOfflineDraftOnReconnect(true, undefined)).toBe(false);
  });
});
