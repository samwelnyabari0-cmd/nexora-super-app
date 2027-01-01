export type CreatorRankable = { id: string; creatorId?: string | null };

/**
 * Rank relevant content without allowing one creator to occupy the entire
 * discovery surface. Missing creator IDs are treated as independent items.
 */
export function rankWithCreatorDiversity<T extends CreatorRankable>(
  items: T[],
  score: (item: T) => number,
  maxPerCreator = 2,
): T[] {
  if (!Number.isInteger(maxPerCreator) || maxPerCreator < 1) {
    throw new RangeError("maxPerCreator must be a positive integer");
  }
  const ranked = [...items].sort((left, right) => score(right) - score(left));
  const creatorCounts = new Map<string, number>();
  const seenIds = new Set<string>();
  const selected: T[] = [];

  for (const item of ranked) {
    if (!item.id || seenIds.has(item.id)) continue;
    const creatorKey = item.creatorId || `item:${item.id}`;
    const count = creatorCounts.get(creatorKey) ?? 0;
    if (count >= maxPerCreator) continue;
    seenIds.add(item.id);
    creatorCounts.set(creatorKey, count + 1);
    selected.push(item);
  }
  return selected;
}
