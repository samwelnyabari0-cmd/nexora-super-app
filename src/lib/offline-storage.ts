import { validateOfflineActionBlobs } from "./offline-attachment-validation";
import { resolvePostMediaAsset } from "./post-media-resolver";
import {
  cancelResumableDownload,
  downloadResumableBlob,
  finishResumableDownload,
  getResumableDownloadJob,
  listResumableDownloadJobs,
  isAutoResumeEligible,
  pauseResumableDownload,
  type ResumableDownloadJob,
} from "./resumable-downloads";
export type OfflineMessageKind = "direct" | "group";

export type OfflineMessage = {
  id: string;
  ownerId: string;
  kind: OfflineMessageKind;
  conversationId: string;
  body: string;
  createdAt: number;
  retries: number;
  lastError?: string;
};

export type CommuteMediaItem = {
  id: string;
  title: string;
  mediaUrl: string;
  thumbnailUrl?: string | null;
  mediaStorageProvider?: "supabase" | "r2" | null;
  mediaStorageKey?: string | null;
  thumbnailStorageProvider?: "supabase" | "r2" | null;
  thumbnailStorageKey?: string | null;
  mediaType: "video" | "audio" | "image" | "document";
  contentType: "reel" | "video" | "lesson";
  savedAt: number;
  sizeBytes: number;
  thumbnailSizeBytes: number;
  offlineUrl: string;
  offlineThumbnailUrl?: string;
  cacheVersion?: number;
  pinnedAt?: number;
};

const DB_NAME = "nexora-offline-db";
const DB_VERSION = 4;
export const COMMUTE_CACHE = "nexora-commute-media-v1";
export const MAX_COMMUTE_PACK_BYTES = 150 * 1024 * 1024;
export const MAX_COMMUTE_ITEM_BYTES = 60 * 1024 * 1024;
export const MAX_COMMUTE_ITEMS = 15;

type OfflineDB = IDBDatabase;

type OfflineSnapshot<T> = { id: string; data: T; savedAt: number; expiresAt: number };

function openOfflineDB(): Promise<OfflineDB> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Offline storage is not supported in this browser."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("outbox")) {
        const store = db.createObjectStore("outbox", { keyPath: "id" });
        store.createIndex("by-owner-created", ["ownerId", "createdAt"]);
      }
      if (!db.objectStoreNames.contains("commute_pack")) {
        const store = db.createObjectStore("commute_pack", { keyPath: "id" });
        store.createIndex("by-savedAt", "savedAt");
      }
      if (!db.objectStoreNames.contains("snapshots")) {
        const store = db.createObjectStore("snapshots", { keyPath: "id" });
        store.createIndex("by-expiresAt", "expiresAt");
      }
      if (!db.objectStoreNames.contains("actions")) {
        const store = db.createObjectStore("actions", { keyPath: "id" });
        store.createIndex("by-owner-created", ["ownerId", "createdAt"]);
        store.createIndex("by-owner-status", ["ownerId", "status"]);
      }
      if (!db.objectStoreNames.contains("coordination_locks")) db.createObjectStore("coordination_locks", { keyPath: "name" });
      if (!db.objectStoreNames.contains("action_blobs")) {
        const store = db.createObjectStore("action_blobs", { keyPath: "id" });
        store.createIndex("by-owner", "ownerId");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline storage."));
    request.onblocked = () => reject(new Error("Offline storage is busy in another tab. Close other NEXORA tabs and retry."));
  });
}

type CommutePackLease = { name: string; owner: string; expiresAt: number };
const COMMUTE_PACK_LOCK = "commute-pack-write";
const COMMUTE_PACK_LEASE_MS = 30_000;
const COMMUTE_PACK_RENEW_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireCommutePackLease(owner: string): Promise<boolean> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("coordination_locks", "readwrite");
    const store = tx.objectStore("coordination_locks");
    const request = store.get(COMMUTE_PACK_LOCK);
    let acquired = false;
    request.onsuccess = () => {
      const current = request.result as CommutePackLease | undefined;
      if (!current || current.expiresAt <= Date.now() || current.owner === owner) {
        store.put({ name: COMMUTE_PACK_LOCK, owner, expiresAt: Date.now() + COMMUTE_PACK_LEASE_MS } satisfies CommutePackLease);
        acquired = true;
      }
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not coordinate offline storage."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline storage coordination was interrupted."));
    });
    return acquired;
  } finally { db.close(); }
}

