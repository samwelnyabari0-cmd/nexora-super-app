export type TimelineClipRange = { start: number; duration: number };

/** The timeline ends at the latest clip edge, not at an arbitrary project constant. */
export function getTimelineDuration(clips: TimelineClipRange[], minimum = 0): number {
  return Math.max(minimum, ...clips.map((clip) => Math.max(0, clip.start) + Math.max(0, clip.duration)));
}
