export type TimelineClipRange = { start: number; duration: number };

export type BeatAlignmentClip = TimelineClipRange;

/** The timeline ends at the latest clip edge, not at an arbitrary project constant. */
export function getTimelineDuration(clips: TimelineClipRange[], minimum = 0): number {
  return Math.max(minimum, ...clips.map((clip) => Math.max(0, clip.start) + Math.max(0, clip.duration)));
}

export type EditorTimelineClipRange = TimelineClipRange & { track?: string };

/** Keep the editor sequence bounded by its visual media; use other tracks only for audio-only drafts. */
export function getEditorTimelineDuration(clips: EditorTimelineClipRange[], minimum = 0): number {
  const videoClips = clips.filter((clip) => clip.track === "video");
  return getTimelineDuration(videoClips.length ? videoClips : clips, minimum);
}

/**
 * Suggest non-overlapping clip starts at the nearest forward beat.
 * Clips are processed in timeline order; if no beat fits, their earliest
 * legal position is used. If the sequence is too short to fit a clip after
 * earlier clips, its original position is preserved rather than truncating it.
 */
export function alignClipsToBeats(
  clips: BeatAlignmentClip[],
  beatTimes: number[],
  timelineEnd: number,
): number[] {
  const sorted = clips
    .map((clip, index) => ({ ...clip, index }))
    .sort((a, b) => a.start - b.start || a.index - b.index);
  const aligned = new Array<number>(clips.length);
  const validBeats = beatTimes.filter((time) => Number.isFinite(time) && time >= 0).sort((a, b) => a - b);
  const end = Number.isFinite(timelineEnd) ? Math.max(0, timelineEnd) : 0;
  let cursor = Math.max(0, sorted[0]?.start ?? 0);

  for (const clip of sorted) {
    const duration = Number.isFinite(clip.duration) ? Math.max(0, clip.duration) : 0;
    const latestStart = end - duration;

    if (latestStart < cursor) {
      aligned[clip.index] = Math.max(0, clip.start);
      cursor = Math.max(cursor, aligned[clip.index] + duration);
      continue;
    }

    const candidates = validBeats.filter((time) => time >= cursor - 1e-6 && time <= latestStart + 1e-6);
    const nearest = candidates.reduce<number | null>((best, time) => (
      best === null || Math.abs(time - clip.start) < Math.abs(best - clip.start) ? time : best
    ), null);
    const start = nearest ?? Math.max(cursor, Math.min(latestStart, Math.max(0, clip.start)));

    aligned[clip.index] = start;
    cursor = start + duration;
  }

  return aligned;
}
