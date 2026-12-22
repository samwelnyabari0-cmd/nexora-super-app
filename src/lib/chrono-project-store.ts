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
        const assets = db.createObjectStore(AS¶»§q«^