async function releaseCommutePackLease(owner: string): Promise<void> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("coordination_locks", "readwrite");
    const store = tx.objectStore("coordination_locks");
    const request = store.get(COMMUTE_PACK_LOCK);
    request.onsuccess = () => {
      const current = request.result as CommutePackLease | undefined;
      if (current?.owner === owner) store.delete(COMMUTE_PACK_LOCK);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not release offline storage coordination."));
      tx.onabort = () => reject(tx.error ?? new Error("Could not release offline storage coordination."));
    });
  } finally { db.close(); }
}

/** Serialize Commute Pack mutations across tabs, with Web Locks first and an
 * IndexedDB lease fallback for browsers that do not expose navigator.locks. */
async function withCommutePackWriteLock<T>(work: () => Promise<T>): Promise<T> {
  const lockManager = typeof navigator !== "undefined"
    ? (navigator as Navigator & { locks?: { request<R>(name: string, options: { mode: "exclusive" }, callback: () => Promise<R>): Promise<R> } }).locks
    : undefined;
  if (lockManager?.request) {
    return lockManager.request(COMMUTE_PACK_LOCK, { mode: "exclusive" }, work);
  }

  const owner = (typeof crypto !== "undefined" && "randomUUID" in crypto)
    ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  while (!(await acquireCommutePackLease(owner))) await sleep(120 + Math.floor(Math.random() * 100));
  const heartbeat = setInterval(() => {
    void acquireCommutePackLease(owner).catch((error) => console.warn("NEXORA offline lock renewal failed:", error));
  }, COMMUTE_PACK_RENEW_MS);
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
    await releaseCommutePackLease(owner).catch((error) => console.warn("NEXORA offline lock release failed:", error));
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Offline storage request failed."));
  });
}


/** Persist non-sensitive, public feed metadata for a short offline window. */
export async function saveOfflineSnapshot<T>(id: string, data: T, ttlMs = 7 * 24 * 60 * 60 * 1000): Promise<void> {
  const db = await openOfflineDB();
  try {
    const now = Date.now();
    const transaction = db.transaction("snapshots", "readwrite");
    transaction.objectStore("snapshots").put({ id, data, savedAt: now, expiresAt: now + ttlMs } satisfies OfflineSnapshot<T>);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not save offline content."));
    });
  } finally {
    db.close();
  }
}

export async function getOfflineSnapshot<T>(id: string): Promise<T | null> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("snapshots", "readonly");
    const snapshot = await requestResult(transaction.objectStore("snapshots").get(id)) as OfflineSnapshot<T> | undefined;
    if (!snapshot || snapshot.expiresAt <= Date.now()) return null;
    return snapshot.data;
  } finally {
    db.close();
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function enqueueOfflineMessage(
  item: Omit<OfflineMessage, "createdAt" | "retries">,
): Promise<void> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("outbox", "readwrite");
    transaction.objectStore("outbox").put({
      ...item,
      createdAt: Date.now(),
      retries: 0,
    } satisfies OfflineMessage);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not save the queued message."));
    });
  } finally {
    db.close();
  }

  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      const syncRegistration = registration as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      await syncRegistration.sync?.register("nexora-outbox-sync");
    } catch {
      // The app's online event is the reliable fallback on browsers without Background Sync.
    }
  }
}

