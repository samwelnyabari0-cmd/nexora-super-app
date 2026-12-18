/** Returns whether a double-tap should change the persistent Like state. */
export function shouldLikeOnDoubleTap(isLiked: boolean): boolean {
  return !isLiked;
}

/** Returns whether two taps fall within the double-tap interaction window. */
export function isDoubleTap(lastTapAt: number | null, now: number, thresholdMs = 320): boolean {
  return lastTapAt !== null && now - lastTapAt >= 0 && now - lastTapAt <= thresholdMs;
}

/** Minimum viewport visibility required before a Home Feed video autoplays. */
export const FEED_VIDEO_ACTIVE_THRESHOLD = 0.7;
