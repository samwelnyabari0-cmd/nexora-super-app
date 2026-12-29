import { useEffect, useState, type CSSProperties } from "react";
import { shouldSkipBackgroundMediaPrefetch as shouldSkipForConnection } from "@/lib/media-network-policy";

const IMAGE_CACHE = "nexora-media-posters-v1";
const memory = new Map<string, { url: string; references: number }>();
const MAX_MEMORY_POSTERS = 80;
const warmedImages = new Set<string>();
const warmedVideos = new Map<string, HTMLVideoElement>();
const MAX_WARM_VIDEOS = 1;
const MAX_WARM_IMAGES = 160;
const MAX_DISK_POSTERS = 500;
const MAX_DISK_POSTER_BYTES = 80 * 1024 * 1024;
const MAX_SINGLE_POSTER_BYTES = 8 * 1024 * 1024;
export function shouldSkipBackgroundMediaPrefetch() {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection;
  return shouldSkipForConnection(connection);
}

export function stableMediaCacheKey(value: string) {
  try {
    const url = new URL(value, typeof window === "undefined" ? "https://nexora.invalid" : window.location.origin);
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return value.split(/[?#]/, 1)[0];
  }
}


function cacheRequest(key: string): Request {
  const safe = encodeURIComponent(key).replace(/%/g, "_");
  return new Request(new URL(`/__nexora_media_cache__/${safe}`, window.location.origin));
}

async function trimPosterCache(cache: Cache, protectedRequest?: Request) {
  const entries = await Promise.all((await cache.keys()).map(async (request) => {
    const response = await cache.match(request);
    if (!response) return { request, size: 0, lastAccess: 0 };
    const size = Number(response.headers.get("content-length") || 0) || (await response.clone().blob()).size;
    return { request, size, lastAccess: Number(response.headers.get("x-nexora-cached-at") || 0) };
  }));
  let totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  let remaining = entries.length;
  const oldestFirst = entries
    .filter((entry) => !protectedRequest || entry.request.url !== protectedRequest.url)
    .sort((a, b) => a.lastAccess - b.lastAccess);
  while ((remaining > MAX_DISK_POSTERS || totalBytes > MAX_DISK_POSTER_BYTES) && oldestFirst.length) {
    const oldest = oldestFirst.shift()!;
    if (await cache.delete(oldest.request)) {
      remaining -= 1;
      totalBytes -= oldest.size;
    }
  }
}

async function loadCachedPoster(src: string, key: string, allowNetwork = true): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const inMemory = memory.get(key);
  if (inMemory) {
    memory.delete(key);
    memory.set(key, inMemory);
    inMemory.references += 1;
    return inMemory.url;
  }
  if (!("caches" in window)) return null;
  try {
    const cache = await caches.open(IMAGE_CACHE);
    const request = cacheRequest(key);
    const cached = await cache.match(request);
    if (cached) {
      const blob = await cached.blob();
      // Touch the entry so eviction is least-recently-used, not first-in.
      try {
        await cache.put(request, new Response(blob.slice(), {
          headers: {
            "Content-Type": blob.type || "image/jpeg",
            "Content-Length": String(blob.size),
            "X-Nexora-Cached-At": String(Date.now()),
          },
        }));
      } catch {
        // A full device cache must never prevent an already-saved poster from displaying.
      }
      const objectUrl = URL.createObjectURL(blob);
      return remember(key, objectUrl);
    }
    if (!src || !allowNetwork) return null;
    const response = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!response.ok || !response.type.match(/cors|basic|default/)) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    // Oversized posters remain viewable in-session but do not consume the
    // persistent offline cache budget.
    if (blob.size <= MAX_SINGLE_POSTER_BYTES) {
      await cache.put(request, new Response(blob.slice(), {
        headers: {
          "Content-Type": blob.type || "image/jpeg",
          "Content-Length": String(blob.size),
          "X-Nexora-Cached-At": String(Date.now()),
        },
      }));
      await trimPosterCache(cache, request);
    }
    const objectUrl = URL.createObjectURL(blob);
    return remember(key, objectUrl);
  } catch {
    // Cross-origin media without CORS can still render through a normal img URL.
    return null;
  }
}

