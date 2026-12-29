import { describe, expect, it } from "vitest";
import { getCreateMediaFilterCss, normalizeCreateMediaFilter } from "./create-media-effects";

describe("Create media filter mapping", () => {
  it("normalizes the Instagram filter aliases to the shared export IDs", () => {
    expect(normalizeCreateMediaFilter("original")).toBe("original");
    expect(normalizeCreateMediaFilter("vivid")).toBe("vivid");
    expect(normalizeCreateMediaFilter("unknown-filter")).toBe("original");
  });

  it("uses stable CSS values for each supported filter at the chosen intensity", () => {
    expect(getCreateMediaFilterCss("original", 80)).toBe("none");
    expect(getCreateMediaFilterCss("mono", 80)).toBe("grayscale(0.8)");
    expect(getCreateMediaFilterCss("vivid", 80)).toBe("saturate(1.7000000000000002)");
    expect(getCreateMediaFilterCss("cinema", 80)).toBe("contrast(1.2200000000000002) saturate(1.12)");
    expect(getCreateMediaFilterCss("soft", 80)).toBe("brightness(1.02) saturate(1.0899999999999999)");
  });

  it("clamps filter intensity to the supported 0–100 range", () => {
    expect(getCreateMediaFilterCss("mono", -10)).toBe("grayscale(0)");
    expect(getCreateMediaFilterCss("mono", 120)).toBe("grayscale(1)");
  });
});
