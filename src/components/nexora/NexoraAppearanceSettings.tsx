import { useEffect, useState } from "react";
import { Check, Palette, RotateCcw, Sparkles } from "lucide-react";
import { Panel } from "@/components/nexora/ui";
import {
  applyNexoraAppearance,
  DEFAULT_NEXORA_APPEARANCE,
  getDefaultAccentPair,
  NEXORA_THEMES,
  readNexoraAppearance,
  type NexoraAppearance,
  type NexoraIconStyle,
} from "@/lib/nexora-appearance";

const iconStyles: { id: NexoraIconStyle; label: string; detail: string }[] = [
  { id: "line", label: "Line", detail: "Pulse Line" },
  { id: "solid", label: "Solid", detail: "Solid Core" },
  { id: "tech", label: "Tech", detail: "Reticle Tech" },
  { id: "pill", label: "Pill", detail: "Soft Pill" },
];

export function NexoraAppearanceSettings() {
  const [appearance, setAppearance] = useState<NexoraAppearance>(DEFAULT_NEXORA_APPEARANCE);

  useEffect(() => {
    setAppearance(readNexoraAppearance());
  }, []);

  const update = (next: NexoraAppearance) => {
    setAppearance(next);
    applyNexoraAppearance(next);
  };

  const selectTheme = (themeId: NexoraAppearance["themeId"]) => {
    const [accentA, accentB] = getDefaultAccentPair(themeId);
    update({ ...appearance, themeId, accentA: "", accentB: "" });
    // Theme selection resets custom accents to the selected palette's two signature colors.
    void accentA;
    void accentB;
  };

  return (
    <Panel className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Palette className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h2 className="font-semibold">Appearance studio</h2>
          <p className="text-xs text-muted-foreground">Shape the atmosphere, icon geometry and accent colors across NEXORA.</p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Screen atmosphere</h3>
          <span className="text-[11px] text-muted-foreground">10 dual-tone palettes</span>
        </div>
        <div className="grid grid-cols-5 gap-2" role="group" aria-label="NEXORA color themes">
          {NEXORA_THEMES.map((theme) => {
            const active = appearance.themeId === theme.id;
            return (
              <button key={theme.id} type="button" aria-label={theme.name} aria-pressed={active}
                onClick={() => selectTheme(theme.id)}
                className={`relative flex h-12 min-w-0 items-center justify-center overflow-hidden rounded-xl border transition ${active ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "border-border hover:border-foreground/50"}`}
                style={{ background: `linear-gradient(135deg, ${theme.a}, ${theme.b})` }}>
                <span className="text-sm font-black text-black/75 drop-shadow-sm">{theme.name.charAt(0)}</span>
                {active && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-black/65 text-white"><Check className="h-3 w-3" /></span>}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">{NEXORA_THEMES.find((theme) => theme.id === appearance.themeId)?.name} · {NEXORA_THEMES.find((theme) => theme.id === appearance.themeId)?.vibe}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Icon geometry</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Icon style">
          {iconStyles.map((style) => (
            <button key={style.id} type="button" aria-pressed={appearance.iconStyle === style.id}
              onClick={() => update({ ...appearance, iconStyle: style.id })}
              className={`rounded-xl border px-2 py-2.5 text-left ${appearance.iconStyle === style.id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-muted"}`}>
              <span className="block text-sm font-semibold">{style.label}</span>
              <span className="mt-0.5 block text-[10px]">{style.detail}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 rounded-2xl border border-border/80 p-3">
        <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Live preview</h3></div>
        <div className="flex flex-wrap gap-2">
          {["Resonate", "Amplify", "Vault"].map((label, index) => (
            <span key={label} className="nx-appearance-preview-pill rounded-full px-3 py-2 text-xs font-semibold"
              style={{ background: index === 1 ? "linear-gradient(135deg,var(--nx-a),var(--nx-b))" : "color-mix(in srgb,var(--nx-a) 14%,transparent)", border: "1px solid var(--nx-border)", color: index === 1 ? "#080812" : "var(--foreground)" }}>{label}</span>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold">Custom accent colors</h3>
          <p className="text-xs text-muted-foreground">Override either palette color. Reset to restore the selected theme.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center gap-2 rounded-xl border p-2 text-xs">
            <input aria-label="Primary accent color" type="color" value={appearance.accentA || NEXORA_THEMES.find((theme) => theme.id === appearance.themeId)!.a}
              onChange={(event) => update({ ...appearance, accentA: event.target.value })} className="h-9 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0" />
            <span>Primary accent</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border p-2 text-xs">
            <input aria-label="Secondary accent color" type="color" value={appearance.accentB || NEXORA_THEMES.find((theme) => theme.id === appearance.themeId)!.b}
              onChange={(event) => update({ ...appearance, accentB: event.target.value })} className="h-9 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0" />
            <span>Secondary accent</span>
          </label>
        </div>
        <button type="button" onClick={() => update({ ...appearance, accentA: "", accentB: "" })}
          className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" /> Reset accent colors</button>
      </div>

      <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
        <span><span className="block text-sm font-semibold">Media atmosphere tint</span><span className="block text-xs text-muted-foreground">Adds a subtle theme wash over media frames.</span></span>
        <input type="checkbox" checked={appearance.atmosphereTint} onChange={(event) => update({ ...appearance, atmosphereTint: event.target.checked })} className="h-5 w-5 accent-[var(--nx-a)]" />
      </label>
    </Panel>
  );
}
