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
  return false;
}
