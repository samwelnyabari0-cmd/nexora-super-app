import { describe, expect, it } from "vitest";
import { getCreatorPreviewSettings } from "./creator-preview-settings";

describe("creator preview settings", () => {
  it("uses lightweight previews on save-data or slow mobile connections", () => {
    expect(getCreatorPreviewSettings({ saveData: true, effectiveType: "4g" })).toEqual({
      videoPreload: "none",
      posterWidth: 480,
      label: "Data saver is on",
    });
    expect(getCreatorPreviewSettings({ saveData: false, effectiveType: "2g" }).posterWidth).toBe(480);
  });

  it("keeps standard preview quality on normal connections", () => {
    expect(getCreatorPreviewSettings({ saveData: false, effectiveType: "4g" })).toEqual({
      videoPreload: "metadata",
      posterWidth: 960,
      label: "Standard preview quality",
    });
  });

  it("uses safe standard defaults when network information is unavailable", () => {
    expect(getCreatorPreviewSettings(undefined)).toEqual({
      videoPreload: "metadata",
      posterWidth: 960,
      label: "Standard preview quality",
    });
  });
});
