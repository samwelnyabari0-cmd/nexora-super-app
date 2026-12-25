export const CHRONO_PROJECT_SCHEMA_VERSION = 1 as const;

export type ChronoMediaType = "image" | "video" | "audio" | "text" | "overlay";
export type ChronoTrackType = "video" | "audio" | "overlay" | "text";
export type ChronoBlendMode = "source-over" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion";

export type ChronoTransform = {
  scale: number;
  rotation: number;
  x: number;
  y: number;
};

export type ChronoAdjustments = {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
};

export type ChronoKeyframe = {
  time: number;
  property: "opacity" | "scale" | "rotation" | "x" | "y";
  value: number;
};

export type ChronoMask = {
  shape: "rectangle" | "rounded" | "circle" | "diamond" | "triangle" | "hexagon" | "pentagon" | "star" | "heart";
  feather: number;
  inverted: boolean;
};

export type ChronoEffectKind = "blur" | "glow" | "grayscale" | "sepia" | "brightness" | "contrast" | "saturate";
export type ChronoEffectLayer = {
  id: string;
  kind: ChronoEffectKind;
  enabled: boolean;
  intensity: number;
  /** Opacity and blend mode are applied independently for this effect pass. */
  opacity?: number;
  blendMode?: ChronoBlendMode;
  keyframes?: Array<{ time: number; intensity: number }>;
  mask?: ChronoMask;
};
export type ChronoChromaKey = {
  enabled: boolean;
  color: string;
  tolerance: number;
  softness: number;
};
export type ChronoAudioEq = { low: number; mid: number; high: number };

export type ChronoClip = {
  id: string;
  assetId?: string;
  type: ChronoMediaType;
  src: string;
  name?: string;
  start: number;
  duration: number;
  trim: { start: number; end: number };
  aspectRatio?: string;
  filter: string;
  volume?: number;
  audioFadeIn?: number;
  audioFadeOut?: number;
  waveform?: number[];
  caption?: boolean;
  textStyle?: {
    fontSize: number;
    color: string;
    background: string;
    align: "left" | "center" | "right";
  };
  opacity?: number;
  speed?: number;
  text?: string;
  effects?: string[];
  effectLayers?: ChronoEffectLayer[];
  blendMode?: ChronoBlendMode;
  transform?: ChronoTransform;
  adjustments?: ChronoAdjustments;
  filterIntensity?: number;
  keyframes?: ChronoKeyframe[];
  mask?: ChronoMask;
  chromaKey?: ChronoChromaKey;
  audioEq?: ChronoAudioEq;
  transition?: { type: "none" | "crossfade" | "fade"; duration: number };
  shape?: "rectangle" | "circle" | "star";
  color?: string;
};

export type ChronoTrack = {
  id: string;
  type: ChronoTrackType;
  name: string;
  order: number;
  muted: boolean;
  clips: ChronoClip[];
};

export type ChronoProject = {
  schemaVersion: typeof CHRONO_PROJECT_SCHEMA_VERSION;
  id: string;
  ownerId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  duration: number;
  width: number;
  height: number;
  frameRate: 24 | 30 | 60;
  tracks: ChronoTrack[];
  metadata: { description?: string; tags?: string[] };
};

export type CreateChronoProjectInput = {
  id: string;
  ownerId: string;
  title?: string;
  now?: number;
  tracks?: ChronoTrack[];
};

const MEDIA_TYPES = new Set<ChronoMediaType>(["image", "video", "audio", "text", "overlay"]);
const TRACK_TYPES = new Set<ChronoTrackType>(["video", "audio", "overlay", "text"]);
const BLEND_MODES = new Set<ChronoBlendMode>(["source-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function assertFiniteNonNegative(value: unknown, label: string): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("Invalid Chrono " + label + ".");
  }
}

export function createChronoProject(input: CreateChronoProjectInput): ChronoProject {
  if (typeof input.id !== "string" || !input.id.trim()) {
    throw new Error("Chrono project ID is required.");
  }
  if (typeof input.ownerId !== "string" || !input.ownerId.trim()) {
    throw new Error("Chrono project owner is required.");
  }
  const now = input.now ?? Date.now();
  return {
    schemaVersion: CHRONO_PROJECT_SCHEMA_VERSION,
    id: input.id,
    ownerId: input.ownerId,
    title: input.title?.trim() || "Untitled project",
    createdAt: now,
    updatedAt: now,
    duration: 0,
    width: 1080,
    height: 1920,
    frameRate: 30,
    tracks: (input.tracks ?? []).map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({ ...clip, trim: { ...clip.trim } })),
    })),
    metadata: {},
  };
}

