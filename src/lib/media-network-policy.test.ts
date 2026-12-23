import { describe, expect, it } from "vitest";
import { shouldSkipBackgroundMediaPrefetch } from "./media-network-policy";

describe("shouldSkipBackgroundMediaPrefetch", () => {
  it("skips background downloads when Data Saver is enabled", () => {
    expect(shouldSkipBackgroundMediaPrefetch({ saveData: true })).toBe(true);
  });

  it("skips background downloads on cellular even when effective type is fast", () => {
    expect(shouldSkipBackgroundMediaPrefetch({ type: "cellular", effectiveType: "4g" })).toBe(true);
  });

  it.each(["slow-2g", "2g", "3g"])(
    "skips background downloads on %s",
    (effectiveType) => {
      expect(shouldSkipBackgroundMediaPrefetch({ effectiveType })).toBe(true);
    },
  );

  it("allows background downloads on an unconstrained Wi-Fi connection", () => {
    expect(
      shouldSkipBackgroundMediaPrefetch({
        type: "wifi",
        effectiveType: "4g",
        saveData: false,
      }),
    ).toBe(false);
  });

  it("safely allows downloads when network information is unavailable", () => {
    expect(shouldSkipBackgroundMediaPrefetch(undefined)).toBe(false);
  });
});
