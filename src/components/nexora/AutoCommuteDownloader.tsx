import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { saveCommuteMedia, listCommutePack } from "@/lib/offline-storage";
import { rankCommuteCandidates } from "@/lib/commute-recommendations";
import type { StrictMediaItem } from "@/components/nexora/StrictMediaFeed";

type Props = {
  userId?: string;
  likedIds: string[];
  items: StrictMediaItem[];
  triggerId: string | null;
  contentType: "reel" | "video";
  loadMediaUrl: (item: StrictMediaItem) => Promise<string | undefined>;
};

export function AutoCommuteDownloader({
  userId, likedIds, items, triggerId, contentType, loadMediaUrl,
}: Props) {
  const handledTriggers = useRef(new Set<string>());
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);

  useEffect(() => {
    if (!userId || !triggerId || handledTriggers.current.has(triggerId)) return;
    const network = (navigator as Navigator & {
      connection?: { type?: string; saveData?: boolean };
    }).connection;
    // Never spend a user's mobile bundle duplicating video traffic in the background.
    if (!navigator.onLine || network?.type !== "wifi" || network.saveData) return;

    handledTriggers.current.add(triggerId);
    let cancelled = false;

    void (async () => {
      try {
        const [pack, watchResult, likedResult] = await Promise.all([
          listCommutePack(),
          (supabase as any).from("user_media_post_watch_signals")
            .select("post_id").eq("user_id", userId),
          likedIds.length
            ? (supabase as any).from("user_media_posts").select("pillar").in("id", likedIds.slice(0, 100))
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (cancelled || watchResult.error || likedResult.error) return;

        const watchedIds = (watchResult.data ?? []).map((row: { post_id: string }) => row.post_id);
        const savedIds = pack.map((item) => item.id);
        const likedPillars = [...new Set((likedResult.data ?? [])
          .map((row: { pillar: string | null }) => row.pillar)
          .filter((pillar: string | null): pillar is string => Boolean(pillar)))];
        const candidates = rankCommuteCandidates(
          itemsRef.current.filter((item) => item.id !== triggerId && item.content_type === contentType && (item.media_type ?? "").toLowerCase().startsWith("video")),
          likedPillars,
          watchedIds,
          savedIds,
        );

        // Resolve only a few ranked candidates; never eagerly sign every feed URL.
        for (const candidate of candidates.slice(0, 3)) {
          if (cancelled) return;
          const mediaUrl = candidate.mediaSrc || await loadMediaUrl(candidate);
          if (!mediaUrl) continue;
          await saveCommuteMedia({
            id: candidate.id,
            title: candidate.caption || (contentType === "reel" ? "NEXORA Reel" : "NEXORA Video"),
            mediaUrl,
            thumbnailUrl: candidate.thumbnailSrc ?? null,
            mediaStorageProvider: candidate.media_storage_provider ?? null,
            mediaStorageKey: candidate.media_storage_key ?? null,
            thumbnailStorageProvider: candidate.thumbnail_storage_provider ?? null,
            thumbnailStorageKey: candidate.thumbnail_storage_key ?? null,
            mediaType: "video",
            contentType,
          });
          if (!cancelled) window.dispatchEvent(new Event("nexora:offline-pack-updated"));
          return;
        }
      } catch {
        // Automatic saving is opportunistic; playback must never be interrupted.
      }
    })();

    return () => { cancelled = true; };
  }, [userId, triggerId, likedIds, contentType, loadMediaUrl]);

  return null;
}
