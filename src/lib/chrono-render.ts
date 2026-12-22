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

export function getChronoClipFilter(clip: ChronoClip): string {
  const intensity = Math.max(0, Math.min(1, clip.filterIntensity ?? 1));
  const base =
    clip.filter === "vivid"
      ? "saturate(" + (1 + 0.6 * intensity) + ") contrast(" + (1 + 0.2 * intensity) + ")"
      : clip.filter === "cinema"
        ? "contrast(" + (1 + 0.2 * intensity) + ") sepia(" + 0.2 * intensity + ")"
        : clip.filter === "mono"
          ? "grayscale(" + intensity + ") contrast(" + (1 + 0.15 * intensity) + ")"
          : clip.filter === "soft"
            ? "brightness(" + (1 + 0.08 * intensity) + ") contrast(" + (1 - 0.1 * intensity) + ")"
            : "";
  const adjustments = clip.adjustments;
  const extra = adjustments
    ? [
        "brightness(" + (adjustments.brightness ?? 1) + ")",
        "contrast(" + (adjustments.contrast ?? 1) + ")",
        "saturate(" + (adjustments.saturation ?? 1) + ")",
        "sepia(" + (adjustments.temperature ?? 0) * 0.2 + ")",
        "hue-rotate(" + (adjustments.tint ?? 0) + "deg)",
      ].join(" ")
    : "";
  const effects = clip.effects?.includes("blur") ? "blur(2px)" : "";
  return [base, extra, effects].filter(Boolean).join(" ") || "none";
}

export function getChronoClipRenderState(clip: ChronoClip, localTime: number): ChronoRenderState {
  const transform = clip.transform ?? { scale: 1, rotation: 0, x: 0, y: 0 };
  let opacity = getChronoAnimatedValue(clip.keyframes, "opacity", localTime, clip.opacity ?? 1);
  const scale = getChronoAnimatedValue(clip.keyframes, "scale", localTime, transform.scale);
  if (clip.transition?.type === "crossfade" && clip.transition.duration > 0) {
    opacity *= Math.min(1, Math.max(0, localTime / clip.transition.duration));
  }
  if (clip.effects?.includes("fade-in")) opacity *= Math.min(1, Math.max(0, localTime / 0.6));
  if (clip.effects?.includes("fade-out")) {
    opacity *= Math.min(1, Math.max(0, (clip.duration - localTime) / 0.6));
  }
  return {
    opacity,
    scale,
    rotation: transform.rotation,
    x: transform.x,
    y: transform.y,
    filter: getChronoClipFilter(clip),
  };
}

export function getChronoAudioGain(
  clip: ChronoClip,
  localTime: number,
  trackMuted = false,
): number {
  if (trackMuted) return 0;
  let gain = Math.max(0, Math.min(1, clip.volume ?? 1));
  if (clip.effects?.includes("audio-fade-in")) gain *= Math.min(1, Math.max(0, localTime / 1));
  if (clip.effects?.includes("audio-fade-out")) {
    gain *= Math.min(1, Math.max(0, (clip.duration - localTime) / 1));
  }
  return gain;
}
