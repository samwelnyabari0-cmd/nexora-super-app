export type ResumableDownloadStatus = "queued" | "downloading" | "paused" | "completed" | "failed";

export type ResumableDownloadJob = {
  id: string;
  url: string;
  metadata: Record<string, unknown>;
  status: ResumableDownloadStatus;
  pauseReason?: "user" | "offline" | "interrupted";
  bytesDownloaded: number;
  totalBytes: number | null;
  contentType: string;
  etag?: string;
  lastModified?: string;
  sha256?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
};

type DownloadChunk = { id: string; jobId: string; index: number; blob: Blob };
const DB_NAME = "nexora-resumable-downloads";
const DB_VERSION = 1;
export const MAX_RESUMABLE_DOWNLOAD_BYTES = 60 * 1024 * 1024;
const controllers = new Map<string, AbortController>();
const cancelled = new Set<string>();

export function isResumableDownloadActive(id: string): boolean {
  return controllers.has(id);
}


function openDownloadDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Persistent downloads are not supported in this browser."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("jobs")) db.createObjectStore("jobs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("chunks")) {
        const store = db.createObjectStore("chunks", { keyPath: "id" });
        store.createIndex("by-job", "jobId");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the download queue."));
    request.onblocked = () => reject(new Error("The download queue is busy in another NEXORA tab."));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Download progress could not be saved."));
    tx.onabort = () => reject(tx.error ?? new Error("Download progress was interrupted."));
  });
}

function emitUpdate(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nexora:download-jobs-updated"));
}

async function readJob(id: string): Promise<ResumableDownloadJob | null> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("jobs", "readonly");
    return await new Promise((resolve, reject) => {
      const request = tx.objectStore("jobs").get(id);
      request.onsuccess = () => resolve((request.result as ResumableDownloadJob | undefined) ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function writeJob(job: ResumableDownloadJob): Promise<void> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("jobs", "readwrite");
    tx.objectStore("jobs").put(job);
    await waitForTransaction(tx);
  } finally { db.close(); }
}

async function readChunks(id: string): Promise<DownloadChunk[]> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("chunks", "readonly");
    const request = tx.objectStore("chunks").index("by-job").getAll(id);
    const rows = await new Promise<DownloadChunk[]>((resolve, reject) => {
      request.onsuccess = () => resolve((request.result as DownloadChunk[]).sort((a, b) => a.index - b.index));
      request.onerror = () => reject(request.error);
    });
    return rows;
  } finally { db.close(); }
}

async function clearChunks(id: string): Promise<void> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("chunks", "readwrite");
    const store = tx.objectStore("chunks");
    const request = store.index("by-job").openCursor(IDBKeyRange.only(id));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
    await waitForTransaction(tx);
  } finally { db.close(); }
}

async function persistChunk(job: ResumableDownloadJob, index: number, blob: Blob): Promise<void> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction(["chunks", "jobs"], "readwrite");
    tx.objectStore("chunks").put({ id: job.id + ":" + index, jobId: job.id, index, blob } satisfies DownloadChunk);
    tx.objectStore("jobs").put(job);
    await waitForTransaction(tx);
  } finally { db.close(); }
}

export function parseContentRange(value: string | null): { start: number; end: number; total: number } | null {
  if (!value) return null;
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = Number(match[3]);
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && Number.isSafeInteger(total) && end >= start && total > end
    ? { start, end, total }
    : null;
}

export function isAutoResumeEligible(job: Pick<ResumableDownloadJob, "status" | "pauseReason">): boolean {
  return job.status === "paused" && (job.pauseReason === "offline" || job.pauseReason === "interrupted");
}

export function getDownloadResourceIdentity(url: string, metadata: Record<string, unknown>): string {
  return typeof metadata.resourceIdentity === "string" && metadata.resourceIdentity
    ? metadata.resourceIdentity
    : url;
}

export function canResumeDownload(
  offset: number,
  saved: Pick<ResumableDownloadJob, "etag" | "lastModified">,
  response: Pick<Response, "status" | "headers">,
): boolean {
  if (offset <= 0 || response.status !== 206) return false;
  const range = parseContentRange(response.headers.get("content-range"));
  if (!range || range.start !== offset) return false;
  const responseEtag = response.headers.get("etag");
  const responseModified = response.headers.get("last-modified");
  if (saved.etag) return !!responseEtag && responseEtag === saved.etag;
  if (saved.lastModified) return !!responseModified && responseModified === saved.lastModified;
  return false;
}

export async function listResumableDownloadJobs(): Promise<ResumableDownloadJob[]> {
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("jobs", "readonly");
    const rows = await new Promise<ResumableDownloadJob[]>((resolve, reject) => {
      const request = tx.objectStore("jobs").getAll();
      request.onsuccess = () => resolve(request.result as ResumableDownloadJob[]);
      request.onerror = () => reject(request.error);
    });
    let changed = false;
    const recovered = rows.map((job) => {
      if (job.status === "paused" && !job.pauseReason) {
        changed = true;
        return { ...job, pauseReason: "user" as const };
      }
      if (job.status !== "downloading" || controllers.has(job.id) || Date.now() - job.updatedAt < 30_000) return job;
      changed = true;
      return { ...job, status: "paused" as const, pauseReason: "interrupted" as const, updatedAt: Date.now() };
    });
    if (changed) {
      const write = db.transaction("jobs", "readwrite");
      const store = write.objectStore("jobs");
      recovered.forEach((job) => store.put(job));
      await waitForTransaction(write);
    }
    return recovered.sort((a, b) => b.updatedAt - a.updatedAt);
  } finally { db.close(); }
}