export async function getQueuedMessages(
  ownerId: string,
  kind?: OfflineMessageKind,
  conversationId?: string,
): Promise<OfflineMessage[]> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("outbox", "readonly");
    const items = await requestResult(transaction.objectStore("outbox").getAll()) as OfflineMessage[];
    return items
      .filter((item) => item.ownerId === ownerId)
      .filter((item) => !kind || item.kind === kind)
      .filter((item) => !conversationId || item.conversationId === conversationId)
      .sort((a, b) => a.createdAt - b.createdAt);
  } finally {
    db.close();
  }
}

export async function removeQueuedMessage(id: string): Promise<void> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("outbox", "readwrite");
    transaction.objectStore("outbox").delete(id);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not remove the sent message from offline storage."));
    });
  } finally {
    db.close();
  }
}

function mediaCacheUrl(id: string, asset: "media" | "thumbnail", version = Date.now()): string {
  const safeId = encodeURIComponent(id);
  const url = new URL("/__nexora_offline__/" + safeId + "/" + asset, window.location.origin);
  url.searchParams.set("v", String(version));
  return url.toString();
}

export function isCommuteMediaMimeCompatible(mediaType: CommuteMediaItem["mediaType"], mimeType: string): boolean {
  const normalized = mimeType.toLowerCase().split(";")[0].trim();
  if (!normalized || normalized === "application/octet-stream") return true;
  const expectedPrefix = mediaType === "video" ? "video/"
    : mediaType === "audio" ? "audio/"
      : mediaType === "image" ? "image/" : "";
  return !expectedPrefix || normalized.startsWith(expectedPrefix);
}

const activeCommuteSaves = new Map<string, Promise<{ item: CommuteMediaItem; totalBytes: number }>>();
let commuteSaveQueue: Promise<void> = Promise.resolve();

export type CommutePackUsage = {
  packBytes: number;
  itemCount: number;
  packLimitBytes: number;
  itemLimit: number;
  deviceUsageBytes: number | null;
  deviceQuotaBytes: number | null;
  persistent: boolean | null;
};

export async function getCommutePackUsage(): Promise<CommutePackUsage> {
  const items = await listCommutePack();
  const packBytes = items.reduce((sum, item) => sum + item.sizeBytes + item.thumbnailSizeBytes, 0);
  let deviceUsageBytes: number | null = null;
  let deviceQuotaBytes: number | null = null;
  let persistent: boolean | null = null;
  if (typeof navigator !== "undefined" && navigator.storage) {
    try {
      const estimate = await navigator.storage.estimate();
      deviceUsageBytes = typeof estimate.usage === "number" ? estimate.usage : null;
      deviceQuotaBytes = typeof estimate.quota === "number" ? estimate.quota : null;
    } catch {
      // Storage estimates are advisory and must not block offline playback or downloads.
    }
    try {
      if (navigator.storage.persisted) persistent = await navigator.storage.persisted();
    } catch {
      // Persistence status is not supported consistently across browsers.
    }
  }
  return {
    packBytes,
    itemCount: items.length,
    packLimitBytes: MAX_COMMUTE_PACK_BYTES,
    itemLimit: MAX_COMMUTE_ITEMS,
    deviceUsageBytes,
    deviceQuotaBytes,
    persistent,
  };
}

