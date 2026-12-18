export type ProfileGridOrderItem = {
  id?: string;
  is_pinned?: boolean | null;
  created_at?: string | null;
  createdAt?: string | null;
};

/** Instagram-style profile ordering: pinned items first, then newest uploads first. */
export function sortProfileGridPosts<T extends ProfileGridOrderItem>(
  items: readonly T[],
  pinnedFirst = true,
): T[] {
  return [...items].sort((a, b) => {
    if (pinnedFirst) {
      const pinDifference = Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned));
      if (pinDifference !== 0) return pinDifference;
    }
    const aDate = Date.parse(a.created_at ?? a.createdAt ?? "");
    const bDate = Date.parse(b.created_at ?? b.createdAt ?? "");
    const safeA = Number.isFinite(aDate) ? aDate : 0;
    const safeB = Number.isFinite(bDate) ? bDate : 0;
    return safeB - safeA;
  });
}
