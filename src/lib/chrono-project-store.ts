import { supabase } from "@/integrations/supabase/client";
import { decodeChronoProject, encodeChronoProject, type ChronoProject } from "./chrono-project";

const DB_NAME = "nexora-chrono-projects";
const DB_VERSION = 2;
const STORE_NAME = "projects";
const ASSET_STORE = "assets";
const syncedAssetKeys = new Set<string>();

export type ChronoConflict = {
  local: ChronoProject;
  remote: ChronoProject;
  reason: "remote-newer" | "same-time-different-content";
};

export type ChronoSyncResult =
  | { status: "synced"; project: ChronoProject }
  | { status: "offline"; project: ChronoProject }
  | { status: "conflict"; conflict: ChronoConflict };

type StoredProject = { key: string; ownerId: string; project: ChronoProject };

function projectKey(ownerId: string, projectId: string) {
  return ownerId + ":" + projectId;
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Local Chrono recovery is unavailable in this browser."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
        store.createIndex("ownerId", "ownerId", { unique: false });
      }
      if (!db.objectStoreNames.contains(ASSET_STORE)) {
        const assets = db.createObjectStore(ASSET_STORE, { keyPath: "key" });
        assets.createIndex("ownerId", "ownerId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open Chrono recovery storage."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
  storeName = STORE_NAME,
): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      request.onerror = () => reject(request.error ?? new Error("Chrono storage request failed."));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Chrono storage transaction failed."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Chrono storage transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function saveLocalChronoAsset(
  ownerId: string,
  assetId: string,
  blob: Blob,
): Promise<void> {
  if (!ownerId || !assetId || !blob.size) throw new Error("Chrono media asset is invalid.");
  await withStore(
    "readwrite",
    (store) => store.put({ key: projectKey(ownerId, assetId), ownerId, assetId, blob }),
    ASSET_STORE,
  );
}

export async function loadLocalChronoAsset(ownerId: string, assetId: string): Promise<Blob | null> {
  const row = await withStore<{ ownerId: string; blob: Blob } | undefined>(
    "readonly",
    (store) => store.get(projectKey(ownerId, assetId)),
    ASSET_STORE,
  );
  return row?.ownerId === ownerId ? row.blob : null;
}

async function uploadChronoAsset(ownerId: string, assetId: string, blob: Blob): Promise<boolean> {
  const key = projectKey(ownerId, assetId);
  if (syncedAssetKeys.has(key)) return true;
  const { error } = await supabase.storage
    .from("chrono-media")
    .upload(ownerId + "/" + assetId, blob, {
      contentType: blob.type || "application/octet-stream",
      upsert: true,
    });
  if (!error) syncedAssetKeys.add(key);
  return !error;
}

export async function saveChronoAsset(
  ownerId: string,
  assetId: string,
  blob: Blob,
): Promise<"synced" | "offline"> {
  await saveLocalChronoAsset(ownerId, assetId, blob);
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  return (await uploadChronoAsset(ownerId, assetId, blob)) ? "synced" : "offline";
}

export async function loadChronoAsset(ownerId: string, assetId: string): Promise<Blob | null> {
  const local = await loadLocalChronoAsset(ownerId, assetId);
  if (local) return local;
  const { data, error } = await supabase.storage
    .from("chrono-media")
    .download(ownerId + "/" + assetId);
  if (error || !data) return null;
  await saveLocalChronoAsset(ownerId, assetId, data).catch(() => undefined);
  syncedAssetKeys.add(projectKey(ownerId, assetId));
  return data;
}

export async function saveLocalChronoProject(project: ChronoProject): Promise<void> {
  const validated = decodeChronoProject(encodeChronoProject(project));
  await withStore("readwrite", (store) =>
    store.put({
      key: projectKey(validated.ownerId, validated.id),
      ownerId: validated.ownerId,
      project: validated,
    }),
  );
}