async function saveCommuteMediaInternal(
  input: Omit<CommuteMediaItem, "savedAt" | "sizeBytes" | "thumbnailSizeBytes" | "offlineUrl" | "offlineThumbnailUrl" | "cacheVersion">,
): Promise<{ item: CommuteMediaItem; totalBytes: number }> {
  if (!("caches" in window) || !navigator.onLine) {
    throw new Error("Connect to the internet before saving content for offline use.");
  }
  if (!input.mediaUrl || !/^https?:\/\//i.test(input.mediaUrl)) {
    throw new Error("This content does not have a downloadable media file.");
  }

  await requestPersistentStorage();
  const cache = await caches.open(COMMUTE_CACHE);
  const existing = await listCommutePack();
  const existingItem = existing.find((item) => item.id === input.id);
  const existingBytes = existing.reduce((total, item) => total + item.sizeBytes + item.thumbnailSizeBytes, 0);
  if (existingItem?.offlineUrl) {
    const sameStorageObject = input.mediaStorageKey
      ? existingItem.mediaStorageKey === input.mediaStorageKey
        && (existingItem.mediaStorageProvider ?? "storage") === (input.mediaStorageProvider ?? "storage")
      : !existingItem.mediaStorageKey && existingItem.mediaUrl === input.mediaUrl;
    if (sameStorageObject && await cache.match(existingItem.offlineUrl)) {
      return { item: existingItem, totalBytes: existingBytes };
    }
  }
  const nextCount = existing.length + (existingItem ? 0 : 1);
  if (nextCount > MAX_COMMUTE_ITEMS) throw new Error("Your Commute Pack is full. Remove an item before adding another.");
  const replaceBytes = (existingItem?.sizeBytes ?? 0) + (existingItem?.thumbnailSizeBytes ?? 0);
  const downloadJobs = await listResumableDownloadJobs();
  const currentJob = downloadJobs.find((job) => job.id === input.id);
  const currentReservedBytes = currentJob?.bytesDownloaded ?? 0;
  const otherReservedBytes = downloadJobs
    .filter((job) => job.id !== input.id)
    .reduce((total, job) => total + job.bytesDownloaded, 0);
  const remainingPackBytes = Math.max(0, MAX_COMMUTE_PACK_BYTES - (existingBytes - replaceBytes + otherReservedBytes + currentReservedBytes));
  let thumbnailBlob: Blob | null = null;
  if (input.thumbnailStorageProvider || input.thumbnailStorageKey) {
    const freshThumbnailUrl = await resolvePostMediaAsset({
      postId: input.id,
      asset: "thumbnail",
      value: input.thumbnailUrl ?? null,
      provider: input.thumbnailStorageProvider,
      storageKey: input.thumbnailStorageKey ?? null,
      expiresIn: 3600,
    });
    if (freshThumbnailUrl) input = { ...input, thumbnailUrl: freshThumbnailUrl };
  }
  if (input.thumbnailUrl) {
    try {
      const response = await fetch(input.thumbnailUrl, { mode: "cors", credentials: "omit" });
      if (response.ok) {
        const candidate = await response.blob();
        if (candidate.size <= 2 * 1024 * 1024 && candidate.size < remainingPackBytes) thumbnailBlob = candidate;
      }
    } catch {
      // A thumbnail is optional; the media itself can still be saved.
    }
  }
  const maxMediaBytes = Math.min(
    MAX_COMMUTE_ITEM_BYTES,
    (currentJob?.bytesDownloaded ?? 0) + Math.max(0, remainingPackBytes - (thumbnailBlob?.size ?? 0)),
  );
  if (!maxMediaBytes) throw new Error("Your Commute Pack has no remaining storage. Remove an item or choose a smaller file.");
  const resourceIdentity = input.mediaStorageKey
    ? (input.mediaStorageProvider || "storage") + ":" + input.mediaStorageKey + ":media"
    : input.mediaStorageProvider
      ? input.mediaStorageProvider + ":" + input.id + ":media"
      : input.mediaUrl;
  const downloadMetadata = { ...input, resourceIdentity } as unknown as Record<string, unknown>;
  let download: Awaited<ReturnType<typeof downloadResumableBlob>>;
  try {
    download = await downloadResumableBlob(input.id, input.mediaUrl, downloadMetadata, maxMediaBytes);
  } catch (reason) {
    const expired = reason instanceof Error && /expired|no longer available/i.test(reason.message);
    if (!expired || (!input.mediaStorageProvider && !input.mediaStorageKey)) throw reason;
    const freshUrl = await resolvePostMediaAsset({
      postId: input.id,
      asset: "media",
      value: input.mediaUrl,
      provider: input.mediaStorageProvider,
      storageKey: input.mediaStorageKey ?? null,
      expiresIn: 3600,
    });
    if (!freshUrl || freshUrl === input.mediaUrl) throw reason;
    input = { ...input, mediaUrl: freshUrl };
    download = await downloadResumableBlob(
      input.id,
      input.mediaUrl,
      { ...input, resourceIdentity } as unknown as Record<string, unknown>,
      maxMediaBytes,
    );
  }
  const { blob: mediaBlob, sha256: mediaSha256 } = download;
  if (!mediaBlob.size) throw new Error("The downloaded media file is empty.");
  if (mediaBlob.size > MAX_COMMUTE_ITEM_BYTES) {
    throw new Error("This file is larger than the 60 MB offline item limit.");
  }
  if (!isCommuteMediaMimeCompatible(input.mediaType, mediaBlob.type)) {
    throw new Error("The downloaded file type does not match this media item.");
  }

  const nextBytes = existingBytes - replaceBytes + mediaBlob.size + (thumbnailBlob?.size ?? 0);
  if (nextBytes > MAX_COMMUTE_PACK_BYTES) throw new Error("This would exceed the 150 MB Commute Pack limit. Remove an item or choose a smaller file.");

  // Check the browser's own quota as well as the NEXORA pack budget. Estimates
  // are advisory; the Cache API write below remains the final quota authority.
  if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.quota === "number" && typeof estimate.usage === "number") {
        const freeBytes = Math.max(0, estimate.quota - estimate.usage);
        const requiredBytes = mediaBlob.size + (thumbnailBlob?.size ?? 0);
        if (freeBytes < requiredBytes) {
          throw new Error("This device does not have enough available browser storage. Remove an offline download or free device space.");
        }
      }
    } catch (reason) {
      if (reason instanceof Error && reason.message.includes("not have enough")) throw reason;
      // Unsupported storage estimates must not block a download.
    }
  }

  const cacheVersion = Date.now();
  const offlineUrl = mediaCacheUrl(input.id, "media", cacheVersion);
  const offlineThumbnailUrl = thumbnailBlob ? mediaCacheUrl(input.id, "thumbnail", cacheVersion) : undefined;
  const item: CommuteMediaItem = {
    ...input,
    savedAt: cacheVersion,
    sizeBytes: mediaBlob.size,
    thumbnailSizeBytes: thumbnailBlob?.size ?? 0,
    offlineUrl,
    offlineThumbnailUrl,
    cacheVersion,
  };

  // Write to versioned cache keys first, then atomically switch the IndexedDB
  // manifest. If either write or the manifest commit fails, retain the old
  // download and remove only the new cache entries.
  let mediaWritten = false;
  let thumbnailWritten = false;
  try {
    await cache.put(offlineUrl, new Response(mediaBlob, {
      headers: { "Content-Type": mediaBlob.type || "application/octet-stream" },
    }));
    mediaWritten = true;
    const cachedMedia = await cache.match(offlineUrl);
    if (!cachedMedia) throw new Error("The downloaded file could not be verified in offline storage.");
    const cachedBlob = await cachedMedia.blob();
    const cachedDigest = await crypto.subtle.digest("SHA-256", await cachedBlob.arrayBuffer());
    const cachedSha256 = Array.from(new Uint8Array(cachedDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (cachedBlob.size !== mediaBlob.size || cachedSha256 !== mediaSha256) {
      throw new Error("Offline storage integrity verification failed. The previous saved version was preserved.");
    }
    if (offlineThumbnailUrl && thumbnailBlob) {
      await cache.put(offlineThumbnailUrl, new Response(thumbnailBlob, {
        headers: { "Content-Type": thumbnailBlob.type || "image/jpeg" },
      }));
      thumbnailWritten = true;
    }

    const db = await openOfflineDB();
    try {
      const transaction = db.transaction("commute_pack", "readwrite");
      transaction.objectStore("commute_pack").put(item);
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("Could not save this item."));
      });
    } finally {
      db.close();
    }
  } catch (reason) {
    if (mediaWritten) await cache.delete(offlineUrl).catch(() => false);
    if (thumbnailWritten && offlineThumbnailUrl) await cache.delete(offlineThumbnailUrl).catch(() => false);
    throw reason;
  }

  // The new manifest is now durable. Only now release the replaced version.
  if (existingItem?.offlineUrl && existingItem.offlineUrl !== offlineUrl) {
    await cache.delete(existingItem.offlineUrl).catch(() => false);
  }
  if (existingItem?.offlineThumbnailUrl && existingItem.offlineThumbnailUrl !== offlineThumbnailUrl) {
    await cache.delete(existingItem.offlineThumbnailUrl).catch(() => false);
  }
  await finishResumableDownload(input.id);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nexora:offline-pack-updated"));
  return { item, totalBytes: nextBytes };
}

