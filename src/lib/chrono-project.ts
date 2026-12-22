export const CHRONO_PROJECT_SCHEMA_VERSION = 1 as const;

export type ChronoMediaType = "image" | "video" | "audio" | "text" | "overlay";
export type ChronoTrackType = "video" | "audio" | "overlay" | "text";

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
  property: "opacity" | "scale";
  value: number;
};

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
  opacity?: number;
  speed?: number;
  text?: string;
  effects?: string[];
  transform?: ChronoTransform;
  adjustments?: ChronoAdjustments;
  filterIntensity?: number;
  keyframes?: ChronoKeyframe[];
  transition?: { type: "none" | "crossfade"; duration: number };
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
  ¶»§q«^