import { supabase } from "@/integrations/supabase/client";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";

export type PostMediaAsset = "media" | "thumbnail";
export type PostMediaProvider = "supabase" | "r2" | null | undefined;

export function firstPostMediaValue(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      const first = parsed.find((entry): entry is string => typeof entry === "string" && entry.length > 0);
      return first;
    }
  } catch {
    // A normal URL or storage object key is expected.
  }
  return value;
}

function storageKeyFromSupabaseUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.match(/\/storage\/v1\/object\/(?:sign|public)\/post-media\/([^?]+)/i);
  if (!match?.[1]) return undefined;
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

type MediaAssetRequest = {
  postId: string;
  asset: PostMediaAsset;
  value?: string | null;
  storageKey?: string | null;
  provider?: PostMediaProvider;
  expiresIn?: number;
};

const pendingMediaAssetRequests = new Map<string, Promise<string | undefined>>();
const resolvedMediaAssetUrls = new Map<string, { url: string; expiresAt: number }>();
const MAX_RESOLVED_MEDIA_URLS = 500;
const SIGNED_URL_EXPIRY_BUFFER_SECONDS = 60;

function getCachedMediaAssetUrl(key: string): string | undefined {
  const cached = resolvedMediaAssetUrls.get(key);
  if (!cached) return undefined;
  if (cached.expiresAt <= Date.now()) {
    resolvedMediaAssetUrls.delete(key);
    return undefined;
  }
  resolvedMediaAssetUrls.delete(key);
  resolvedMediaAssetUrls.set(key, cached);
  return cached.url;
}

function cacheMediaAssetUrl(key: string, url: string, expiresInSeconds: number) {
  const safeLifetimeSeconds = Math.max(1, expiresInSeconds - SIGNED_URL_EXPIRY_BUFFER_SECONDS);
  resolvedMediaAssetUrls.delete(key);
  resolvedMediaAssetUrls.set(key, {
    url,
    expiresAt: Date.now() + safeLifetimeSeconds * 1000,
  });
  while (resolvedMediaAssetUrls.size > MAX_RESOLVED_MEDIA_URLS) {
    const oldestKey = resolvedMediaAssetUrls.keys().next().value;
    if (!oldestKey) break;
    resolvedMediaAssetUrls.delete(oldestKey);
  }
}
const isHttpUrl = (value: string | undefined): boolean => Boolean(value &&
  (value.toLowerCase().startsWith("http://") || value.toLowerCase().startsWith("https://")));

function sharePendingMediaAssetRequest(
  key: string,
  resolve: () => Promise<string | undefined>,
): Promise<string | undefined> {
  const pending = pendingMediaAssetRequests.get(key);
  if (pending) return pending;

  const request = resolve();
  pendingMediaAssetRequests.set(key, request);
  const clear = () => {
    if (pendingMediaAssetRequests.get(key) === request) pendingMediaAssetRequests.delete(key);
  };
  void request.then(clear, clear);
  return request;
}

export async function resolvePostMediaAsset(args: MediaAssetRequest): Promise<string | undefined> {
  const source = firstPostMediaValue(args.value);
  const storageKey = args.storageKey || storageKeyFromSupabaseUrl(source) || (source && !isHttpUrl(source) ? source : undefined);

  if (args.provider === "r2") {
    const requestKey = JSON.stringify(["r2", args.postId, args.asset]);
    return sharePendingMediaAssetRequest(requestKey, async () => {
      const fresh = await getFreshR2MediaPlaybackUrl(args.postId, args.asset);
      if (fresh) return fresh;
      // A stored public URL can still be used if the R2 signing endpoint is
      // temporarily unavailable. Never treat an object key as a browser URL.
      return isHttpUrl(source) ? source : undefined;
    });
  }

  if (!storageKey) return isHttpUrl(source) ? source : undefined;

  const expiresIn = args.expiresIn ?? 3600;
  const requestKey = JSON.stringify(["supabase", storageKey, expiresIn]);
  const cachedUrl = getCachedMediaAssetUrl(requestKey);
  if (cachedUrl) return cachedUrl;

  return sharePendingMediaAssetRequest(requestKey, async () => {
    const { data, error } = await supabase.storage
      .from("post-media")
      .createSignedUrl(storageKey, expiresIn);
    if (!error && data?.signedUrl) {
      cacheMediaAssetUrl(requestKey, data.signedUrl, expiresIn);
      return data.signedUrl;
    }

    // Some older rows store a URL in media_url and a separate storage key.
    // Keep the valid URL as a last-resort fallback if signing cannot complete.
    return isHttpUrl(source) ? source : undefined;
  });
}

export async function resolvePostMediaPreview(args: {
  postId: string;
  mediaUrl?: string | null;
  mediaStorageKey?: string | null;
  mediaStorageProvider?: PostMediaProvider;
  thumbnailUrl?: string | null;
  thumbnailStorageKey?: string | null;
  thumbnailStorageProvider?: PostMediaProvider;
}): Promise<{ mediaSrc?: string; thumbnailSrc?: string; previewSrc?: string }> {
  const [mediaSrc, thumbnailSrc] = await Promise.all([
    resolvePostMediaAsset({
      postId: args.postId,
      asset: "media",
      value: args.mediaUrl,
      storageKey: args.mediaStorageKey,
      provider: args.mediaStorageProvider,
    }),
    resolvePostMediaAsset({
      postId: args.postId,
      asset: "thumbnail",
      value: args.thumbnailUrl,
      storageKey: args.thumbnailStorageKey,
      provider: args.thumbnailStorageProvider,
    }),
  ]);

  return { mediaSrc, thumbnailSrc, previewSrc: thumbnailSrc || mediaSrc };
}