export function saveCommuteMedia(
  input: Omit<CommuteMediaItem, "savedAt" | "sizeBytes" | "thumbnailSizeBytes" | "offlineUrl" | "offlineThumbnailUrl" | "cacheVersion">,
): Promise<{ item: CommuteMediaItem; totalBytes: number }> {
  const existing = activeCommuteSaves.get(input.id);
  if (existing) return existing;
  const task = commuteSaveQueue.then(() => withCommutePackWriteLock(() => saveCommuteMediaInternal(input))).finally(() => {
    if (activeCommuteSaves.get(input.id) === task) activeCommuteSaves.delete(input.id);
  });
  commuteSaveQueue = task.then(() => undefined, () => undefined);
  activeCommuteSaves.set(input.id, task);
  return task;
}

export async function listCommuteDownloadJobs(): Promise<ResumableDownloadJob[]> {
  return listResumableDownloadJobs();
}

export async function pauseCommuteDownload(id: string): Promise<void> {
  return pauseResumableDownload(id);
}

export async function cancelCommuteDownload(id: string): Promise<void> {
  return cancelResumableDownload(id);
}

export async function resumeCommuteDownload(id: string): Promise<{ item: CommuteMediaItem; totalBytes: number }> {
  const job = await getResumableDownloadJob(id);
  if (!job) throw new Error("This download is no longer in the queue.");
  const storedInput = { ...job.metadata };
  delete storedInput.resourceIdentity;
  let input = storedInput as unknown as Omit<CommuteMediaItem, "savedAt" | "sizeBytes" | "thumbnailSizeBytes" | "offlineUrl" | "offlineThumbnailUrl" | "cacheVersion">;
  if (input.mediaStorageProvider || input.mediaStorageKey) {
    const freshUrl = await resolvePostMediaAsset({
      postId: input.id,
      asset: "media",
      value: input.mediaUrl,
      provider: input.mediaStorageProvider,
      storageKey: input.mediaStorageKey,
      expiresIn: 3600,
    });
    if (freshUrl) input = { ...input, mediaUrl: freshUrl };
  }
  return saveCommuteMedia(input);
}

