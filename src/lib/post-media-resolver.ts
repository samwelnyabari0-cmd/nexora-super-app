import { supabase } from "@/integrations/supabase/client";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";

export type PostMediaAsset = "media" | "thumbnail";
export type PostMediaProvider = "supabase" | "r2" | null | undefined;

export function firstPostMediaValue(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      const first = parsed.find(
        (entry): entry is string => typeof entry === "string" && entry.length > 0,
      );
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
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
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
const isHttpUrl = (value: string | undefined): boolean =>
  Boolean(
    value &&
    (value.toLowerCase().startsWith("http://") || value.toLowerCase().startsWith("https://")),
  );

function shֻǱ˞