/**
 * Decide whether a title's watch position is due for persistence.
 * Checkpoints are tracked independently per title so switching titles cannot
 * inherit another video's playback timestamp.
 */
export function shouldSaveWatchProgress(
  lastSavedAtByTitle: Record<string, number>,
  titleId: string,
  currentTime: number,
  intervalSeconds = 10,
): boolean {
  if (!titleId || !Number.isFinite(currentTime) || currentTime <= 0) return false;
  const interval = Number.isFinite(intervalSeconds) && intervalSeconds > 0 ? intervalSeconds : 10;
  const lastSavedAt = Number.isFinite(lastSavedAtByTitle[titleId]) ? lastSavedAtByTitle[titleId] : 0;
  return currentTime - lastSavedAt >= interval;
}
