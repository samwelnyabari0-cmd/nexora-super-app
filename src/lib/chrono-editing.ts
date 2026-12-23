import type { ChronoClip, ChronoTrack } from "./chrono-project";

export function splitChronoClipAt(
  clip: ChronoClip,
  playhead: number,
  rightId: string,
  minimumSegment = 0.1,
): [ChronoClip, ChronoClip] | null {
  const leftDuration = playhead - clip.start;
  if (
    !Number.isFinite(playhead) ||
    leftDuration < minimumSegment ||
    leftDuration > clip.duration - minimumSegment
  ) return null;
  const speed = Math.max(0.01, clip.speed ?? 1);
  const splitTrim = Math.min(clip.trim.end, clip.trim.start + leftDuration * speed);
  if (splitTrim <= clip.trim.start || splitTrim >= clip.trim.end) return null;
  return [
    { ...clip, duration: leftDuration, trim: { ...clip.trim, end: splitTrim } },
    {
      ...clip,
      id: rightId,
      name: (clip.name || "Clip") + " · 2",
      start: playhead,
      duration: clip.duration - leftDuration,
      trim: { start: splitTrim, end: clip.trim.end },
    },
  ];
}

export function removeChronoClips(tracks: ChronoTrack[], ids: string[]): ChronoTrack[] {
  const selected = new Set(ids);
  return tracks.map((track) => ({
    ...track,
    clips: track.clips.filter((clip) => !selected.has(clip.id)),
  }));
}
