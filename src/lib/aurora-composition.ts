/**
 * NEXORA Aurora composition core.
 *
 * A serializable, non-destructive edit document. The browser preview and export
 * adapters consume the same normalized render plan; this module deliberately
 * contains no DOM or browser dependencies so its rules remain testable.
 */

export type AuroraRatio = "9:16" | "4:5" | "1:1" | "16:9";
export type AuroraTrackKind = "video" | "audio" | "caption" | "effect" | "marker";

export type AuroraKeyframe = {
  frame: number;
  value: number;
  interpolation?: "linear" | "hold";
};

export type AuroraMask = {
  kind: "none" | "rectangle" | "ellipse" | "linear" | "radial";
  x: number;
  y: number;
  width: number;
  height: number;
  feather: number;
  inverted: boolean;
};

export type AuroraEffectKind =
  | "cinematic" | "neon" | "holographic" | "prism" | "glow"
  | "light-leak" | "chromatic" | "film" | "vignette" | "grain"
  | "vivid" | "mono" | "sepia" | "blur";

export type AuroraEffectLayer = {
  id: string;
  kind: AuroraEffectKind;
  name: string;
  enabled: boolean;
  opacity: number;
  blendMode: "normal" | "screen" | "multiply" | "overlay" | "soft-light" | "lighten" | "darken";
  intensity: number;
  parameters: Record<string, number | string | boolean>;
  mask?: AuroraMask;
  keyframes?: Record<string, AuroraKeyframe[]>;
};

export type AuroraTransform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  keyframes?: Record<string, AuroraKeyframe[]>;
};

export type AuroraOperation =
  | { id: string; kind: "crop"; x: number; y: number; width: number; height: number }
  | { id: string; kind: "transform"; value: AuroraTransform }
  | { id: string; kind: "effect"; layer: AuroraEffectLayer }
  | { id: string; kind: "caption"; text: string; x: number; y: number; scale: number; opacity: number }
  | { id: string; kind: "decoration"; asset: string; x: number; y: number; scale: number; rotation: number; opacity: number };

export type AuroraCompositionClip = {
  id: string;
  track: AuroraTrackKind;
  sourceId?: string;
  title: string;
  startFrame: number;
  durationFrames: number;
  operations: AuroraOperation[];
  waveform?: number[];
  thumbnail?: string;
};

export type AuroraCompositionDocument = {
  schemaVersion: 1;
  id: string;
  revision: number;
  ratio: AuroraRatio;
  frameRate: 24 | 25 | 30 | 50 | 60;
  clips: AuroraCompositionClip[];
  createdAt: string;
  updatedAt: string;
};

export type AuroraCompiledEffectLayer = {
  id: string;
  kind: AuroraEffectKind;
  filter: string;
  opacity: number;
  intensity: number;
  blendMode: AuroraEffectLayer["blendMode"];
  mask?: AuroraMask;
  parameters: AuroraEffectLayer["parameters"];
  keyframes?: AuroraEffectLayer["keyframes"];
};

export type AuroraRenderPlan = {
  frame: number;
  clips: Array<{
    clipId: string;
    sourceId?: string;
    track: AuroraTrackKind;
    operations: AuroraOperation[];
    cssFilter: string;
    cssTransform: string;
    opacity: number;
    effects: AuroraEffectLayer[];
    effectLayers: AuroraCompiledEffectLayer[];
  }>;
};

const RATIOS: AuroraRatio[] = ["9:16", "4:5", "1:1", "16:9"];
const FPS = [24, 25, 30, 50, 60] as const;
const EFFECT_FILTERS: Partial<Record<AuroraEffectKind, string>> = {
  cinematic: "contrast(1.18) saturate(.88)",
  neon: "saturate(1.65) contrast(1.12)",
  holographic: "saturate(1.45) hue-rotate(18deg)",
  prism: "saturate(1.4) contrast(1.08)",
  glow: "brightness(1.12) saturate(1.2)",
  film: "contrast(1.08) saturate(.82) sepia(.12)",
  vignette: "contrast(1.08)",
  vivid: "saturate(1.7) contrast(1.08)",
  mono: "grayscale(1)",
  sepia: "sepia(1)",
  blur: "blur(5px)",
};

const clamp = (value: number, min: number, max: number, fallback = min) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function secondsToFrame(seconds: number, frameRate: number): number {
  const fps = clamp(frameRate, 1, 120, 30);
  return Math.max(0, Math.round(clamp(seconds, 0, 86400, 0) * fps));
}

export function frameToSeconds(frame: number, frameRate: number): number {
  return Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0)) / clamp(frameRate, 1, 120, 30);
}

export function visualSequenceEndFrame(clips: AuroraCompositionClip[]): number {
  return clips.filter((clip) => clip.track === "video" && clip.durationFrames > 0)
    .reduce((end, clip) => Math.max(end, Math.max(0, clip.startFrame) + Math.max(0, clip.durationFrames)), 0);
}

export function clampFrame(frame: number, endFrame: number): number {
  return Math.min(Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0)), Math.max(0, endFrame - 1));
}

export function normalizeEffectLayer(layer: AuroraEffectLayer): AuroraEffectLayer {
  return {
    ...layer,
    enabled: layer.enabled !== false,
    opacity: clamp(layer.opacity, 0, 1, 1),
    intensity: clamp(layer.intensity, 0, 2, 1),
    parameters: { ...layer.parameters },
    mask: layer.mask ? {
      ...layer.mask,
      x: clamp(layer.mask.x, 0, 1),
      y: clamp(layer.mask.y, 0, 1),
      width: clamp(layer.mask.width, 0, 1, 1),
      height: clamp(layer.mask.height, 0, 1, 1),
      feather: clamp(layer.mask.feather, 0, 100),
    } : undefined,
  };
}

