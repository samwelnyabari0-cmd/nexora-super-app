export type LocalCreatorDraft = {
  id: string;
  ownerId: string;
  caption: string;
  tags: string[];
  audience: "public" | "private";
  filter: string;
  format: string;
  mediaType?: string;
  contentType: string;
  mediaFiles: Blob[];
  cover?: Blob | null;
  coverSlideIndex?: number;
  slideFrameRatios?: import("./media-framing").MediaFrameRatio[];
  focalPoints?: { x: number; y: number }[];
  zooms?: number[];
  slideAdjustments?: Record<number, import("./create-media-effects").SlideImageAdjustments>;
  updatedAt: number;
};

const DB_NAME = "nexora-creator-drafts";
const STORE_NAME = "drafts";
const DB_VERSION = 1;

function openDraftDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Local draft storage is unavailable in this browser."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("ownerId", "ownerId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open local draft storage."));
  });
}

export async function saveLocalCreatorDraft(draft: LocalCreatorDraft): Promise<void> {
  const database = await openDraftDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(draft);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Could not save local draft."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Local draft save was interrupted."));
    });
  } finally {
    database.close();
  }
}

export async function getLocalCreatorDraft(
  ownerId: string,
  id: string,
): Promise<LocalCreatorDraft | null> {
  const database = await openDraftDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
      request.onsuccess = () => {
        const draft = request.result as LocalCreatorDraft | undefined;
        resolve(draft?.ownerId === ownerId ? draft : null);
      };
      request.onerror = () => reject(request.error ?? new Error("Could not read local draft."));
    });
  } finally {
    database.close();
  }
}

export async function listLocalCreatorDrafts(ownerId: string): Promise<LocalCreatorDraft[]> {
  const database = await openDraftDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database
        .transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .index("ownerId")
        .getAll(ownerId);
      request.onsuccess = () =>
        resolve((request.result as LocalCreatorDraft[]).sort((a, b) => b.updatedAt - a.updatedAt));
      request.onerror = () => reject(request.error ?? new Error("Could not list local drafts."));
    });
  } finally {
    database.close();
  }
}

export async function deleteLocalCreatorDraft(id: string): Promise<void> {
  const database = await openDraftDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Could not delete local draft."));
    });
  } finally {
    database.close();
  }
}