export async function loadLocalChronoProject(
  ownerId: string,
  projectId: string,
): Promise<ChronoProject | null> {
  const row = await withStore<StoredProject | undefined>("readonly", (store) =>
    store.get(projectKey(ownerId, projectId)),
  );
  if (!row || row.ownerId !== ownerId || row.project.ownerId !== ownerId) return null;
  return decodeChronoProject(JSON.stringify(row.project));
}

export async function listLocalChronoProjects(ownerId: string): Promise<ChronoProject[]> {
  const db = await openDatabase();
  try {
    const rows = await new Promise<StoredProject[]>((resolve, reject) => {
      const request = db
        .transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .index("ownerId")
        .getAll(ownerId);
      request.onsuccess = () => resolve(request.result as StoredProject[]);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not list local Chrono projects."));
    });
    return rows
      .filter((row) => row.ownerId === ownerId && row.project.ownerId === ownerId)
      .map((row) => decodeChronoProject(JSON.stringify(row.project)))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function deleteLocalChronoProject(ownerId: string, projectId: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(projectKey(ownerId, projectId)));
}

export async function deleteChronoProject(ownerId: string, projectId: string): Promise<void> {
  if (!ownerId || !projectId) throw new Error("A saved project must be selected.");
  const { error } = await supabase
    .from("chrono_projects")
    .delete()
    .eq("owner_id", ownerId)
    .eq("id", projectId);
  if (error) throw error;
  await deleteLocalChronoProject(ownerId, projectId);
}

export function resolveChronoProjectConflict(
  local: ChronoProject,
  remote: ChronoProject,
): ChronoConflict | null {
  if (local.ownerId !== remote.ownerId || local.id !== remote.id) {
    throw new Error("Chrono project identity mismatch.");
  }
  if (remote.updatedAt > local.updatedAt) {
    return { local, remote, reason: "remote-newer" };
  }
  if (
    remote.updatedAt === local.updatedAt &&
    encodeChronoProject(remote) !== encodeChronoProject(local)
  ) {
    return { local, remote, reason: "same-time-different-content" };
  }
  return null;
}

export async function syncChronoProject(project: ChronoProject): Promise<ChronoSyncResult> {
  const validated = decodeChronoProject(encodeChronoProject(project));
  await saveLocalChronoProject(validated);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { status: "offline", project: validated };
  }

  const { data, error } = await supabase
    .from("chrono_projects")
    .select("id, owner_id, schema_version, project, updated_at")
    .eq("id", validated.id)
    .eq("owner_id", validated.ownerId)
    .maybeSingle();

  if (error) return { status: "offline", project: validated };
  if (data) {
    const remote = decodeChronoProject(JSON.stringify(data.project));
    const conflict = resolveChronoProjectConflict(validated, remote);
    if (conflict) return { status: "conflict", conflict };
    if (remote.updatedAt > validated.updatedAt) {
      return { status: "conflict", conflict: { local: validated, remote, reason: "remote-newer" } };
    }
  }

  const assetIds = new Set(
    validated.tracks.flatMap((track) =>
      track.clips.flatMap((clip) => (clip.assetId ? [clip.assetId] : [])),
    ),
  );
  for (const assetId of assetIds) {
    const blob = await loadChronoAsset(validated.ownerId, assetId);
    if (!blob || !(await uploadChronoAsset(validated.ownerId, assetId, blob))) {
      return { status: "offline", project: validated };
    }
  }

  const { error: saveError } = await supabase.from("chrono_projects").upsert({
    id: validated.id,
    owner_id: validated.ownerId,
    schema_version: validated.schemaVersion,
    project: JSON.parse(encodeChronoProject(validated)),
    updated_at: new Date(validated.updatedAt).toISOString(),
  });
  if (saveError) return { status: "offline", project: validated };
  return { status: "synced", project: validated };
}

export async function loadCloudChronoProjects(ownerId: string): Promise<ChronoProject[]> {
  const { data, error } = await supabase
    .from("chrono_projects")
    .select("project")
    .eq("owner_id", ownerId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => decodeChronoProject(JSON.stringify(row.project)));
}