/** Compile render-ready layer descriptors without discarding mask or compositing metadata. */
export function compileEffectLayers(layers: AuroraEffectLayer[]): AuroraCompiledEffectLayer[] {
  return layers
    .filter((layer) => layer.enabled && layer.opacity > 0)
    .map((source) => {
      const layer = normalizeEffectLayer(source);
      return {
        id: layer.id,
        kind: layer.kind,
        filter: compileEffectStack([layer]),
        opacity: layer.opacity,
        intensity: layer.intensity,
        blendMode: layer.blendMode,
        mask: layer.mask ? { ...layer.mask } : undefined,
        parameters: { ...layer.parameters },
        keyframes: layer.keyframes ? { ...layer.keyframes } : undefined,
      };
    });
}

/** Preserve stack order: CSS filters are applied in exactly the authored order. */
export function compileEffectStack(layers: AuroraEffectLayer[]): string {
  return layers.filter((layer) => layer.enabled && layer.opacity > 0)
    .map((layer) => {
      const base = EFFECT_FILTERS[layer.kind] ?? "";
      const amount = clamp(layer.intensity, 0, 2, 1);
      if (!base) return "";
      if (layer.kind === "blur") return `blur(${5 * amount}px)`;
      if (layer.kind === "mono") return `grayscale(${amount})`;
      if (layer.kind === "sepia") return `sepia(${amount})`;
      return base;
    }).filter(Boolean).join(" ");
}

export function interpolateFrameValue(keys: AuroraKeyframe[] | undefined, frame: number, fallback: number): number {
  if (!keys?.length) return fallback;
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) return last.value;
  const rightIndex = sorted.findIndex((key) => key.frame >= frame);
  const left = sorted[Math.max(0, rightIndex - 1)];
  const right = sorted[rightIndex];
  if (left.interpolation === "hold" || right.frame === left.frame) return left.value;
  const progress = (frame - left.frame) / (right.frame - left.frame);
  return left.value + (right.value - left.value) * progress;
}

function evaluateTransform(transform: AuroraTransform, frame: number): AuroraTransform {
  const keys = transform.keyframes ?? {};
  return {
    ...transform,
    x: interpolateFrameValue(keys.x, frame, transform.x),
    y: interpolateFrameValue(keys.y, frame, transform.y),
    scale: interpolateFrameValue(keys.scale, frame, transform.scale),
    rotation: interpolateFrameValue(keys.rotation, frame, transform.rotation),
    opacity: clamp(interpolateFrameValue(keys.opacity, frame, transform.opacity), 0, 1, 1),
  };
}

export function buildAuroraRenderPlan(
  clips: AuroraCompositionClip[],
  frame: number,
): AuroraRenderPlan {
  const active = clips.filter((clip) => frame >= clip.startFrame && frame < clip.startFrame + clip.durationFrames)
    .sort((a, b) => a.startFrame - b.startFrame);
  return {
    frame: Math.max(0, Math.floor(frame)),
    clips: active.map((clip) => {
      const transformOp = [...clip.operations].reverse().find((op) => op.kind === "transform");
      const transform = transformOp?.kind === "transform"
        ? evaluateTransform(transformOp.value, frame - clip.startFrame)
        : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
      const effects = clip.operations.filter((op): op is Extract<AuroraOperation, { kind: "effect" }> => op.kind === "effect")
        .map((op) => normalizeEffectLayer(op.layer));
      const effectLayers = compileEffectLayers(effects);
      return {
        clipId: clip.id,
        sourceId: clip.sourceId,
        track: clip.track,
        operations: clip.operations,
        cssFilter: compileEffectStack(effects),
        cssTransform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale}) rotate(${transform.rotation}deg)`,
        opacity: transform.opacity,
        effects,
        effectLayers,
      };
    }),
  };
}

export function createCompositionDocument(input: Partial<AuroraCompositionDocument> & Pick<AuroraCompositionDocument, "id">): AuroraCompositionDocument {
  const ratio = input.ratio && RATIOS.includes(input.ratio) ? input.ratio : "9:16";
  const frameRate = input.frameRate && FPS.includes(input.frameRate) ? input.frameRate : 30;
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: input.id,
    revision: Math.max(0, Math.floor(input.revision ?? 0)),
    ratio,
    frameRate,
    clips: Array.isArray(input.clips) ? input.clips.map((clip) => ({
      ...clip,
      startFrame: Math.max(0, Math.floor(clip.startFrame)),
      durationFrames: Math.max(0, Math.floor(clip.durationFrames)),
      operations: Array.isArray(clip.operations) ? clip.operations : [],
    })) : [],
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}

export type AuroraHistory<T> = { past: T[]; present: T; future: T[] };

export function pushHistory<T>(history: AuroraHistory<T>, next: T, limit = 100): AuroraHistory<T> {
  if (Object.is(history.present, next)) return history;
  return { past: [...history.past, history.present].slice(-Math.max(1, limit)), present: next, future: [] };
}

export function undoHistory<T>(history: AuroraHistory<T>): AuroraHistory<T> {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: AuroraHistory<T>): AuroraHistory<T> {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}

export function reorderEffectLayer(layers: AuroraEffectLayer[], from: number, to: number): AuroraEffectLayer[] {
  if (from < 0 || from >= layers.length || to < 0 || to >= layers.length || from === to) return layers;
  const next = [...layers];
  const [layer] = next.splice(from, 1);
  next.splice(to, 0, layer);
  return next;
}
