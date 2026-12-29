export type AuroraEffect =
  | "none" | "mono" | "sepia" | "blur" | "vivid" | "glow"
  | "vintage" | "cool" | "warm" | "dream";

export type AuroraEffectLayer = {
  id: string;
  kind: "cinematic" | "neon" | "holographic" | "prism" | "glow" | "light-leak" | "chromatic" | "film" | "vignette" | "grain" | "vivid" | "mono" | "sepia" | "blur";
  name: string;
  enabled: boolean;
  opacity: number;
  intensity: number;
};

export type AuroraClip = {
  id: string;
  track: "video" | "adjustment" | "caption" | "audio" | "motion" | "marker";
  title: string;
  start: number;
  duration: number;
  effect?: AuroraEffect;
  effects?: AuroraEffectLayer[];
  brightness?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  [key: string]: unknown;
};

export type AuroraProjectDocument = {
  version: number;
  ratio: "9:16" | "4:5" | "1:1" | "16:9";
  frameRate: 24 | 25 | 30 | 50 | 60;
  clips: AuroraClip[];
  updatedAt?: string;
};

const ratios = new Set<AuroraProjectDocument["ratio"]>(["9:16", "4:5", "1:1", "16:9"]);
const frameRates = new Set<AuroraProjectDocument["frameRate"]>([24, 25, 30, 50, 60]);

const effectFilters: Record<AuroraEffect, string> = {
  none: "",
  mono: "grayscale(1)",
  sepia: "sepia(1)",
  blur: "blur(5px)",
  vivid: "saturate(1.7) contrast(1.08)",
  glow: "brightness(1.12) saturate(1.25) drop-shadow(0 0 12px #67e8f9)",
  vintage: "sepia(.35) contrast(1.12) saturate(.82)",
  cool: "hue-rotate(12deg) saturate(1.12)",
  warm: "sepia(.2) saturate(1.25)",
  dream: "brightness(1.08) saturate(1.2) blur(.4px)",
};

/** Canonical filter string consumed by both CSS preview and Canvas export. */
export function getClipFilter(clip: Partial<AuroraClip> | null | undefined): string {
  const brightness = finiteClamp(clip?.brightness, 0, 4, 1);
  const contrast = finiteClamp(clip?.contrast, 0, 4, 1);
  const saturation = finiteClamp(clip?.saturation, 0, 4, 1);
  const temperature = finiteClamp(clip?.temperature, -100, 100, 0);
  const tint = finiteClamp(clip?.tint, -180, 180, 0);
  const effect = clip?.effect && clip.effect in effectFilters ? effectFilters[clip.effect] : "";
  const layerFilters = (clip?.effects ?? []).filter((layer) => layer.enabled && layer.opacity > 0)
    .map((layer) => {
      const amount = finiteClamp(layer.intensity * layer.opacity, 0, 2, 1);
      switch (layer.kind) {
        case "mono": return `grayscale(${amount})`;
        case "sepia": return `sepia(${amount})`;
        case "blur": return `blur(${5 * amount}px)`;
        case "vivid": return `saturate(${1 + .7 * amount}) contrast(${1 + .08 * amount})`;
        case "cinematic": return `contrast(${1 + .18 * amount}) saturate(${1 - .12 * amount})`;
        case "neon": return `saturate(${1 + .65 * amount}) contrast(${1 + .12 * amount})`;
        case "holographic": return `saturate(${1 + .45 * amount}) hue-rotate(${18 * amount}deg)`;
        case "prism": return `saturate(${1 + .4 * amount}) contrast(${1 + .08 * amount})`;
        case "glow": return `brightness(${1 + .12 * amount}) saturate(${1 + .2 * amount})`;
        case "light-leak": return `brightness(${1 + .16 * amount}) sepia(${.12 * amount})`;
        case "chromatic": return `saturate(${1 + .25 * amount}) hue-rotate(${4 * amount}deg)`;
        case "film": return `contrast(${1 + .08 * amount}) saturate(${1 - .18 * amount}) sepia(${.12 * amount})`;
        case "vignette": return `contrast(${1 + .08 * amount})`;
        case "grain": return `contrast(${1 + .03 * amount})`;
      }
    });
  return [
    `brightness(${brightness})`,
    `contrast(${contrast})`,
    `saturate(${saturation})`,
    `sepia(${Math.max(0, temperature) / 100})`,
    ...(temperature < 0 ? [`hue-rotate(${Math.abs(temperature) * 0.18}deg)`] : []),
    `hue-rotate(${tint}deg)`,
    effect,
    ...layerFilters,
  ].filter(Boolean).join(" ");
}

function finiteClamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

/** Convert duration to a stable number of frames; final frame index is count - 1. */
export function getFrameCount(durationSeconds: number, frameRate: number): number {
  const duration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
  const fps = Number.isFinite(frameRate) ? Math.min(120, Math.max(1, frameRate)) : 30;
  return Math.max(0, Math.ceil(duration * fps - 1e-8));
}

/** Clamp the playhead to the last displayable frame, not the frame after the sequence. */
export function clampPlayhead(time: number, durationSeconds: number, frameRate: number): number {
  const duration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
  const fps = Number.isFinite(frameRate) ? Math.min(120, Math.max(1, frameRate)) : 30;
  if (duration === 0) return 0;
  const lastFrameTime = Math.max(0, getFrameCount(duration, fps) - 1) / fps;
  return Math.min(lastFrameTime, Math.max(0, Number.isFinite(time) ? time : 0));
}

/** Upgrade older drafts to the versioned project document without adding demo media. */
export function normalizeProjectDocument(input: Partial<AuroraProjectDocument> | null | undefined): AuroraProjectDocument {
  const ratio = input?.ratio && ratios.has(input.ratio) ? input.ratio : "9:16";
  const frameRate = input?.frameRate && frameRates.has(input.frameRate) ? input.frameRate : 30;
  const clips = Array.isArray(input?.clips) ? input.clips.filter(isClip).map((clip) => ({
    ...clip,
    start: finiteClamp(clip.start, 0, 24 * 60 * 60, 0),
    duration: finiteClamp(clip.duration, 0.25, 24 * 60 * 60, 0.25),
  })) : [];
  return { version: 2, ratio, frameRate, clips, updatedAt: new Date().toISOString() };
}

function isClip(value: unknown): value is AuroraClip {
  if (!value || typeof value !== "object") return false;
  const clip = value as Partial<AuroraClip>;
  return typeof clip.id === "string" && typeof clip.title === "string"
    && ["video", "adjustment", "caption", "audio", "motion", "marker"].includes(String(clip.track))
    && typeof clip.start === "number" && typeof clip.duration === "number";
}
