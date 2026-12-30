export type SplitPart = 0 | 1;

export function getSplitPartAt(elapsedSeconds: number, splitAt: number | null): SplitPart {
  return splitAt !== null && elapsedSeconds >= splitAt ? 1 : 0;
}

export function getSplitSegments(durationSeconds: number, splitAt: number | null) {
  if (splitAt === null || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return [{ part: 0 as const, start: 0, end: Math.max(0, durationSeconds || 0) }];
  }
  const boundary = Math.min(durationSeconds - 0.1, Math.max(0.1, splitAt));
  return [
    { part: 0 as const, start: 0, end: boundary },
    { part: 1 as const, start: boundary, end: durationSeconds },
  ];
}
