/**
 * Uses the app's router history when an in-app previous screen exists.
 * Direct-entry pages fall back to their owning section instead of leaving Nexora.
 */
export function goBackOrFallback(
  back: () => void,
  fallback: () => void,
  historyState: unknown,
) {
  const index =
    historyState && typeof historyState === "object"
      ? (historyState as Record<string, unknown>).__TSR_index
      : undefined;

  if (typeof index === "number" && index > 0) back();
  else fallback();
}
