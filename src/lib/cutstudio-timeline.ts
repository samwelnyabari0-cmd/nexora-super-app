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
  throw new Error("Timeline split is not implemented");
}

export function duplicateCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
  createId: () => string,
): CutStudioTimelineClip[] {
  throw new Error("Timeline duplicate is not implemented");
}

export function deleteCutStudioClip(
  clips: CutStudioTimelineClip[],
  clipId: string,
): CutStudioTimelineClip[] {
  throw new Error("Timeline delete is not implemented");
}