export async function pauseOfflineCommuteDownloads(): Promise<void> {
  try {
    const jobs = await listResumableDownloadJobs();
    for (const job of jobs) {
      if (job.status === "downloading" && isResumableDownloadActive(job.id)) {
        await pauseResumableDownload(job.id, "offline");
      }
    }
  } catch (error) {
    console.warn("NEXORA could not persist download pauses while going offline:", error);
  }
}

let interruptedResumePromise: Promise<void> | null = null;

export async function resumeInterruptedCommuteDownloads(): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.onLine || interruptedResumePromise) return;
  const task = (async () => {
    try {
      const jobs = await listResumableDownloadJobs();
      for (const job of jobs) {
        if (!isAutoResumeEligible(job)) continue;
        if (!navigator.onLine) break;
        await resumeCommuteDownload(job.id).catch(() => undefined);
      }
    } catch (error) {
      console.warn("NEXORA could not recover interrupted downloads yet:", error);
    }
  })();
  interruptedResumePromise = task;
  try {
    await task;
  } finally {
    if (interruptedResumePromise === task) interruptedResumePromise = null;
  }
}

export async function listCommutePack(): Promise<CommuteMediaItem[]> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("commute_pack", "readonly");
    const items = await requestResult(transaction.objectStore("commute_pack").getAll()) as CommuteMediaItem[];
    return items.sort((a, b) => b.savedAt - a.savedAt);
  } finally {
    db.close();
  }
}