export async function getResumableDownloadJob(id: string): Promise<ResumableDownloadJob | null> {
  return readJob(id);
}

export async function pauseResumableDownload(id: string, reason: "user" | "offline" = "user"): Promise<void> {
  controllers.get(id)?.abort();
  const job = await readJob(id);
  if (job && job.status === "downloading") {
    await writeJob({ ...job, status: "paused", pauseReason: reason, updatedAt: Date.now() });
    emitUpdate();
  }
}

export async function cancelResumableDownload(id: string): Promise<void> {
  cancelled.add(id);
  controllers.get(id)?.abort();
  controllers.delete(id);
  await clearChunks(id);
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("jobs", "readwrite");
    tx.objectStore("jobs").delete(id);
    await waitForTransaction(tx);
  } finally { db.close(); }
  emitUpdate();
}

export async function finishResumableDownload(id: string): Promise<void> {
  await clearChunks(id);
  const db = await openDownloadDB();
  try {
    const tx = db.transaction("jobs", "readwrite");
    tx.objectStore("jobs").delete(id);
    await waitForTransaction(tx);
  } finally { db.close(); }
  emitUpdate();
}

export async function downloadResumableBlob(
  id: string,
  url: string,
  metadata: Record<string, unknown>,
  maxBytes = MAX_RESUMABLE_DOWNLOAD_BYTES,
): Promise<{ blob: Blob; sha256: string; contentType: string }> {
  cancelled.delete(id);
  const byteLimit = Math.min(MAX_RESUMABLE_DOWNLOAD_BYTES, Math.max(0, maxBytes));
  if (!byteLimit) throw new Error("There is no remaining Commute Pack space for this download.");
  const previous = await readJob(id);
  const previousIdentity = previous ? getDownloadResourceIdentity(previous.url, previous.metadata) : undefined;
  const nextIdentity = getDownloadResourceIdentity(url, metadata);
  let job: ResumableDownloadJob = previous ?? {
    id, url, metadata, status: "queued", bytesDownloaded: 0, totalBytes: null,
    contentType: "application/octet-stream", createdAt: Date.now(), updatedAt: Date.now(),
  };
  if (previous && previousIdentity !== nextIdentity) {
    await clearChunks(id);
    job = { ...job, url, metadata, status: "queued", pauseReason: undefined, bytesDownloaded: 0, totalBytes: null, etag: undefined, lastModified: undefined, sha256: undefined, error: undefined, updatedAt: Date.now() };
  } else {
    job = { ...job, url, metadata, status: "queued", pauseReason: undefined, error: undefined, updatedAt: Date.now() };
  }
  let chunks = await readChunks(id);
  let offset = chunks.reduce((sum, chunk) => sum + chunk.blob.size, 0);
  if (previous?.status === "completed" && previous.sha256 && previousIdentity === nextIdentity && offset === previous.bytesDownloaded) {
    const completedBlob = new Blob(chunks.map((chunk) => chunk.blob), { type: previous.contentType });
    const completedDigest = await crypto.subtle.digest("SHA-256", await completedBlob.arrayBuffer());
    const completedHash = Array.from(new Uint8Array(completedDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (completedBlob.size > 0 && completedHash === previous.sha256) {
      return { blob: completedBlob, sha256: completedHash, contentType: previous.contentType };
    }
    await clearChunks(id);
    chunks = [];
    offset = 0;
    job = { ...job, bytesDownloaded: 0, totalBytes: null, sha256: undefined, etag: undefined, lastModified: undefined };
  }
  if (offset > byteLimit) {
    await clearChunks(id);
    chunks = [];
    offset = 0;
    job = { ...job, bytesDownloaded: 0, etag: undefined, lastModified: undefined, sha256: undefined };
  }
  if (offset !== job.bytesDownloaded) {
    await clearChunks(id);
    chunks = [];
    offset = 0;
    job = { ...job, bytesDownloaded: 0, etag: undefined, lastModified: undefined };
  }
  if (offset && !job.etag && !job.lastModified) {
    await clearChunks(id);
    chunks = [];
    offset = 0;
    job = { ...job, bytesDownloaded: 0 };
  }
  const controller = new AbortController();
  controllers.set(id, controller);
  job = { ...job, status: "downloading", updatedAt: Date.now() };

  try {
    await writeJob(job);
    emitUpdate();
    const headers = new Headers();
    if (offset) {
      headers.set("Range", "bytes=" + offset + "-");
      // Avoid a non-safelisted If-Range header that can trigger CDN CORS preflight.
      // The returned 206 response is still rejected unless its validator matches.
    }
    let response = await fetch(url, { mode: "cors", credentials: "omit", headers, signal: controller.signal });
    if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? "The media link expired or is no longer available. Refresh the media and retry." : "The media file could not be downloaded.");
    let expectedResponseBytes: number | null = null;
    if (offset) {
      if (canResumeDownload(offset, job, response)) {
        const range = parseContentRange(response.headers.get("content-range"))!;
        expectedResponseBytes = range.end - range.start + 1;
        job = { ...job, totalBytes: range.total };
      } else if (response.status === 200) {
        await clearChunks(id);
        chunks = [];
        offset = 0;
        expectedResponseBytes = Number(response.headers.get("content-length")) || null;
        job = { ...job, bytesDownloaded: 0, totalBytes: expectedResponseBytes, etag: undefined, lastModified: undefined };
      } else {
        await clearChunks(id);
        chunks = [];
        offset = 0;
        job = { ...job, bytesDownloaded: 0, totalBytes: null, etag: undefined, lastModified: undefined };
        response = await fetch(url, { mode: "cors", credentials: "omit", signal: controller.signal });
        if (!response.ok) throw new Error("The media file could not be restarted safely.");
        const restartRange = response.status === 206 ? parseContentRange(response.headers.get("content-range")) : null;
        if (response.status === 206 && (!restartRange || restartRange.start !== 0)) throw new Error("The server returned an invalid restarted media range.");
        expectedResponseBytes = restartRange ? restartRange.end + 1 : Number(response.headers.get("content-length")) || null;
        job = { ...job, totalBytes: restartRange?.total ?? expectedResponseBytes };
      }
    } else {
      const range = response.status === 206 ? parseContentRange(response.headers.get("content-range")) : null;
      if (response.status === 206 && (!range || range.start !== 0)) throw new Error("The server returned an invalid media range.");
      expectedResponseBytes = range ? range.end + 1 : Number(response.headers.get("content-length")) || null;
      job = { ...job, totalBytes: range?.total ?? expectedResponseBytes };
    }

    const etag = response.headers.get("etag") || undefined;
    const lastModified = response.headers.get("last-modified") || undefined;
    if (!offset) job = { ...job, etag, lastModified };
    job = { ...job, contentType: response.headers.get("content-type") || job.contentType };
    if (job.totalBytes !== null && job.totalBytes > byteLimit) throw new Error("This download would exceed the remaining Commute Pack storage limit.");

    const reader = response.body?.getReader();
    if (!reader) throw new Error("This browser cannot stream this download safely. Try again in a supported browser.");
    let index = chunks.length;
    let downloaded = offset;
    let receivedThisResponse = 0;
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (cancelled.has(id)) throw new DOMException("Download cancelled", "AbortError");
      if (!result.value?.byteLength) continue;
      const safeBytes = new Uint8Array(result.value.byteLength);
      safeBytes.set(result.value);
      const part = new Blob([safeBytes.buffer], { type: job.contentType });
      downloaded += part.size;
      receivedThisResponse += part.size;
      if (downloaded > byteLimit) throw new Error("This download would exceed the remaining Commute Pack storage limit.");
      job = { ...job, bytesDownloaded: downloaded, totalBytes: job.totalBytes, updatedAt: Date.now() };
      await persistChunk(job, index++, part);
      emitUpdate();
    }
    if (expectedResponseBytes !== null && receivedThisResponse !== expectedResponseBytes) {
      throw new Error("The server returned an incomplete or inconsistent byte range. Resume to continue safely.");
    }
    if (job.totalBytes !== null && downloaded !== job.totalBytes) {
      throw new Error("The media download ended before the full file arrived. Resume to continue safely.");
    }
    const savedChunks = await readChunks(id);
    const blob = new Blob(savedChunks.map((chunk) => chunk.blob), { type: job.contentType });
    if (!blob.size) throw new Error("The downloaded media file is empty.");
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    job = { ...job, status: "completed", pauseReason: undefined, bytesDownloaded: blob.size, totalBytes: blob.size, sha256, updatedAt: Date.now(), error: undefined };
    await writeJob(job);
    emitUpdate();
    return { blob, sha256, contentType: job.contentType };
  } catch (reason) {
    if (cancelled.has(id)) throw new DOMException("Download cancelled", "AbortError");
    const current = await readJob(id);
    const aborted = reason instanceof DOMException && reason.name === "AbortError";
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const networkFailure = reason instanceof TypeError;
    const paused = aborted || offline || networkFailure;
    const pauseReason = current?.pauseReason === "user" || current?.pauseReason === "offline"
      ? current.pauseReason
      : offline || networkFailure ? "offline" : paused ? "interrupted" : undefined;
    if (current) await writeJob({
      ...current,
      status: paused ? "paused" : "failed",
      pauseReason,
      error: paused ? undefined : reason instanceof Error ? reason.message : "Download failed.",
      updatedAt: Date.now(),
    });
    emitUpdate();
    throw reason;
  } finally {
    if (controllers.get(id) === controller) controllers.delete(id);
  }
}
