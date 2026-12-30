export type FeedSessionCursorRow = {
  session_position: number;
  has_more: boolean;
};

export function readFeedSessionCursor(
  rows: readonly FeedSessionCursorRow[],
  currentPosition = 0,
): { position: number; hasMore: boolean } {
  if (rows.length === 0) return { position: currentPosition, hasMore: false };

  const nextPosition = Number(rows[rows.length - 1].session_position);
  if (!Number.isSafeInteger(nextPosition) || nextPosition <= currentPosition) {
    throw new Error("Feed session returned a non-advancing position.");
  }

  return {
    position: nextPosition,
    hasMore: Boolean(rows[rows.length - 1].has_more),
  };
}

export function appendUniqueFeedPosts<T extends { id: string }>(
  current: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set(current.map((post) => post.id));
  const additions: T[] = [];

  for (const post of incoming) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    additions.push(post);
  }

  return [...current, ...additions];
}

export function isFeedSessionCurrent(
  requestSessionId: string,
  activeSessionId: string | null,
): boolean {
  return activeSessionId === requestSessionId;
}

export function shouldRefreshFeedSnapshot(eventType: string): boolean {
  // New inserts are announced to Home; keep the current viewer session fixed until explicit refresh.
  return eventType !== "INSERT";
}


export type FeedVisibilitySample = { id: string; ratio: number; isIntersecting: boolean };

/** Choose a Reel candidate from current visibility samples. */
export function chooseStableVisibleFeedItem(
  samples: readonly FeedVisibilitySample[],
  currentId: string | null,
  activationThreshold = 0.65,
  retentionThreshold = 0.35,
  switchAdvantage = 0.15,
): string | null {
  const best = samples
    .filter((sample) => sample.isIntersecting && sample.ratio >= activationThreshold)
    .sort((a, b) => b.ratio - a.ratio)[0];
  if (!best) return currentId;
  const current = samples.find((sample) => sample.id === currentId);
  if (
    currentId &&
    best.id !== currentId &&
    current?.isIntersecting &&
    current.ratio >= retentionThreshold &&
    best.ratio < current.ratio + switchAdvantage
  ) return currentId;
  return best.id;
}

/** Newly published posts start a fresh Home feed snapshot; edits and deletes do not. */
export function shouldRotateFeedSession(eventType: string): boolean {
  return eventType === "INSERT";
}
