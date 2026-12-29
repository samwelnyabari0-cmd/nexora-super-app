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