export function getEvictableCommuteItems(items: CommuteMediaItem[]): CommuteMediaItem[] {
  return items.filter((item) => !item.pinnedAt);
}

async function setCommuteMediaPinnedInternal(id: string, pinned: boolean): Promise<void> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("commute_pack", "readwrite");
    const store = tx.objectStore("commute_pack");
    const request = store.get(id);
    request.onsuccess = () => {
      const item = request.result as CommuteMediaItem | undefined;
      if (item) store.put({ ...item, pinnedAt: pinned ? Date.now() : undefined });
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Could not update the offline pin."));
    });
  } finally { db.close(); }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nexora:offline-pack-updated"));
}

export function setCommuteMediaPinned(id: string, pinned: boolean): Promise<void> {
  return withCommutePackWriteLock(() => setCommuteMediaPinnedInternal(id, pinned));
}

async function clearUnpinnedCommuteMediaInternal(): Promise<number> {
  const evictable = getEvictableCommuteItems(await listCommutePack());
  for (const item of evictable) await removeCommuteMediaInternal(item.id);
  return evictable.length;
}

export function clearUnpinnedCommuteMedia(): Promise<number> {
  return withCommutePackWriteLock(clearUnpinnedCommuteMediaInternal);
}

async function removeCommuteMediaInternal(id: string): Promise<void> {
  const item = (await listCommutePack()).find((entry) => entry.id === id);
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("commute_pack", "readwrite");
    transaction.objectStore("commute_pack").delete(id);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not remove this offline item."));
    });
  } finally {
    db.close();
  }
  // Remove the index first so a cache cleanup failure cannot leave a broken
  // download visible in the user's offline pack.
  if (item && "caches" in window) {
    const cache = await caches.open(COMMUTE_CACHE);
    await cache.delete(item.offlineUrl);
    if (item.offlineThumbnailUrl) await cache.delete(item.offlineThumbnailUrl);
  }
}

export function removeCommuteMedia(id: string): Promise<void> {
  return withCommutePackWriteLock(() => removeCommuteMediaInternal(id));
}

async function clearCommutePackInternal(): Promise<void> {
  const db = await openOfflineDB();
  try {
    const transaction = db.transaction("commute_pack", "readwrite");
    transaction.objectStore("commute_pack").clear();
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not clear the offline pack."));
    });
  } finally {
    db.close();
  }
  if ("caches" in window) await caches.delete(COMMUTE_CACHE);
}

export function clearCommutePack(): Promise<void> {
  return withCommutePackWriteLock(clearCommutePackInternal);
}

export function formatOfflineBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export type OfflineActionKind = "post.create" | "post.like" | "post.unlike" | "post.bookmark" | "post.unbookmark" | "post.comment" | "post.repost" | "post.unrepost" | "draft.upsert" | "draft.delete" | "message.direct" | "message.group";
export type OfflineActionStatus = "pending" | "syncing" | "conflict" | "synced";
export type OfflineAction = {
  id: string; ownerId: string; kind: OfflineActionKind; payload: Record<string, unknown>;
  blobIds: string[]; createdAt: number; updatedAt: number; attempts: number;
  nextAttemptAt: number; status: OfflineActionStatus; lastError?: string; serverId?: string;
};
export type OfflineActionBlob = { id: string; ownerId: string; blob: Blob; name: string; mimeType: string; size: number; bucket?: string; path?: string };
export { validateOfflineActionBlobs } from "./offline-attachment-validation";

export function resolveOfflineActionBlobIds(existingBlobIds: string[] | undefined, incomingBlobIds: string[]): string[] {
  return incomingBlobIds.length ? incomingBlobIds : existingBlobIds ?? [];
}

