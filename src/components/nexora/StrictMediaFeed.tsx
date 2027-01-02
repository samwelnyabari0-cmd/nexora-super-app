import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, Play, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostMediaAsset } from "@/lib/post-media-resolver";
import { NexoraMediaThumbnail, preloadNexoraMedia, shouldSkipBackgroundMediaPrefetch } from "@/components/nexora/NexoraMediaThumbnail";
import { getOfflineSnapshot, saveOfflineSnapshot } from "@/lib/offline-storage";
import { getBlockedUserIds, getCachedBlockedUserIdsForCurrentUser } from "@/lib/user-blocks";
import { useWorkspace } from "@/features/core/workspace";

export type StrictFeedType = "post" | "reel" | "video" | "collab";
export type StrictMediaItem = {
  id: string;
  user_id: string | null;
  caption: string | null;
  media_url: string | null;
  media_type: string | null;
  media_items?: { position: number; media_type: string; frame_ratio: string; focal_x: number; focal_y: number; zoom: number; is_cover: boolean; storage_path: string | null; storage_provider: string }[] | null;
  hide_likes?: boolean | null;
  hide_shares?: boolean | null;
  comments_disabled?: boolean | null;
  is_archived?: boolean | null;
  partnership_label_enabled?: boolean | null;
  product_tags?: { name: string; price?: string; currency?: "KES" | "USD"; url?: string }[] | null;
  channel_id?: string | null;
  thumbnail_url: string | null;
  content_type: StrictFeedType;
  aspect_ratio: string | null;
  framing_aspect_ratio?: string | null;
  focal_x?: number | null;
  focal_y?: number | null;
  zoom?: number | null;
  dominant_color?: string | null;
  duration_seconds: number | null;
  created_at: string;
  like_count: number | null;
  comment_count: number | null;
  share_count: number | null;
  repost_count: number | null;
  view_count: number | null;
  is_pinned?: boolean;
  downloads_disabled?: boolean | null;
  feed_score?: number | null;
  pillar?: string | null;
  media_storage_provider?: "supabase" | "r2" | null;
  media_storage_key?: string | null;
  thumbnail_storage_provider?: "supabase" | "r2" | null;
  thumbnail_storage_key?: string | null;
  poster_status?: "ready" | "missing";
  mediaSrc?: string;
  thumbnailSrc?: string;
};

