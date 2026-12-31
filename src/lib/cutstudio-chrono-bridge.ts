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
  speed?: number;
  captionStyle?: "pop" | "box" | "clean";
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
  const speed = Math.min(4, Math.max(0.25, input.speed ?? 1));
  let cursor = 0;
  const videoClips = clips.map((clip) => {
    const sourceDuration = input.mediaType === "image" ? 5 : Math.max(0.1, clip.sourceEnd - clip.sourceStart);
    const duration = input.mediaType === "image" ? 5 : sourceDuration / speed;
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
      speed: input.mediaType === "image" ? 1 : speed,
      volume: 1,
    } as const;
    cursor += duration;
    return result;
  });
  const captionStart = Math.max(0, input.captionStart ?? 0);
  const captionEnd = Math.max(captionStart, input.captionEnd ?? 0);
  let timelineCursor = 0;
  const overlayClips = input.caption?.trim() && captionEnd > captionStart
    ? clips.flatMap((clip) => {
        const clipSourceStart = input.mediaType === "image" ? 0 : clip.sourceStart;
        const clipSourceEnd = input.mediaType === "image" ? 5 : clip.sourceEnd;
        const sourceLength = Math.max(0, clipSourceEnd - clipSourceStart);
        const clipPlaybackDuration = input.mediaType === "image" ? 5 : sourceLength / speed;
        const overlapStart = Math.max(captionStart, clipSourceStart);
        const overlapEnd = Math.min(captionEnd, clipSourceEnd);
        const result = overlapEnd > overlapStart
          ? [{
              id: input.id + "-caption-" + clip.id,
              type: "text" as const,
              src: "",
              name: "Caption",
              text: input.caption!.trim(),
              start: timelineCursor + (input.mediaType === "image" ? 0 : (overlapStart - clipSourceStart) / speed),
              duration: input.mediaType === "image" ? 5 : (overlapEnd - overlapStart) / speed,
              trim: { start: 0, end: input.mediaType === "image" ? 5 : (overlapEnd - overlapStart) / speed },
              filter: "original",
              textStyle: {
                fontSize: 28,
                color: "#ffffff",
                background: input.captionStyle === "box" ? "rgba(0,0,0,0.68)" : "transparent",
                align: "center" as const,
              },
            }]
          : [];
        timelineCursor += clipPlaybackDuration;
        return result;
      })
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
