export type MediaNetworkInformation = {
  saveData?: boolean;
  effectiveType?: string;
  type?: string;
};

/** Avoid speculative media downloads when the browser reports a constrained connection. */
export function shouldSkipBackgroundMediaPrefetch(connection?: MediaNetworkInformation | null): boolean {
  return Boolean(
    connection?.saveData ||
    connection?.type === "cellular" ||
    connection?.effectiveType === "slow-2g" ||
    connection?.effectiveType === "2g" ||
    connection?.effectiveType === "3g",
  );
}