export async function enqueueOfflineAction(input: Pick<OfflineAction, "id" | "ownerId" | "kind" | "payload"> & { blobs?: OfflineActionBlob[] }): Promise<OfflineAction> {
  validateOfflineActionBlobs(input.ownerId, input.blobs ?? []);
  const db = await openOfflineDB();
  const now = Date.now();
  let action: OfflineAction | null = null;
  try {
    const transaction = db.transaction(["actions", "action_blobs"], "readwrite");
    const actionStore = transaction.objectStore("actions");
    const blobStore = transaction.objectStore("action_blobs");
    const existingRequest = actionStore.get(input.id);
    existingRequest.onsuccess = () => {
      const existing = existingRequest.result as OfflineAction | undefined;
      const incomingBlobIds = (input.blobs ?? []).map((blob) => blob.id);
      const existingOwned = existing?.ownerId === input.ownerId ? existing : undefined;
      const blobIds = resolveOfflineActionBlobIds(existingOwned?.blobIds, incomingBlobIds);
      action = {
        id: input.id,
        ownerId: input.ownerId,
        kind: input.kind,
        payload: input.payload,
        blobIds,
        createdAt: existingOwned?.createdAt ?? now,
        updatedAt: now,
        attempts: existingOwned?.attempts ?? 0,
        nextAttemptAt: now,
        status: "pending",
      };
      if (input.blobs?.length) {
        for (const oldId of existingOwned?.blobIds ?? []) {
          if (!incomingBlobIds.includes(oldId)) blobStore.delete(oldId);
        }
        for (const blob of input.blobs) blobStore.put(blob);
      }
      actionStore.put(action);
    };
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not persist this offline action."));
    });
    if (!action) throw new Error("Could not persist this offline action.");
    if (typeof window !== "undefined") window.dispatchEvent(new Event("nexora:offline-action-enqueued"));
    return action;
  } finally { db.close(); }
}

export async function getOfflineActions(ownerId: string): Promise<OfflineAction[]> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("actions", "readonly");
    const items = await requestResult(tx.objectStore("actions").getAll()) as OfflineAction[];
    return items.filter((item) => item.ownerId === ownerId).sort((a, b) => a.createdAt - b.createdAt);
  } finally { db.close(); }
}

export async function getReadyOfflineActions(ownerId: string, now = Date.now()): Promise<OfflineAction[]> {
  return (await getOfflineActions(ownerId)).filter((item) =>
    (item.status === "pending" || item.status === "syncing") && item.nextAttemptAt <= now);
}

export async function getOfflineActionBlob(ownerId: string, blobId: string): Promise<OfflineActionBlob | null> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("action_blobs", "readonly");
    const blob = await requestResult(tx.objectStore("action_blobs").get(blobId)) as OfflineActionBlob | undefined;
    return blob?.ownerId === ownerId ? blob : null;
  } finally { db.close(); }
}

export async function updateOfflineAction(id: string, patch: Partial<Pick<OfflineAction, "status" | "attempts" | "nextAttemptAt" | "lastError" | "serverId" | "payload">>): Promise<void> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction("actions", "readwrite");
    const store = tx.objectStore("actions");
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result as OfflineAction | undefined;
      if (current) store.put({ ...current, ...patch, updatedAt: Date.now() } satisfies OfflineAction);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Could not update the offline action."));
    });
  } finally { db.close(); }
}

export async function removeOfflineAction(id: string): Promise<void> {
  const db = await openOfflineDB();
  try {
    const tx = db.transaction(["actions", "action_blobs"], "readwrite");
    const store = tx.objectStore("actions");
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result as OfflineAction | undefined;
      store.delete(id);
      for (const blobId of current?.blobIds ?? []) tx.objectStore("action_blobs").delete(blobId);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Could not remove the completed offline action."));
    });
  } finally { db.close(); }
}

export function getOfflineRetryDelay(attempt: number): number {
  const exponential = Math.min(60 * 60 * 1000, 1000 * 2 ** Math.max(0, attempt));
  return Math.round(exponential * (0.8 + Math.random() * 0.4));
}