function trimMemoryPosters() {
  while (memory.size > MAX_MEMORY_POSTERS) {
    const evictable = [...memory.entries()].find(([, entry]) => entry.references === 0);
    if (!evictable) return;
    const [key, entry] = evictable;
    if (entry.url.startsWith("blob:")) URL.revokeObjectURL(entry.url);
    memory.delete(key);
  }
}

function remember(key: string, objectUrl: string): string {
  const existing = memory.get(key);
  if (existing) {
    URL.revokeObjectURL(objectUrl);
    existing.references += 1;
    memory.delete(key);
    memory.set(key, existing);
    return existing.url;
  }
  memory.set(key, { url: objectUrl, references: 1 });
  trimMemoryPosters();
  return objectUrl;
}

function releasePoster(key: string, objectUrl: string) {
  const entry = memory.get(key);
  if (!entry || entry.url !== objectUrl) return;
  entry.references = Math.max(0, entry.references - 1);
  trimMemoryPosters();
}

export function NexoraMediaThumbnail({
  src,
  cacheKey,
  alt,
  className,
  style,
  fallbackColor = "#171827",
  fallbackLabel = "NEXORA",
  loading = "lazy",
  onLoad,
  onError,
}: {
  src?: string | null;
  cacheKey: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallbackColor?: string | null;
  fallbackLabel?: string;
  loading?: "eager" | "lazy";
  onLoad?: () => void;
  onError?: () => void;
}) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let retainedUrl: string | null = null;
    setFailed(false);
    setResolvedSrc(null);
    const allowNetwork = typeof navigator === "undefined" ||
      (navigator.onLine && !shouldSkipBackgroundMediaPrefetch());
    // Always check the disk cache first. Only the network fetch is skipped
    // for offline, save-data, cellular and other constrained connections.
    void loadCachedPoster(src ?? "", cacheKey, allowNetwork).then((cached) => {
      if (!cached) return;
      if (active) {
        retainedUrl = cached;
        setFailed(false);
        setResolvedSrc(cached);
      } else {
        releasePoster(cacheKey, cached);
      }
    });
    return () => {
      active = false;
      if (retainedUrl) releasePoster(cacheKey, retainedUrl);
    };
  }, [src, cacheKey]);

  if ((!src && !resolvedSrc) || failed) {
    return (
      <div aria-label={alt} role="img" className={className}
        style={{ ...style, display: "grid", placeItems: "center", background: `linear-gradient(145deg, ${fallbackColor || "#141222"}, #090b14)` }}
      >
        <span className="line-clamp-3 max-w-[90%] px-2 text-center text-[10px] font-semibold leading-snug text-white/75">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img src={resolvedSrc || src || undefined} alt={alt} loading={loading} decoding="async" className={className} style={style}
      onLoad={onLoad} onError={() => {
        if (resolvedSrc && resolvedSrc !== src) {
          setResolvedSrc(null);
          return;
        }
        setFailed(true);
        onError?.();
      }} />
  );
}

/** Warm visible-neighbour posters and at most two upcoming video metadata streams. */
export function preloadNexoraMedia(items: Array<{ id: string; thumbnailSrc?: string; mediaSrc?: string; media_type?: string | null }>) {
  if (typeof window === "undefined" || document.visibilityState === "hidden") return;
  if (shouldSkipBackgroundMediaPrefetch()) return;

  items.slice(0, 8).forEach((item) => {
    const url = item.thumbnailSrc;
    if (!url || warmedImages.has(url)) return;
    warmedImages.add(url);
    while (warmedImages.size > MAX_WARM_IMAGES) {
      const oldest = warmedImages.values().next().value;
      if (!oldest) break;
      warmedImages.delete(oldest);
    }
    const image = new Image();
    image.decoding = "async";
    image.src = url;
  });

  items.filter((item) => item.mediaSrc && item.media_type?.startsWith("video/")).slice(0, MAX_WARM_VIDEOS).forEach((item) => {
    const url = item.mediaSrc!;
    if (warmedVideos.has(url)) return;
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    video.load();
    warmedVideos.set(url, video);
  });

  while (warmedVideos.size > MAX_WARM_VIDEOS) {
    const oldest = warmedVideos.keys().next().value;
    if (!oldest) break;
    const video = warmedVideos.get(oldest);
    if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
    warmedVideos.delete(oldest);
  }
}
