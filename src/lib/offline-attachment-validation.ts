import type { OfflineActionBlob } from "./offline-storage";

/** Reject malformed or cross-account blobs before an action and its blobs are persisted. */
export function validateOfflineActionBlobs(ownerId: string, blobs: OfflineActionBlob[]): void {
  const seen = new Set<string>();
  for (const item of blobs) {
    if (!item.id || seen.has(item.id)) throw new Error("Offline attachment contains a duplicate blob identifier.");
    seen.add(item.id);
    if (item.ownerId !== ownerId) throw new Error("Offline attachment owner does not match the queued account.");
    if (!item.bucket?.trim() || !item.path?.trim()) throw new Error("Offline attachment is missing its storage destination.");
    const segments = item.path.split("/");
    if (!item.path.startsWith(ownerId + "/") || segments.some((segment) => segment === ".." || segment === ".")) {
      throw new Error("Offline attachment must use an account-scoped storage path.");
    }
    if (!(item.blob instanceof Blob) || item.size !== item.blob.size) {
      throw new Error("Offline attachment size does not match its stored file.");
    }
  }
}