function migrateLegacyClip(value: unknown, trackIndex: number, clipIndex: number): ChronoClip {
  const clip = isRecord(value) ? value : {};
  const rawType = clip.type === "photo" ? "image" : clip.type === "title" ? "text" : clip.type;
  const type: ChronoMediaType = MEDIA_TYPES.has(rawType as ChronoMediaType)
    ? (rawType as ChronoMediaType)
    : "video";
  const duration = Math.max(0.1, numberOr(clip.duration, 5));
  const trim = isRecord(clip.trim) ? clip.trim : {};
  const trimStart = Math.max(0, numberOr(trim.start, 0));
  const trimEnd = Math.max(trimStart, numberOr(trim.end, duration));
  return {
    ...clip,
    id:
      typeof clip.id === "string" && clip.id
        ? clip.id
        : "legacy-clip-" + trackIndex + "-" + clipIndex,
    type,
    src: typeof clip.src === "string" ? clip.src : "",
    start: Math.max(0, numberOr(clip.start, 0)),
    duration,
    trim: { start: trimStart, end: trimEnd },
    filter: typeof clip.filter === "string" ? clip.filter : "original",
    opacity: numberOr(clip.opacity, 1),
    volume: numberOr(clip.volume, 1),
    audioFadeIn: Math.max(0, numberOr(clip.audioFadeIn, 0)),
    audioFadeOut: Math.max(0, numberOr(clip.audioFadeOut, 0)),
    waveform: Array.isArray(clip.waveform)
      ? clip.waveform.filter((v): v is number => typeof v === "number").slice(0, 96)
      : [],
    caption: clip.caption === true,
    textStyle: isRecord(clip.textStyle)
      ? {
          fontSize: Math.max(8, Math.min(120, numberOr(clip.textStyle.fontSize, 28))),
          color: typeof clip.textStyle.color === "string" ? clip.textStyle.color : "#ffffff",
          background:
            typeof clip.textStyle.background === "string"
              ? clip.textStyle.background
              : "transparent",
          align:
            clip.textStyle.align === "left" || clip.textStyle.align === "right"
              ? clip.textStyle.align
              : "center",
        }
      : undefined,
    speed: numberOr(clip.speed, 1),
  } as ChronoClip;
}

function migrateLegacyTrack(value: unknown, index: number): ChronoTrack {
  const track = isRecord(value) ? value : {};
  const rawType = track.type === "music" ? "audio" : track.type;
  const type: ChronoTrackType = TRACK_TYPES.has(rawType as ChronoTrackType)
    ? (rawType as ChronoTrackType)
    : "video";
  const clips = Array.isArray(track.clips)
    ? track.clips.map((clip, clipIndex) => migrateLegacyClip(clip, index, clipIndex))
    : [];
  return {
    id: typeof track.id === "string" && track.id ? track.id : "legacy-track-" + index,
    type,
    name: typeof track.name === "string" ? track.name : type.toUpperCase() + " " + (index + 1),
    order: Math.max(0, numberOr(track.order, index)),
    muted: track.muted === true,
    clips,
  };
}

function migrateProject(input: Record<string, unknown>): Record<string, unknown> {
  const version = typeof input.schemaVersion === "number" ? input.schemaVersion : 0;
  if (version > CHRONO_PROJECT_SCHEMA_VERSION) {
    throw new Error("This Chrono project was created by a newer unsupported version.");
  }
  if (version < 0) throw new Error("Unsupported Chrono project schema.");
  if (version === 0) {
    const now = Date.now();
    const width = Math.max(1, numberOr(input.width, 1080));
    const height = Math.max(1, numberOr(input.height, 1920));
    return {
      ...input,
      schemaVersion: CHRONO_PROJECT_SCHEMA_VERSION,
      createdAt: numberOr(input.createdAt, now),
      updatedAt: numberOr(input.updatedAt, now),
      duration: Math.max(0, numberOr(input.duration, 0)),
      width,
      height,
      frameRate: input.frameRate === 24 || input.frameRate === 60 ? input.frameRate : 30,
      tracks: Array.isArray(input.tracks)
        ? input.tracks.map((track, index) => migrateLegacyTrack(track, index))
        : [],
      metadata: isRecord(input.metadata) ? input.metadata : {},
    };
  }
  return input;
}

