export type SavedCollections = Record<string, string[]>;

export function normalizeSavedCollections(value: unknown): SavedCollections {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, ids]) => name.trim() && name !== "All saved" && Array.isArray(ids))
      .map(([name, ids]) => [
        name,
        [...new Set(ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0))],
      ]),
  );
}

export function withSavedCollections(
  settings: Record<string, unknown> | null | undefined,
  collections: SavedCollections,
): Record<string, unknown> {
  return {
    ...(settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {}),
    saved_collections: normalizeSavedCollections(collections),
  };
}
