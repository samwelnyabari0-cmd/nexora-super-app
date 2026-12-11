/** Returns whether a double-tap should change the persistent Like state. */
export function shouldLikeOnDoubleTap(isLiked: boolean): boolean {
  return !isLiked;
}

/** Minimum viewport visibility required before a Home Feed video autoplays. */
export const FEED_VIDEO_ACTIVE_THRESHOLD = 0.7;
