export type CutStudioTimelineClip = {
  id: string;
  sourceStart: number;
  sourceEnd: number;
};

export function splitCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
  splitAt: number,
  createId: () => string,
): CutStudioTimelineClip[] {
  const index = clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return clips;
  const clip = clips[index];
  if (!Number.isFinite(splitAt) || splitAt <= clip.sourceStart || splitAt >= clip.sourceEnd) return clips;
  const left = { ...clip, sourceEnd: splitAt };
  const right = { ...clip, id: createId(), sourceStart: splitAt };
  return [...clips.slice(0, index), left, right, ...clips.slice(index + 1)];
}

export function duplicateCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
  createId: () => string,
): CutStudioTimelineClip[] {
  const index = clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return clips;
  const duplicate = { ...clips[index], id: createId() };
  return [...clips.slice(0, index + 1), duplicate, ...clips.slice(index + 1)];
}

export function deleteCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
): CutStudioTimelineClip[] {
  const index = clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return clips;
  return clips.filter((clip) => clip.id !== clipId);
}

export function moveCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
  offset: -1 | 1,
): CutStudioTimelineClip[] {
  const index = clips.findIndex((clip) => clip.id === clipId);
  const nextIndex = index + offset;
  if (index < 0 || nextIndex < 0 || nextIndex >= clips.length) return clips;
  const next = [...clips];
  [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
  return next;
}
