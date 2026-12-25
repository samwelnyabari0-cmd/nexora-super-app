import type { ChronoClip, ChronoTrack } from "./chrono-project";

/** Convert timeline time to the nearest legal frame at the project's frame rate. */
export function chronoSecondsToFrame(seconds: number, frameRate: number): number {
  const fps = Number.isFinite(frameRate) ? Math.max(1, Math.min(120, frameRate)) : 30;
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return Math.round(safeSeconds * fps);
}

/** Convert an integer frame position back to timeline seconds. */
export function chronoFrameToSeconds(frame: number, frameRate: number): number {
  const fps = Number.isFinite(frameRate) ? Math.max(1, Math.min(120, frameRate)) : 30;
  const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.floor(frame)) : 0;
  return safeFrame / fps;
}

function clipEndFrame(clip: ChronoClip, frameRate: number): number {
  return chronoSecondsToFrame(Math.max(0, clip.start) + Math.max(0, clip.duration), frameRate);
}

/**
 * The playback boundary follows the final visual clip. Audio-only projects use
 * their audio end as a fallback; long audio/captions never extend a video edit.
 */
export function getChronoTimelineEndFrame(tracks: ChronoTrack[], frameRate: number): number {
  const allClips = tracks.flatMap((track) => track.clips);
  // Text tracks are caption/title overlays and must not lengthen the underlying
  // video sequence. Only visual media tracks define the playback boundary.
  const visualClips = tracks
    .filter((track) => track.type === "video" || track.type === "overlay")
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type === "video" || clip.type === "image" || clip.type === "overlay");
  const boundaryClips = visualClips.length ? visualClips : allClips;
  return boundaryClips.reduce((end, clip) => Math.max(end, clipEndFrame(clip, frameRate)), 0);
}


export type ChronoKeyframeMarker = {
  time: number;
  properties: string[];
};

/** Group transform and effect-intensity keyframes into timeline marker positions. */
export function getChronoClipKeyframeMarkers(
  clip: Pick<ChronoClip, "duration" | "keyframes" | "effectLayers">,
): ChronoKeyframeMarker[] {
  const duration = Number.isFinite(clip.duration) ? Math.max(0, clip.duration) : 0;
  const grouped = new Map<number, Set<string>>();
  const add = (time: number, property: string) => {
    if (!Number.isFinite(time) || time < 0 || time > duration) return;
    const normalizedTime = Math.round(time * 1000) / 1000;
    const properties = grouped.get(normalizedTime) ?? new Set<string>();
    properties.add(property);
    grouped.set(normalizedTime, properties);
  };

  clip.keyframes?.forEach((frame) => add(frame.time, frame.property));
  clip.effectLayers?.forEach((layer) =>
    layer.keyframes?.forEach((frame) => add(frame.time, "effect intensity")),
  );

  return [...grouped.entries()]
    .sort(([left], [right]) => left - right)
    .map(([time, properties]) => ({ time, properties: [...properties] }));
}

/** Clamp a playhead to the sequence end, retaining the exact end position for UI display. */
export function clampChronoFrame(frame: number, endFrame: number): number {
  const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.floor(frame)) : 0;
  const safeEnd = Number.isFinite(endFrame) ? Math.max(0, Math.floor(endFrame)) : 0;
  return Math.min(safeFrame, safeEnd);
}


/** Convert a clip-local keyframe time to a clamped absolute timeline frame. */
export function getChronoKeyframeTimelineFrame(
  clipStart: number,
  markerTime: number,
  frameRate: number,
  endFrame: number,
): number {
  const safeStart = Number.isFinite(clipStart) ? Math.max(0, clipStart) : 0;
  const safeMarker = Number.isFinite(markerTime) ? Math.max(0, markerTime) : 0;
  return clampChronoFrame(chronoSecondsToFrame(safeStart + safeMarker, frameRate), endFrame);
}
