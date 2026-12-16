export type StoryAudience = "everyone" | "followers" | "close_friends";
export type StoryReplyPermission = "everyone" | "followers" | "nobody";
export type StoryFilter = "original" | "warm" | "cool" | "mono" | "vivid" | "fade";

export type StoryOverlay = {
  id: string;
  type: "text" | "emoji" | "location" | "mention";
  text: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  color?: string;
  background?: string;
  font?: "classic" | "modern" | "strong" | "typewriter";
  mentionUserId?: string;
};

export type StoryInteractiveStickerDraft = {
  id: string;
  type: "poll" | "question" | "quiz";
  prompt: string;
  options: string[];
  correctOptionIndex: number | null;
};

export type StoryMusicSelection = {
  trackId: string;
  title: string;
  artist: string;
  startMs: number;
  durationMs: number;
  volume: number;
  source: "creator" | "licensed";
};

export type StoryEditorState = {
  version: 1;
  filter: StoryFilter;
  adjustments: { brightness: number; contrast: number; warmth: number; saturation: number };
  overlays: StoryOverlay[];
  stickers: Array<{ id: string; type: "emoji" | "location" | "mention"; value: string }>;
  interactiveStickers: StoryInteractiveStickerDraft[];
  music: StoryMusicSelection | null;
  originalAudioVolume: number;
  audience: StoryAudience;
  replyPermission: StoryReplyPermission;
  hiddenUserIds: string[];
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));

export function createDefaultStoryEditorState(): StoryEditorState {
  return {
    version: 1,
    filter: "original",
    adjustments: { brightness: 0, contrast: 0, warmth: 0, saturation: 0 },
    overlays: [],
    stickers: [],
    interactiveStickers: [],
    music: null,
    originalAudioVolume: 1,
    audience: "everyone",
    replyPermission: "everyone",
    hiddenUserIds: [],
  };
}

export function validateStoryEditorState(state: StoryEditorState): string | null {
  if (!["everyone", "followers", "close_friends"].includes(state.audience)) return "Invalid Story audience.";
  if (!["everyone", "followers", "nobody"].includes(state.replyPermission)) return "Invalid Story reply permission.";
  if (!["original", "warm", "cool", "mono", "vivid", "fade"].includes(state.filter)) return "Invalid Story filter.";
  if (state.overlays.length > 30) return "A Story can contain at most 30 overlays.";
  if (state.interactiveStickers.length > 5) return "A Story can contain at most 5 interactive stickers.";
  if (state.hiddenUserIds.length > 500) return "Too many hidden accounts.";
  return null;
}

export function normalizeStoryEditorState(state: StoryEditorState): StoryEditorState {
  const normalized: StoryEditorState = {
    ...state,
    adjustments: {
      brightness: clamp(state.adjustments.brightness, -100, 100),
      contrast: clamp(state.adjustments.contrast, -100, 100),
      warmth: clamp(state.adjustments.warmth, -100, 100),
      saturation: clamp(state.adjustments.saturation, -100, 100),
    },
    overlays: state.overlays
      .filter((overlay) => overlay.text.trim().length > 0)
      .slice(0, 30)
      .map((overlay) => ({
        ...overlay,
        text: overlay.text.trim().slice(0, 500),
        x: clamp(overlay.x, 0, 1),
        y: clamp(overlay.y, 0, 1),
        scale: clamp(overlay.scale, 0.5, 4),
        rotation: clamp(overlay.rotation, -180, 180),
      })),
    stickers: state.stickers.slice(0, 30),
    interactiveStickers: state.interactiveStickers.slice(0, 5),
    originalAudioVolume: clamp(state.originalAudioVolume, 0, 1),
    hiddenUserIds: [...new Set(state.hiddenUserIds)].slice(0, 500),
    music: state.music
      ? {
          ...state.music,
          startMs: Math.max(0, Math.floor(state.music.startMs)),
          durationMs: clamp(state.music.durationMs, 1000, 60000),
          volume: clamp(state.music.volume, 0, 1),
        }
      : null,
  };
  return normalized;
}
