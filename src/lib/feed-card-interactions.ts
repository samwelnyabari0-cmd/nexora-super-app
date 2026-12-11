/** Returns whether a double-tap should change the persistent Like state. */
export function shouldLikeOnDoubleTap(isLiked: boolean): boolean {
  return !isLiked;
}
