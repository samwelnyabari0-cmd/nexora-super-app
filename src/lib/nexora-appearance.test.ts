import { beforeEach, describe, expect, it } from "vitest";
import {
  applyNexoraAppearance,
  DEFAULT_NEXORA_APPEARANCE,
  NEXORA_THEMES,
  readNexoraAppearance,
} from "./nexora-appearance";

describe("NEXORA appearance preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-nx-theme");
    document.documentElement.removeAttribute("data-nx-icons");
    document.documentElement.removeAttribute("data-nx-atmosphere");
  });

  it("provides ten distinct dual-tone palettes", () => {
    expect(NEXORA_THEMES).toHaveLength(10);
    expect(new Set(NEXORA_THEMES.map((theme) => theme.id)).size).toBe(10);
    expect(new Set(NEXORA_THEMES.map((theme) => theme.a)).size).toBe(10);
    expect(new Set(NEXORA_THEMES.map((theme) => theme.b)).size).toBe(10);
  });

  it("falls back safely when stored preferences are invalid", () => {
    window.localStorage.setItem("nexora_appearance", "{broken");
    expect(readNexoraAppearance()).toEqual(DEFAULT_NEXORA_APPEARANCE);
  });

  it("persists theme, icon geometry, custom accents and atmosphere state", () => {
    const preferences = {
      themeId: "copper-teal" as const,
      iconStyle: "tech" as const,
      accentA: "#123456",
      accentB: "#abcdef",
      atmosphereTint: false,
    };
    applyNexoraAppearance(preferences);
    expect(document.documentElement.dataset.nxTheme).toBe("copper-teal");
    expect(document.documentElement.dataset.nxIcons).toBe("tech");
    expect(document.documentElement.dataset.nxAtmosphere).toBe("off");
    expect(document.documentElement.style.getPropertyValue("--nx-a")).toBe("#123456");
    expect(document.documentElement.style.getPropertyValue("--nx-b")).toBe("#abcdef");
    expect(JSON.parse(window.localStorage.getItem("nexora_appearance") || "{}")).toEqual(preferences);
  });

  it("ignores unknown theme and icon identifiers when reading storage", () => {
    window.localStorage.setItem("nexora_appearance", JSON.stringify({
      themeId: "not-a-theme",
      iconStyle: "not-an-icon",
      accentA: "red",
      accentB: "#112233",
      atmosphereTint: true,
    }));
    expect(readNexoraAppearance()).toEqual({
      ...DEFAULT_NEXORA_APPEARANCE,
      accentB: "#112233",
    });
  });
});
