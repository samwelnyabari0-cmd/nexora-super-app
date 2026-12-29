import type { ChronoClip } from "./chrono-project";
import { getChronoAnimatedValue } from "./chrono-history";

export type ChronoRenderState = {
  opacity: number;
  scale: number;
  rotation: number;
  x: number;
  y: number;
  filter: string;
};

function getChronoEffectIntensity(layer: NonNullable<ChronoClip["effectLayers"]>[number], localTime: number): number {
  const clamp = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const frames = [...(layer.keyframes ?? [])].sort((a, b) => a.time - b.time);
  if (!frames.length) return clamp(layer.intensity);
  if (localTime <= frames[0].time) return clamp(frames[0].intensity);
  if (localTime >= frames[frames.length - 1].time) return clamp(frames[frames.length - 1].intensity);
  const rightIndex = frames.findIndex((frame) => frame.time >= localTime);
  const left = frames[rightIndex - 1];
  const right = frames[rightIndex];
  const progress = (localTime - left.time) / Math.max(0.0001, right.time - left.time);
  return clamp(left.intensity + (right.intensity - left.intensity) * progress);
}

export function getChronoEffectLayerMask(
  layer: NonNullable<ChronoClip["effectLayers"]>[number],
  clipMask?: ChronoClip["mask"],
) {
  return layer.mask ?? clipMask;
}

export function getChronoPreviewEffectLayers(clip: ChronoClip, localTime = 0) {
  return (clip.effectLayers ?? [])
    .filter((layer) => layer.enabled)
    .map((layer) => ({
      id: layer.id,
      filter: getChronoEffectLayerFilter(layer, localTime),
      mask: getChronoEffectLayerMask(layer, clip.mask),
      opacity: Math.max(0, Math.min(1, layer.opacity ?? 1)),
      blendMode: layer.blendMode ?? "source-over",
    }))
    .filter((layer) => layer.filter !== "none");
}

export function getChronoEffectLayerFilter(
  layer: NonNullable<ChronoClip["effectLayers"]>[number],
  localTime = 0,
): string {
  const amount = getChronoEffectIntensity(layer, localTime);
  if (!layer.enabled || amount <= 0) return "none";
  switch (layer.kind) {
    case "blur": return "blur(" + Math.round(amount * 12 * 100) / 100 + "px)";
    case "glow": return "drop-shadow(0 0 " + Math.round(amount * 16) + "px rgba(34,211,238," + amount + "))";
    case "grayscale": return "grayscale(" + amount + ")";
    case "sepia": return "sepia(" + amount + ")";
    case "brightness": return "brightness(" + (1 + amount * 0.5) + ")";
    case "contrast": return "contrast(" + (1 + amount * 0.5) + ")";
    case "saturate": return "saturate(" + (1 + amount * 2) + ")";
  }
}