export function decodeChronoProject(serialized: string): ChronoProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Chrono project data is not valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("Chrono project data is invalid.");
  const value = migrateProject(parsed);
  if (typeof value.id !== "string" || !value.id.trim()) {
    throw new Error("Chrono project ID is required.");
  }
  if (typeof value.ownerId !== "string" || !value.ownerId.trim()) {
    throw new Error("Chrono project owner is required.");
  }
  if (typeof value.title !== "string") throw new Error("Chrono project title is invalid.");
  if (!Array.isArray(value.tracks)) throw new Error("Chrono project tracks are invalid.");
  assertFiniteNonNegative(value.createdAt, "creation time");
  assertFiniteNonNegative(value.updatedAt, "update time");
  assertFiniteNonNegative(value.duration, "duration");
  assertFiniteNonNegative(value.width, "width");
  assertFiniteNonNegative(value.height, "height");
  if (value.width === 0 || value.height === 0)
    throw new Error("Chrono project dimensions must be positive.");
  if (value.frameRate !== 24 && value.frameRate !== 30 && value.frameRate !== 60) {
    throw new Error("Chrono project frame rate is invalid.");
  }

  const trackIds = new Set<string>();
  const clipIds = new Set<string>();
  for (const track of value.tracks as ChronoTrack[]) {
    if (!track || typeof track.id !== "string" || !track.id) {
      throw new Error("Chrono track ID is required.");
    }
    if (trackIds.has(track.id)) throw new Error("Duplicate Chrono track ID.");
    trackIds.add(track.id);
    if (!TRACK_TYPES.has(track.type)) throw new Error("Chrono track type is invalid.");
    assertFiniteNonNegative(track.order, "track order");
    if (!Array.isArray(track.clips)) throw new Error("Chrono track clips are invalid.");
    for (const clip of track.clips) {
      if (!clip || typeof clip.id !== "string" || !clip.id) {
        throw new Error("Chrono clip ID is required.");
      }
      if (clipIds.has(clip.id)) throw new Error("Duplicate Chrono clip ID.");
      clipIds.add(clip.id);
      if (!MEDIA_TYPES.has(clip.type)) throw new Error("Chrono clip type is invalid.");
      assertFiniteNonNegative(clip.start, "clip start");
      assertFiniteNonNegative(clip.duration, "clip duration");
      assertFiniteNonNegative(clip.trim?.start, "clip trim start");
      assertFiniteNonNegative(clip.trim?.end, "clip trim end");
      if (clip.trim.end < clip.trim.start)
        throw new Error("Chrono clip trim end cannot precede its start.");
      if (typeof clip.src !== "string" || typeof clip.filter !== "string") {
        throw new Error("Chrono clip media fields are invalid.");
      }
      if (clip.effectLayers !== undefined) {
        if (!Array.isArray(clip.effectLayers)) throw new Error("Chrono effect stack is invalid.");
        const effectIds = new Set<string>();
        for (const layer of clip.effectLayers) {
          if (!layer || typeof layer.id !== "string" || !layer.id || effectIds.has(layer.id)) {
            throw new Error("Chrono effect layer ID is invalid or duplicated.");
          }
          effectIds.add(layer.id);
          if (!["blur", "glow", "grayscale", "sepia", "brightness", "contrast", "saturate"].includes(layer.kind)) {
            throw new Error("Chrono effect layer kind is invalid.");
          }
          if (typeof layer.enabled !== "boolean" || !Number.isFinite(layer.intensity) || layer.intensity < 0 || layer.intensity > 1) {
            throw new Error("Chrono effect layer intensity is invalid.");
          }
          if (layer.opacity !== undefined && (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1)) {
            throw new Error("Chrono effect layer opacity is invalid.");
          }
          if (layer.blendMode !== undefined && !BLEND_MODES.has(layer.blendMode)) {
            throw new Error("Chrono effect layer blend mode is invalid.");
          }
          if (layer.keyframes) {
            for (const keyframe of layer.keyframes) {
              assertFiniteNonNegative(keyframe.time, "effect keyframe time");
              if (keyframe.time > clip.duration || !Number.isFinite(keyframe.intensity) || keyframe.intensity < 0 || keyframe.intensity > 1) {
                throw new Error("Chrono effect keyframe is invalid.");
              }
            }
          }
          if (layer.mask && (!["rectangle", "rounded", "circle", "diamond", "triangle", "hexagon", "pentagon", "star", "heart"].includes(layer.mask.shape) || !Number.isFinite(layer.mask.feather) || layer.mask.feather < 0 || layer.mask.feather > 50 || typeof layer.mask.inverted !== "boolean")) {
            throw new Error("Chrono effect layer mask is invalid.");
          }
        }
      }
      if (clip.blendMode !== undefined && !BLEND_MODES.has(clip.blendMode)) {
        throw new Error("Chrono clip blend mode is invalid.");
      }
      if (clip.opacity !== undefined) {
        assertFiniteNonNegative(clip.opacity, "clip opacity");
        if (clip.opacity > 1) throw new Error("Chrono clip opacity must be between zero and one.");
      }
      if (clip.volume !== undefined) {
        assertFiniteNonNegative(clip.volume, "clip volume");
        if (clip.volume > 1) throw new Error("Chrono clip volume must be between zero and one.");
      }
      if (clip.speed !== undefined && (!Number.isFinite(clip.speed) || clip.speed <= 0)) {
        throw new Error("Chrono clip speed must be positive.");
      }
      if (
        clip.filterIntensity !== undefined &&
        (!Number.isFinite(clip.filterIntensity) ||
          clip.filterIntensity < 0 ||
          clip.filterIntensity > 1)
      ) {
        throw new Error("Chrono filter intensity must be between zero and one.");
      }
      if (clip.transform) {
        assertFiniteNonNegative(clip.transform.scale, "transform scale");
        if (
          clip.transform.scale === 0 ||
          !Number.isFinite(clip.transform.rotation) ||
          !Number.isFinite(clip.transform.x) ||
          !Number.isFinite(clip.transform.y)
        ) {
          throw new Error("Chrono clip transform is invalid.");
        }
      }
      if (clip.adjustments) {
        for (const [name, adjustment] of Object.entries(clip.adjustments)) {
          if (!Number.isFinite(adjustment))
            throw new Error("Chrono " + name + " adjustment is invalid.");
        }
      }
      if (clip.mask) {
        if (
          !["rectangle", "rounded", "circle", "diamond", "triangle", "hexagon", "pentagon", "star", "heart"].includes(clip.mask.shape) ||
          !Number.isFinite(clip.mask.feather) ||
          clip.mask.feather < 0 ||
          clip.mask.feather > 50
        ) {
          throw new Error("Chrono clip mask is invalid.");
        }
      }
      if (clip.chromaKey) {
        if (
          !/^#[0-9a-fA-F]{6}$/.test(clip.chromaKey.color) ||
          !Number.isFinite(clip.chromaKey.tolerance) ||
          clip.chromaKey.tolerance < 0 ||
          clip.chromaKey.tolerance > 100 ||
          !Number.isFinite(clip.chromaKey.softness) ||
          clip.chromaKey.softness < 0 ||
          clip.chromaKey.softness > 100
        ) {
          throw new Error("Chrono chroma key settings are invalid.");
        }
      }
      if (clip.audioEq) {
        for (const [band, value] of Object.entries(clip.audioEq)) {
          if (!Number.isFinite(value) || value < -12 || value > 12)
            throw new Error("Chrono audio EQ " + band + " value is invalid.");
        }
      }
      if (clip.keyframes) {
        for (const keyframe of clip.keyframes) {
          assertFiniteNonNegative(keyframe.time, "keyframe time");
          if (
            keyframe.time > clip.duration ||
            !Number.isFinite(keyframe.value) ||
            !["opacity", "scale", "rotation", "x", "y"].includes(keyframe.property)
          ) {
            throw new Error("Chrono clip keyframe is invalid.");
          }
        }
      }
      if (clip.transition) {
        assertFiniteNonNegative(clip.transition.duration, "transition duration");
        if (!["none", "crossfade", "fade"].includes(clip.transition.type)) {
          throw new Error("Chrono transition type is unsupported.");
        }
      }
    }
  }
  return value as ChronoProject;
}

export function chooseChronoProjectForResume(
  ownerId: string,
  localProjects: ChronoProject[],
  cloudProjects: ChronoProject[],
  activeProjectId?: string | null,
): ChronoProject | null {
  const newestById = new Map<string, ChronoProject>();
  for (const candidate of [...localProjects, ...cloudProjects]) {
    if (candidate.ownerId !== ownerId) continue;
    const previous = newestById.get(candidate.id);
    if (!previous || candidate.updatedAt > previous.updatedAt) {
      newestById.set(candidate.id, candidate);
    }
  }
  if (activeProjectId) {
    const active = newestById.get(activeProjectId);
    if (active) return active;
  }
  return [...newestById.values()].sort(
    (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
  )[0] ?? null;
}

export function encodeChronoProject(project: ChronoProject): string {
  return JSON.stringify(decodeChronoProject(JSON.stringify(project)));
}
