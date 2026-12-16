import { fetchStoryTray, type StoryGroup } from "@/lib/story-service";
import { supabase } from "@/integrations/supabase/client";

export type StoryPresence = { active: boolean; unseen: boolean };
const empty: StoryPresence = { active: false, unseen: false };
const snapshots = new Map<string, Map<string, StoryPresence>>();
const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<void>>();
const channels = new Map<string, ReturnType<typeof supabase.channel>>();

function publish() { listeners.forEach((listener) => listener()); }

export function subscribeStoryPresence(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getStoryPresence(viewerId: string | undefined, targetId: string | undefined): StoryPresence {
  if (!viewerId || !targetId) return empty;
  return snapshots.get(viewerId)?.get(targetId) ?? empty;
}

export async function refreshStoryPresence(viewerId: string) {
  const groups: StoryGroup[] = await fetchStoryTray(supabase, viewerId);
  const next = new Map<string, StoryPresence>();
  groups.forEach((group) => next.set(group.user.id, { active: group.stories.length > 0, unseen: group.hasUnseen }));
  snapshots.set(viewerId, next);
  publish();
}

export function ensureStoryPresence(viewerId: string) {
  if (!snapshots.has(viewerId)) snapshots.set(viewerId, new Map());
  if (!inflight.has(viewerId)) {
    const request = refreshStoryPresence(viewerId)
      .catch((error) => console.warn("NEXORA Story status could not be refreshed:", error))
      .finally(() => inflight.delete(viewerId));
    inflight.set(viewerId, request);
  }
  if (!channels.has(viewerId)) {
    const channel = supabase.channel("story-presence:" + viewerId)
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => {
        void refreshStoryPresence(viewerId).catch((error) => console.warn("Story status refresh failed:", error));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "story_views", filter: "viewer_id=eq." + viewerId }, () => {
        void refreshStoryPresence(viewerId).catch((error) => console.warn("Story view refresh failed:", error));
      })
      .subscribe();
    channels.set(viewerId, channel);
  }
}
