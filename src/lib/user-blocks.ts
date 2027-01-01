import { supabase } from "@/integrations/supabase/client";

const CACHE_TTL_MS = 30_000;
const LOCAL_STORAGE_PREFIX = "nexora:blocked-user-ids:";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type BlockCacheEntry = { ids: string[]; expiresAt: number };
const blockedUserCache = new Map<string, BlockCacheEntry>();

async function getCurrentUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.user?.id ?? null;
}

function readPersistedIds(userId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(LOCAL_STORAGE_PREFIX + userId) ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && UUID_PATTERN.test(id)))] : [];
  } catch {
    return [];
  }
}

function persistIds(userId: string, ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_PREFIX + userId, JSON.stringify(ids));
  } catch {
    // Local persistence is a fallback only; the server remains authoritative.
  }
}

export function getCachedBlockedUserIds(userId: string): string[] {
  const cached = blockedUserCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return [...cached.ids];
  return readPersistedIds(userId);
}

export async function getCachedBlockedUserIdsForCurrentUser(): Promise<string[]> {
  const userId = await getCurrentUserId();
  return userId ? getCachedBlockedUserIds(userId) : [];
}

function updateBlockedCache(userId: string, ids: string[], action?: "block" | "unblock") {
  const uniqueIds = [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))].sort();
  blockedUserCache.set(userId, { ids: uniqueIds, expiresAt: Date.now() + CACHE_TTL_MS });
  persistIds(userId, uniqueIds);
  if (action && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("nexora:user-blocks-updated", {
      detail: { blockedUserIds: uniqueIds, action },
    }));
  }
  return uniqueIds;
}

/** Returns the signed-in user's blocked account IDs, using device cache while offline. */
export async function getBlockedUserIds(forceRefresh = false): Promise<string[]> {
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const cached = blockedUserCache.get(userId);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return [...cached.ids];

  const localIds = readPersistedIds(userId);
  const { data, error } = await supabase.functions.invoke("manage-user-blocks", {
    method: "GET",
  });
  if (error || !Array.isArray(data?.blockedUserIds)) {
    if (localIds.length) updateBlockedCache(userId, localIds);
    return localIds;
  }
  return updateBlockedCache(userId, data.blockedUserIds);
}

async function updateBlock(action: "block" | "unblock", targetUserId: string): Promise<string[]> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Sign in to manage blocked accounts.");
  if (!UUID_PATTERN.test(targetUserId) || targetUserId === userId) {
    throw new Error("Choose a valid account.");
  }

  const { data, error } = await supabase.functions.invoke("manage-user-blocks", {
    body: { action, targetUserId },
  });
  if (error) throw new Error(error.message || "Could not update blocked accounts.");
  if (!Array.isArray(data?.blockedUserIds)) {
    return getBlockedUserIds(true);
  }
  return updateBlockedCache(userId, data.blockedUserIds, action);
}

export function blockUser(targetUserId: string): Promise<string[]> {
  return updateBlock("block", targetUserId);
}

export function unblockUser(targetUserId: string): Promise<string[]> {
  return updateBlock("unblock", targetUserId);
}