export function getChronoClipFilter(clip: ChronoClip, localTime = 0): string {
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const intensity = clamp(clip.filterIntensity ?? 1, 0, 1);
  const base =
    clip.filter === "vivid"
      ? "saturate(" + (1 + 0.6 * intensity) + ") contrast(" + (1 + 0.2 * intensity) + ")"
      : clip.filter === "cinema" || clip.filter === "cinematic"
        ? "contrast(" + (1 + 0.18 * intensity) + ") saturate(1.08) sepia(" + 0.12 * intensity + ")"
        : clip.filter === "mono"
          ? "grayscale(" + intensity + ") contrast(" + (1 + 0.15 * intensity) + ")"
          : clip.filter === "soft"
            ? "brightness(" + (1 + 0.08 * intensity) + ") contrast(" + (1 - 0.1 * intensity) + ")"
            : clip.filter === "warm"
              ? "sepia(" + 0.28 * intensity + ") saturate(" + (1 + 0.12 * intensity) + ")"
              : clip.filter === "cool"
                ? "saturate(" + (1 - 0.12 * intensity) + ") contrast(" + (1 + 0.06 * intensity) + ") brightness(1.03)"
                : "";
  const adjustments = clip.adjustments;
  // Older Chrono builds stored these three controls on a -100..100 scale
  // with 0 as neutral. Convert those values before building CSS filters.
  const factor = (value: number | undefined) => {
    if (value === undefined || value === 0) return 1;
    const normalized = value < 0 || value > 2 ? (value + 100) / 100 : value;
    return clamp(normalized, 0.05, 2);
  };
  const brightness = factor(adjustments?.brightness);
  const contrast = factor(adjustments?.contrast);
  const saturation = factor(adjustments?.saturation);
  const temperature = clamp(adjustments?.temperature ?? 0, -1, 1);
  const tint = clamp(adjustments?.tint ?? 0, -60, 60);
  const extra = adjustments
    ? [
        "brightness(" + brightness + ")",
        "contrast(" + contrast + ")",
        "saturate(" + saturation + ")",
        temperature > 0 ? "sepia(" + temperature * 0.28 + ")" : "",
        temperature < 0 ? "hue-rotate(" + temperature * 8 + "deg) saturate(1.04)" : "",
        tint ? "hue-rotate(" + tint + "deg)" : "",
      ].filter(Boolean).join(" ")
    : "";
  const effects = [
    clip.effects?.includes("blur") ? "blur(2px)" : "",
    clip.effects?.includes("glow") ? "drop-shadow(0 0 8px rgba(34,211,238,0.75))" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const effectStack = (clip.effectLayers ?? [])
    .map((layer) => getChronoEffectLayerFilter(layer, localTime))
    .filter((filter) => filter !== "none")
    .join(" ");
  return [base, extra, effects, effectStack].filter(Boolean).join(" ") || "none";
}

export function getChronoClipRenderState(clip: ChronoClip, localTime: number): ChronoRenderState {
  const transform = clip.transform ?? { scale: 1, rotation: 0, x: 0, y: 0 };
  let opacity = getChronoAnimatedValue(clip.keyframes, "opacity", localTime, clip.opacity ?? 1);
  const scale = getChronoAnimatedValue(clip.keyframes, "scale", localTime, transform.scale);
  const rotation = getChronoAnimatedValue(
    clip.keyframes,
    "rotation",
    localTime,
    transform.rotation,
  );
  const x = getChronoAnimatedValue(clip.keyframes, "x", localTime, transform.x);
  const y = getChronoAnimatedValue(clip.keyframes, "y", localTime, transform.y);
  if (
    (clip.transition?.type === "crossfade" || clip.transition?.type === "fade") &&
    clip.transition.duration > 0
  ) {
    const fadeIn = Math.min(1, Math.max(0, localTime / clip.transition.duration));
    opacity *=
      clip.transition.type === "fade"
        ? fadeIn * Math.min(1, Math.max(0, (clip.duration - localTime) / clip.transition.duration))
        : fadeIn;
  }
  if (clip.effects?.includes("fade-in")) opacity *= Math.min(1, Math.max(0, localTime / 0.6));
  if (clip.effects?.includes("fade-out")) {
    opacity *= Math.min(1, Math.max(0, (clip.duration - localTime) / 0.6));
  }
  return {
    opacity,
    scale,
    rotation,
    x,
    y,
    filter: getChronoClipFilter(clip, localTime),
  };
}

export function getChronoAudioGain(
  clip: ChronoClip,
  localTime: number,
  trackMuted = false,
): number {
  if (trackMuted) return 0;
  let gain = Math.max(0, Math.min(1, clip.volume ?? 1));
  const fadeIn = Math.max(0, clip.audioFadeIn ?? 0);
  const fadeOut = Math.max(0, clip.audioFadeOut ?? 0);
  if (fadeIn > 0) gain *= Math.min(1, Math.max(0, localTime / fadeIn));
  if (fadeOut > 0) gain *= Math.min(1, Math.max(0, (clip.duration - localTime) / fadeOut));
  if (clip.effects?.includes("audio-fade-in")) gain *= Math.min(1, Math.max(0, localTime / 1));
  if (clip.effects?.includes("audio-fade-out")) {
    gain *= Math.min(1, Math.max(0, (clip.duration - localTime) / 1));
  }
  return gain;
}

export function getChronoChromaKeyAlpha(
  red: number,
  green: number,
  blue: number,
  keyColor: string,
  tolerance: number,
  softness: number,
): number {
  const hex = keyColor.replace("#", "");
  const key =
    hex.length === 3
      ? hex.split("").map((part) => parseInt(part + part, 16))
      : [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
        ];
  if (key.some((part) => Number.isNaN(part))) return 1;
  const distance = Math.sqrt((red - key[0]) ** 2 + (green - key[1]) ** 2 + (blue - key[2]) ** 2);
  const threshold = Math.max(0, Math.min(100, tolerance)) * 4.4;
  const edge = Math.max(1, Math.min(100, softness)) * 2.2;
  return Math.max(0, Math.min(1, (distance - threshold) / edge));
}

export function getChronoAudioEqValues(eq?: { low: number; mid: number; high: number }) {
  const clamp = (value: number) => Math.max(-12, Math.min(12, value ?? 0));
  return { low: clamp(eq?.low ?? 0), mid: clamp(eq?.mid ?? 0), high: clamp(eq?.high ?? 0) };
}

export function getChronoOverlayShapeClipPath(shape?: "rectangle" | "circle" | "star"): string | undefined {
  if (shape === "star") {
    return "polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)";
  }
  return undefined;
}

export function getChronoMaskPolygonPoints(shape: string): Array<[number, number]> | undefined {
  const points: Record<string, Array<[number, number]>> = {
    diamond: [[0.5, 0.02], [0.98, 0.5], [0.5, 0.98], [0.02, 0.5]],
    triangle: [[0.5, 0.02], [0.98, 0.98], [0.02, 0.98]],
    hexagon: [[0.25, 0.02], [0.75, 0.02], [0.98, 0.5], [0.75, 0.98], [0.25, 0.98], [0.02, 0.5]],
    pentagon: [[0.5, 0.02], [0.98, 0.38], [0.8, 0.98], [0.2, 0.98], [0.02, 0.38]],
    star: [[0.5, 0.02], [0.61, 0.35], [0.98, 0.35], [0.68, 0.57], [0.79, 0.98], [0.5, 0.73], [0.21, 0.98], [0.32, 0.57], [0.02, 0.35], [0.39, 0.35]],
    heart: [[0.5, 0.94], [0.08, 0.54], [0.02, 0.38], [0.06, 0.18], [0.22, 0.08], [0.38, 0.14], [0.5, 0.31], [0.62, 0.14], [0.78, 0.08], [0.94, 0.18], [0.98, 0.38], [0.92, 0.54]],
  };
  return points[shape];
}

export function getChronoMaskClipPath(mask?: {
  shape: string;
  inverted?: boolean;
}): string | undefined {
  if (!mask || mask.shape === "rectangle" || mask.inverted) return undefined;
  const paths: Record<string, string> = {
    rounded: "inset(0 round 12%)",
    circle: "ellipse(48% 48% at 50% 50%)",
    diamond: "polygon(50% 2%,98% 50%,50% 98%,2% 50%)",
    triangle: "polygon(50% 2%,98% 98%,2% 98%)",
    hexagon: "polygon(25% 2%,75% 2%,98% 50%,75% 98%,25% 98%,2% 50%)",
    pentagon: "polygon(50% 2%,98% 38%,80% 98%,20% 98%,2% 38%)",
    star: "polygon(50% 2%,61% 35%,98% 35%,68% 57%,79% 98%,50% 73%,21% 98%,32% 57%,2% 35%,39% 35%)",
    heart: "polygon(50% 94%,8% 54%,2% 38%,6% 18%,22% 8%,38% 14%,50% 31%,62% 14%,78% 8%,94% 18%,98% 38%,92% 54%)",
  };
  return paths[mask.shape];
}

export function getChronoMaskImage(mask?: {
  shape: string;
  inverted?: boolean;
  feather?: number;
}): string | undefined {
  if (!mask || mask.shape === "rectangle") return undefined;
  const shape = ({
    circle: '<ellipse cx="50" cy="50" rx="48" ry="48"/>',
    diamond: '<polygon points="50,2 98,50 50,98 2,50"/>',
    triangle: '<polygon points="50,2 98,98 2,98"/>',
    hexagon: '<polygon points="25,2 75,2 98,50 75,98 25,98 2,50"/>',
    pentagon: '<polygon points="50,2 98,38 80,98 20,98 2,38"/>',
    star: '<polygon points="50,2 61,35 98,35 68,57 79,98 50,73 21,98 32,57 2,35 39,35"/>',
    heart: '<polygon points="50,94 8,54 2,38 6,18 22,8 38,14 50,31 62,14 78,8 94,18 98,38 92,54"/>',
    rounded: '<rect x="1" y="1" width="98" height="98" rx="12"/>',
  } as Record<string, string>)[mask.shape] ?? '<rect x="1" y="1" width="98" height="98"/>';
  const blur = Math.max(0, Math.min(50, mask.feather ?? 0)) / 5;
  // CSS image masks use alpha, not black-vs-white luminance. Keep the outside
  // transparent for normal masks and invert by punching a transparent shape
  // out of an otherwise opaque canvas.
  const outer = mask.inverted ? '<rect width="100" height="100" fill="#fff"/>' : "";
  const innerOpacity = mask.inverted ? ' fill-opacity="0"' : "";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><filter id="f" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="' + blur + '"/></filter></defs>' + outer + '<g fill="#fff"' + innerOpacity + (blur ? ' filter="url(#f)"' : '') + '>' + shape + '</g></svg>';
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}
