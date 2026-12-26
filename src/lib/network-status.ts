export type NetworkStatusTarget = Pick<Window, "addEventListener" | "removeEventListener" | "navigator">;

/** Subscribe to the browser's real connectivity state, not a simulated toggle. */
export function subscribeToNetworkStatus(
  target: NetworkStatusTarget,
  onChange: (online: boolean) => void,
): () => void {
  const update = () => onChange(target.navigator.onLine);
  target.addEventListener("online", update);
  target.addEventListener("offline", update);
  update();
  return () => {
    target.removeEventListener("online", update);
    target.removeEventListener("offline", update);
  };
}