export function isVideoAssetUrl(value: string | null | undefined): boolean {
  return Boolean(value && /\.(mp4|m4v|mov|webm|mkv)(?:$|[?#])/i.test(value));
}

export const STRICT_MEDIA_FEED_CANDIDATE_LIMIT = 120;
export const STRICT_MEDIA_FEED_ITEM_LIMIT = 48;

export function selectRankedMediaItems<T extends { content_type: StrictFeedType }>(
  rows: T[] | null | undefined,
  contentType: StrictFeedType,
): T[] {
  return (rows ?? []).filter((row) => row.content_type === contentType).slice(0, STRICT_MEDIA_FEED_ITEM_LIMIT);
}

async function resolveStorageUrl(
  value: string | null,
  postId: string,
  asset: "media" | "thumbnail",
  provider?: "supabase" | "r2" | null,
  storageKey?: string | null,
): Promise<string | undefined> {
  return resolvePostMediaAsset({ postId, asset, value, provider, storageKey, expiresIn: 3600 });
}

export function useStrictMediaItems(
  contentType: StrictFeedType,
  userId?: string,
  enabled = true,
  options: { prefetchVideos?: boolean; preloadImages?: boolean } = {},
) {
  const { muted } = useWorkspace();
  const mutedCreatorIds = useMemo(() => new Set(muted), [muted]);
  const prefetchVideos = options.prefetchVideos !== false;
  const preloadImages = options.preloadImages !== false;
  const [items, setItems] = useState<StrictMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [blockRefreshKey, setBlockRefreshKey] = useState(0);

  useEffect(() => {
    setItems((current) => current.filter((item) => !item.user_id || !mutedCreatorIds.has(item.user_id)));
  }, [mutedCreatorIds]);

  useEffect(() => {
    const updateDiscoveryFeedback = (event: Event) => {
      const detail = (event as CustomEvent<{ postIds?: string[] }>).detail;
      if (!Array.isArray(detail?.postIds)) return;
      const excluded = new Set(detail.postIds);
      setItems((current) => current.filter((item) => !excluded.has(item.id)));
    };
    window.addEventListener("nexora:discovery-feedback", updateDiscoveryFeedback);
    return () => window.removeEventListener("nexora:discovery-feedback", updateDiscoveryFeedback);
  }, []);

  useEffect(() => {
    const updateBlockedUsers = (event: Event) => {
      const detail = (event as CustomEvent<{ blockedUserIds?: string[] }>).detail;
      if (!Array.isArray(detail?.blockedUserIds)) return;
      const blocked = new Set(detail.blockedUserIds);
      setItems((current) => current.filter((item) => !item.user_id || !blocked.has(item.user_id)));
      if (detail.action === "block" || detail.action === "unblock") {
        setBlockRefreshKey((current) => current + 1);
      }
    };
    window.addEventListener("nexora:user-blocks-updated", updateBlockedUsers);
    return () => window.removeEventListener("nexora:user-blocks-updated", updateBlockedUsers);
  }, []);
  const attemptedRefresh = useRef(new Set<string>());
  const pendingMediaUrls = useRef(new Map<string, Promise<string | undefined>>());

  const refreshItemUrl = async (
    item: StrictMediaItem,
    asset: "media" | "thumbnail",
    failedUrl: string,
  ) => {
    const provider = asset === "media" ? item.media_storage_provider : item.thumbnail_storage_provider;
    if (!failedUrl) return;
    const attemptKey = `${item.id}:${asset}:${failedUrl}`;
    if (attemptedRefresh.current.has(attemptKey)) return;
    attemptedRefresh.current.add(attemptKey);
    let freshUrl = await resolveStorageUrl(
      asset === "media" ? item.media_url : item.thumbnail_url,
      item.id,
      asset,
      provider,
      asset === "media" ? item.media_storage_key : item.thumbnail_storage_key,
    );
    // If a thumbnail was removed or its object is unavailable, use the
    // canonical media asset rather than leaving a blank tile.
if (!freshUrl && asset === "thumbnail" && !item.media_type?.startsWith("video/") && !isVideoAssetUrl(item.media_url)) {
      freshUrl = await resolveStorageUrl(item.media_url, item.id, "media", item.media_storage_provider, item.media_storage_key);
    }
    if (!freshUrl || freshUrl === failedUrl) return;
    setItems((current) => current.map((entry) => entry.id !== item.id
      ? entry
      : asset === "media" ? { ...entry, mediaSrc: freshUrl } : { ...entry, thumbnailSrc: freshUrl }));
  };

  useEffect(() => {
    let active = true;
    if (!enabled) {
      setItems([]);
      setLoading(false);
      setError("");
      return () => { active = false; };
    }
    setLoading(true);
    setError("");
    const snapshotKey = userId ? `profile-feed:${userId}:${contentType}` : `public-feed:${contentType}`;
    let hasOfflineSnapshot = false;
    void (async () => {
      const cachedBlockedIds = new Set(await getCachedBlockedUserIdsForCurrentUser().catch(() => []));
      const blockedIdsPromise = getBlockedUserIds().catch(() => [...cachedBlockedIds]);
      // Hydrate the last successful feed immediately. Profile snapshots are
      // account-scoped so another signed-in user on this device cannot see them.
      try {
        const cachedRows = await getOfflineSnapshot<StrictMediaItem[]>(snapshotKey);
        if (active && cachedRows?.length) {
          hasOfflineSnapshot = true;
          setItems(cachedRows.filter((row) => (!row.user_id || (!cachedBlockedIds.has(row.user_id) && !mutedCreatorIds.has(row.user_id)))).map((row) => ({
            ...row,
            mediaSrc: row.mediaSrc || ((row.media_url ?? "").startsWith("http") ? row.media_url ?? undefined : undefined),
            thumbnailSrc: row.thumbnailSrc || (!isVideoAssetUrl(row.thumbnail_url) && (row.thumbnail_url ?? "").startsWith("http") ? row.thumbnail_url ?? undefined : undefined),
            poster_status: row.thumbnail_url || row.thumbnail_storage_key ? "ready" as const : "missing" as const,
          })));
          setLoading(false);
        }
      } catch {
        // IndexedDB may be unavailable; the network request can still succeed.
      }
      if (!active) return;
      let data: any[] | null = null;
      let queryError: any = null;

      // Public Reels and Videos use the same personalized, pillar-balanced
      // candidate ranking as Home and Explore. Profile grids stay chronological.
      if (!userId) {
        const { data: rankedRows, error: rankingError } = await (supabase as any)
          .rpc("get_balanced_nexora_feed", { p_limit: STRICT_MEDIA_FEED_CANDIDATE_LIMIT, p_offset: 0 });
        if (!rankingError && Array.isArray(rankedRows)) {
          data = selectRankedMediaItems(rankedRows as StrictMediaItem[], contentType);
        } else {
          const query = (supabase as any)
            .from("user_media_posts")
            .select("id, user_id, caption, media_url, media_items, media_type, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key, content_type, aspect_ratio, framing_aspect_ratio, focal_x, focal_y, zoom, dominant_color, duration_seconds, created_at, like_count, comment_count, share_count, repost_count, view_count, is_pinned, hide_likes, hide_shares, comments_disabled, downloads_disabled, is_archived, partnership_label_enabled, product_tags, channel_id")
            .eq("content_type", contentType)
            .eq("audience", "public")
            .order("created_at", { ascending: false })
            .limit(48);
          const fallback = await query;
          data = fallback.data;
          queryError = fallback.error;
        }
      } else {
        const postSelect = "id, user_id, caption, media_url, media_items, media_type, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key, content_type, aspect_ratio, framing_aspect_ratio, focal_x, focal_y, zoom, dominant_color, duration_seconds, created_at, like_count, comment_count, share_count, repost_count, view_count, is_pinned, hide_likes, hide_shares, comments_disabled, downloads_disabled, is_archived, partnership_label_enabled, product_tags, channel_id";
        const [profileResult, membershipResult] = await Promise.all([
          (supabase as any).from("user_media_posts").select(postSelect)
            .eq("content_type", contentType).eq("user_id", userId).eq("is_archived", false)
            .order("created_at", { ascending: false }).limit(48),
          contentType === "post" || contentType === "reel"
            ? (supabase as any).from("user_media_post_collaborators").select("post_id")
                .eq("collaborator_id", userId).eq("status", "accepted")
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (profileResult.error) queryError = profileResult.error;
        else if (membershipResult.error) queryError = membershipResult.error;
        const ownRows = profileResult.data ?? [];
        const collabIds = [...new Set((membershipResult.data ?? []).map((row: { post_id: string }) => row.post_id))];
        let collabRows: any[] = [];
        if (!queryError && collabIds.length) {
          const result = await (supabase as any).from("user_media_posts").select(postSelect)
            .in("id", collabIds).eq("content_type", contentType).eq("is_archived", false);
          if (result.error) queryError = result.error;
          else collabRows = result.data ?? [];
        }
        const merged = new Map<string, any>();
        for (const row of [...ownRows, ...collabRows]) merged.set(row.id, row);
        data = [...merged.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 48);
      }
      if (!active) return;
      const blockedIds = new Set(await blockedIdsPromise);
      data = (data ?? []).filter((row: StrictMediaItem) => !row.user_id || (!blockedIds.has(row.user_id) && !mutedCreatorIds.has(row.user_id)));
      if (queryError && !hasOfflineSnapshot) {
        try {
          const cachedRows = await getOfflineSnapshot<StrictMediaItem[]>(snapshotKey);
          if (cachedRows?.length) {
            data = cachedRows.filter((row) => !row.user_id || (!blockedIds.has(row.user_id) && !mutedCreatorIds.has(row.user_id)));
            queryError = null;
          }
        } catch {
          // IndexedDB may be unavailable; retain the normal network error state.
        }
      }
      if (queryError) {
        if (!hasOfflineSnapshot) setError("This feed is temporarily unavailable. Open it online once to save it for offline viewing.");
        setLoading(false);
        return;
      }
      // Persist public feeds and account-scoped profile grids independently.
      if (Array.isArray(data)) {
        void saveOfflineSnapshot(snapshotKey, data).catch(() => undefined);
      }
      // Render database rows immediately. Resolve thumbnails in small batches;
      // fetch full-resolution media only when a viewer actually opens an item.
      const rows = (data ?? []) as StrictMediaItem[];
      const initialItems = rows.map((row) => ({
        ...row,
        poster_status: row.thumbnail_url || row.thumbnail_storage_key ? "ready" as const : "missing" as const,
        mediaSrc: row.media_storage_provider !== "r2" && /^https?:\/\//i.test(row.media_url ?? "")
          ? row.media_url ?? undefined : undefined,
        thumbnailSrc: row.thumbnail_storage_provider !== "r2" && !isVideoAssetUrl(row.thumbnail_url) && /^https?:\/\//i.test(row.thumbnail_url ?? "")
          ? row.thumbnail_url ?? undefined : undefined,
      }));
      if (!active) return;
      setItems(initialItems);
      setLoading(false);

      for (let offset = 0; offset < initialItems.length; offset += 8) {
        const batch = initialItems.slice(offset, offset + 8);
        const resolved = await Promise.all(batch.map(async (item) => {
          const thumbnailSrc = item.thumbnailSrc || (!isVideoAssetUrl(item.thumbnail_url) && (item.thumbnail_url || item.thumbnail_storage_key)
            ? await resolveStorageUrl(item.thumbnail_url, item.id, "thumbnail", item.thumbnail_storage_provider, item.thumbnail_storage_key)
            : undefined);
          const needsMediaFallback = !thumbnailSrc && !item.media_type?.startsWith("video/") && (item.media_url || item.media_storage_key);
          const mediaSrc = item.mediaSrc || (needsMediaFallback
            ? await resolveStorageUrl(item.media_url, item.id, "media", item.media_storage_provider, item.media_storage_key)
            : undefined);
          return { id: item.id, thumbnailSrc, mediaSrc, poster_status: thumbnailSrc ? "ready" as const : "missing" as const };
        }));
        if (!active) return;
        const byId = new Map(resolved.map((entry) => [entry.id, entry]));
        setItems((current) => current.map((item) => {
          const urls = byId.get(item.id);
          return urls ? { ...item, thumbnailSrc: urls.thumbnailSrc, mediaSrc: urls.mediaSrc, poster_status: urls.poster_status } : item;
        }));
      }
    })().catch(async () => {
      if (!active) return;
      if (!hasOfflineSnapshot) {
        try {
          const cachedRows = await getOfflineSnapshot<StrictMediaItem[]>(snapshotKey);
          if (active && cachedRows?.length) {
            setItems(cachedRows.filter((row) => !row.user_id || (!cachedBlockedIds.has(row.user_id) && !mutedCreatorIds.has(row.user_id))).map((row) => ({
              ...row,
              mediaSrc: row.mediaSrc || ((row.media_url ?? "").startsWith("http") ? row.media_url ?? undefined : undefined),
              thumbnailSrc: row.thumbnailSrc || (!isVideoAssetUrl(row.thumbnail_url) && (row.thumbnail_url ?? "").startsWith("http") ? row.thumbnail_url ?? undefined : undefined),
              poster_status: row.thumbnail_url || row.thumbnail_storage_key ? "ready" : "missing",
            })));
            setError("");
            setLoading(false);
            return;
          }
        } catch {
          // Continue to the standard unavailable state.
        }
      }
      if (active) {
        if (!hasOfflineSnapshot) setError("This feed is temporarily unavailable. Open it online once to save it for offline viewing.");
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [contentType, userId, enabled, blockRefreshKey, mutedCreatorIds]);

  useEffect(() => {
    if (!enabled) return;
    const channel = supabase
      .channel(`strict-media-engagement-${contentType}-${userId ?? "public"}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "user_media_posts" },
        (payload: any) => {
          const row = payload.new;
          if (!row?.id) return;
          setItems((current) => current.map((item) => item.id !== row.id ? item : {
            ...item,
            like_count: Number(row.like_count ?? item.like_count ?? 0),
            comment_count: Number(row.comment_count ?? item.comment_count ?? 0),
            share_count: Number(row.share_count ?? item.share_count ?? 0),
            repost_count: Number(row.repost_count ?? item.repost_count ?? 0),
            view_count: Number(row.view_count ?? item.view_count ?? 0),
            is_pinned: Boolean(row.is_pinned ?? item.is_pinned),
            hide_likes: Boolean(row.hide_likes ?? item.hide_likes),
            hide_shares: Boolean(row.hide_shares ?? item.hide_shares),
            comments_disabled: Boolean(row.comments_disabled ?? item.comments_disabled),
            downloads_disabled: Boolean(row.downloads_disabled ?? item.downloads_disabled),
            is_archived: Boolean(row.is_archived ?? item.is_archived),
            partnership_label_enabled: Boolean(row.partnership_label_enabled ?? item.partnership_label_enabled),
          }));
        },
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [contentType, userId, enabled]);

  const loadMediaUrl = useCallback(async (item: StrictMediaItem) => {
    if (item.mediaSrc) return item.mediaSrc;
    const pending = pendingMediaUrls.current.get(item.id);
    if (pending) return pending;
    const request = resolveStorageUrl(
      item.media_url, item.id, "media",
      item.media_storage_provider, item.media_storage_key,
    );
    pendingMediaUrls.current.set(item.id, request);
    let mediaSrc: string | undefined;
    try {
      mediaSrc = await request;
    } finally {
      pendingMediaUrls.current.delete(item.id);
    }
    if (mediaSrc) {
      setItems((current) => current.map((entry) =>
        entry.id === item.id ? { ...entry, mediaSrc } : entry,
      ));
    }
    return mediaSrc;
  }, []);

  useEffect(() => {
    if (enabled && preloadImages && items.length) {
      preloadNexoraMedia(prefetchVideos ? items : items.map((item) => ({ ...item, mediaSrc: undefined })));
    }
  }, [enabled, items, prefetchVideos, preloadImages]);

  useEffect(() => {
    if (!enabled || !prefetchVideos || userId || !items.length || shouldSkipBackgroundMediaPrefetch()) return;
    let active = true;
    const upcoming = items.filter((item) => item.media_type?.startsWith("video/")).slice(0, 2);
    void Promise.all(upcoming.map(async (item) => ({
      ...item,
      mediaSrc: item.mediaSrc || await loadMediaUrl(item),
    }))).then((warmed) => {
      if (active) preloadNexoraMedia(warmed);
    });
    return () => { active = false; };
  }, [enabled, prefetchVideos, userId, items, loadMediaUrl]);

  return { items, loading, error, refreshItemUrl, loadMediaUrl };
}

export function StrictMediaGrid({ contentType, userId }: { contentType: StrictFeedType; userId?: string }) {
  const { items, loading, error, refreshItemUrl } = useStrictMediaItems(contentType, userId);
  const label = contentType === "reel" ? "Reels" : contentType === "video" ? "Videos" : contentType === "collab" ? "Collabs" : "Posts";

  if (loading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading {label.toLowerCase()}…</p>;
  if (error) return <p role="alert" className="py-10 text-center text-sm text-muted-foreground">{error}</p>;
  if (!items.length) return <p className="py-10 text-center text-sm text-muted-foreground">No {label.toLowerCase()} yet.</p>;

  return (
    <div className="grid grid-cols-3 auto-rows-[112px] gap-2 sm:auto-rows-[132px]">
      {items.map((item) => {
        const isVideo = Boolean(item.media_type?.startsWith("video/"));
        // Grid tiles are still images only. Never mount a video element in a
        // tiny profile/feed tile: Android WebViews often leave it black until
        // the media stream has buffered enough bytes.
        const preview = isVideo ? item.thumbnailSrc : item.thumbnailSrc || item.mediaSrc;
        const ratioParts = (item.framing_aspect_ratio && item.framing_aspect_ratio !== "original"
          ? item.framing_aspect_ratio : item.aspect_ratio)?.split(":").map(Number);
        const ratio = ratioParts?.length === 2 && ratioParts.every((part) => Number.isFinite(part) && part > 0)
          ? ratioParts[0] / ratioParts[1]
          : contentType === "reel" ? 9 / 16 : contentType === "video" ? 16 / 9 : 1;
        const tall = ratio <= 0.75 || contentType === "reel";
        const wide = ratio >= 1.55 || contentType === "video";
        const fixedFrame = Boolean(item.framing_aspect_ratio && item.framing_aspect_ratio !== "original");
        const tile = (
          <div className={`group relative ${tall ? "row-span-2" : wide ? "col-span-2" : ""} h-full min-h-0 overflow-hidden rounded-xl border border-white/10`}
            style={{ backgroundColor: item.dominant_color || "#14141f" }}>
            <NexoraMediaThumbnail
              src={preview}
              cacheKey={`media-poster:${(item.thumbnail_storage_key || item.thumbnail_url || item.media_storage_key || item.media_url || item.id).split("?")[0]}`}
              alt={item.caption || `NEXORA ${label}`}
              fallbackColor={item.dominant_color}
              fallbackLabel={item.caption || label}
              className="h-full w-full"
              style={{ objectFit: isVideo || contentType === "reel" || fixedFrame ? "cover" : "contain", objectPosition: `${item.focal_x ?? 50}% ${item.focal_y ?? 50}%`, transform: `scale(${Math.max(1, Math.min(3, item.zoom ?? 1))})` }}
              onError={() => {
                if (typeof window === "undefined" || !preview) return;
                const asset = (item.thumbnailSrc || isVideo) ? "thumbnail" : "media";
                const refresh = () => { void refreshItemUrl(item, asset, preview); };
                if (navigator.onLine) refresh();
                else window.addEventListener("online", refresh, { once: true });
              }}
            />
            {contentType === "reel" && <span className="absolute right-2 top-2 rounded-md bg-black/65 p-1.5 text-white"><Film className="h-3.5 w-3.5" /></span>}
            {contentType === "video" && <span className="absolute right-2 top-2 rounded-md bg-black/65 p-1.5 text-white"><Video className="h-3.5 w-3.5" /></span>}
            {item.product_tags?.length ? <span className="absolute left-2 top-2 rounded-md bg-violet-600/90 px-2 py-1 text-[9px] font-bold text-white">PRODUCT</span> : null}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 text-[10px] text-white">
              <span className="flex items-center gap-1"><Play className="h-3 w-3 fill-current" /> {Number(item.view_count ?? 0).toLocaleString()}</span>
              {contentType !== "reel" && <p className="mt-1 line-clamp-2">{item.caption}</p>}
            </div>
          </div>
        );
        if (contentType === "reel") return <a key={item.id} href={`/reels?post=${encodeURIComponent(item.id)}`} aria-label="Open this Reel">{tile}</a>;
        if (contentType === "video") return <a key={item.id} href={`/videos?post=${encodeURIComponent(item.id)}`} aria-label="Open this Video">{tile}</a>;
        return <div key={item.id}>{tile}</div>;
      })}
    </div>
  );
}
