import { createChronoProject, type ChronoProject, type ChronoTrack } from "./chrono-project";
import type { CutStudioTimelineClip } from "./cutstudio-timeline";

export type CutStudioChronoBridgeInput = {
  id: string;
  ownerId: string;
  title: string;
  assetId: string;
  mediaType: "video" | "image";
  sourceDuration: number;
  timelineClips: CutStudioTimelineClip[];
  caption?: string;
  captionStart?: number;
  captionEnd?: number;
  ratio?: "9:16" | "4:5" | "1:1" | "16:9";
};

const dimensions: Record<NonNullable<CutStudioChronoBridgeInput["ratio"]>, [number, number]> = {
  "9:16": [1080, 1920],
  "4:5": [864, 1080],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
};

export function createCutStudioChronoProject(input: CutStudioChronoBridgeInput): ChronoProject {
  if (!input.ownerId || !input.assetId || !input.id) {
    throw new Error("A saved project, owner and media asset are required.");
  }
  const clips = input.mediaType === "image"
    ? [{ id: input.id + "-image", sourceStart: 0, sourceEnd: 0 }]
    : input.timelineClips.length
      ? input.timelineClips
      : [{ id: input.id + "-video", sourceStart: 0, sourceEnd: input.sourceDuration }];
  let cursor = 0;
  const videoClips = clips.map((clip) => {
    const duration = input.mediaType === "image" ? 5 : Math.max(0.1, clip.sourceEnd - clip.sourceStart);
    const result = {
      id: clip.id,
      assetId: input.assetId,
      type: input.mediaType,
      src: "asset://" + input.assetId,
      name: input.title,
      start: cursor,
      duration,
      trim: { start: clip.sourceStart, end: clip.sourceEnd },
      filter: "original",
      speed: 1,
      volume: 1,
    } as const;
    cursor += duration;
    return result;
  });
  const overlayClips = input.caption?.trim() && (input.captionEnd ?? 0) > (input.captionStart ?? 0)
    ? [{
        id: input.id + "-caption",
        type: "text" as const,
        src: "",
        name: "Caption",
        text: input.caption,
        start: Math.max(0, input.captionStart ?? 0),
        duration: Math.max(0.1, (input.captionEnd ?? 0) - (input.captionStart ?? 0)),
        trim: { start: 0, end: Math.max(0.1, (input.captionEnd ?? 0) - (input.captionStart ?? 0)) },
        filter: "original",
      }]
    : [];
  const tracks: ChronoTrack[] = [
    { id: input.id + "-video-track", type: "video", name: "VIDEO 1", order: 0, muted: false, clips: videoClips },
    { id: input.id + "-overlay-track", type: "overlay", name: "CAPTIONS & OVERLAYS", order: 1, muted: false, clips: overlayClips },
    { id: input.id + "-audio-track", type: "audio", name: "AUDIO 1", order: 2, muted: false, clips: [] },
  ];
  const [width, height] = dimensions[input.ratio ?? "9:16"];
  const project = createChronoProject({
    id: input.id,
    ownerId: input.ownerId,
    title: input.title.replace(/\\.[^.]+$/, "") || "Motion Studio project",
    tracks,
  });
  return { ...project, duration: Math.max(cursor, ...overlayClips.map((clip) => clip.start + clip.duration), 0), width, height, updatedAt: Date.now() };
}
