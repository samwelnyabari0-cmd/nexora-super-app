export const NEXORA_THEMES = [
  { id: "violet-pink", name: "Violet / Pink", a: "#8b5cf6", b: "#ec4899", bg: "#070812", surface: "#111329", elev: "#1a1938", vibe: "Signature flagship" },
  { id: "cyan-blue", name: "Cyan / Blue", a: "#22d3ee", b: "#3b82f6", bg: "#040b14", surface: "#09182b", elev: "#0f243d", vibe: "Feeds, sports and live rooms" },
  { id: "emerald-cyan", name: "Emerald / Cyan", a: "#10b981", b: "#06b6d4", bg: "#030d0b", surface: "#081e1a", elev: "#0e2d27", vibe: "Reading, study and audio" },
  { id: "solar-amber", name: "Solar / Amber", a: "#f59e0b", b: "#fb7185", bg: "#0e0805", surface: "#21140c", elev: "#311d11", vibe: "Highlights and creator vaults" },
  { id: "crimson-volt", name: "Crimson / Volt", a: "#f43f5e", b: "#a3e635", bg: "#0c0508", surface: "#210b14", elev: "#32111f", vibe: "Reels, alerts and comedy" },
  { id: "glacier-indigo", name: "Glacier / Indigo", a: "#67e8f9", b: "#6366f1", bg: "#050816", surface: "#0d1530", elev: "#162247", vibe: "Academic and document work" },
  { id: "uv-lime", name: "Ultraviolet / Lime", a: "#a855f7", b: "#84cc16", bg: "#080512", surface: "#170f29", elev: "#24183d", vibe: "Experimental edits and remixes" },
  { id: "copper-teal", name: "Copper / Teal", a: "#ea580c", b: "#14b8a6", bg: "#0c0806", surface: "#201511", elev: "#302019", vibe: "Editorial and studio mix" },
  { id: "magenta-ice", name: "Magenta / Ice", a: "#e879f9", b: "#bae6fd", bg: "#0c0614", surface: "#201030", elev: "#311947", vibe: "Stories and creator profiles" },
  { id: "obsidian-mono", name: "Obsidian / Mono", a: "#e2e8f0", b: "#64748b", bg: "#050507", surface: "#111217", elev: "#1b1d24", vibe: "Cinema and focus" },
] as const;

export type NexoraThemeId = (typeof NEXORA_THEMES)[number]["id"];
export type NexoraIconStyle = "line" | "solid" | "tech" | "pill";
export type NexoraAppearance = {
  themeId: NexoraThemeId;
  iconStyle: NexoraIconStyle;
  accentA: string;
  accentB: string;
  atmosphereTint: boolean;
};

export const NEXORA_APPEARANCE_KEY = "nexora_appearance";
export const DEFAULT_NEXORA_APPEARANCE: NexoraAppearance = {
  themeId: "violet-pink",
  iconStyle: "line",
  accentA: "",
  accentB: "",
  atmosphereTint: true,
};

const isHex = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

export function readNexoraAppearance(): NexoraAppearance {
  const fallback = DEFAULT_NEXORA_APPEARANCE;
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(NEXORA_APPEARANCE_KEY);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Partial<NexoraAppearance>;
    return {
      themeId: NEXORA_THEMES.some((theme) => theme.id === value.themeId) ? value.themeId as NexoraThemeId : fallback.themeId,
      iconStyle: ["line", "solid", "tech", "pill"].includes(String(value.iconStyle)) ? value.iconStyle as NexoraIconStyle : fallback.iconStyle,
      accentA: isHex(value.accentA) ? value.accentA : "",
      accentB: isHex(value.accentB) ? value.accentB : "",
      atmosphereTint: typeof value.atmosphereTint === "boolean" ? value.atmosphereTint : fallback.atmosphereTint,
    };
  } catch {
    return fallback;
  }
}

export function applyNexoraAppearance(appearance: NexoraAppearance, persist = true): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = NEXORA_THEMES.find((item) => item.id === appearance.themeId) ?? NEXORA_THEMES[0];
  root.dataset.nxTheme = theme.id;
  root.dataset.nxIcons = appearance.iconStyle;
  root.dataset.nxAtmosphere = appearance.atmosphereTint ? "on" : "off";
  root.style.setProperty("--nx-a", appearance.accentA || theme.a);
  root.style.setProperty("--nx-b", appearance.accentB || theme.b);
  root.style.setProperty("--nx-border", "color-mix(in srgb, var(--nx-a) 42%, transparent)");
  root.style.setProperty("--nx-glow-a", "color-mix(in srgb, var(--nx-a) 38%, transparent)");
  root.style.setProperty("--nx-glow-b", "color-mix(in srgb, var(--nx-b) 30%, transparent)");
  root.style.setProperty("--nx-grid", "color-mix(in srgb, var(--nx-a) 16%, transparent)");
  root.style.setProperty("--nx-wash", "color-mix(in srgb, var(--nx-a) 12%, transparent)");
  if (persist) {
    try {
      window.localStorage.setItem(NEXORA_APPEARANCE_KEY, JSON.stringify(appearance));
    } catch {
      // Private browsing or storage restrictions should not break the app.
    }
  }
  window.dispatchEvent(new CustomEvent("nexora:appearance-change", { detail: appearance }));
}

export function getDefaultAccentPair(themeId: NexoraThemeId): [string, string] {
  const theme = NEXORA_THEMES.find((item) => item.id === themeId) ?? NEXORA_THEMES[0];
  return [theme.a, theme.b];
}
