export type FeedMediaItemSigningRow = {
  storage_path?: string | null;
  storage_provider?: string | null;
  position?: number | null;
  media_type?: string | null;
  frame_ratio?: string | null;
  focal_x?: number | null;
  focal_y?: number | null;
  zoom?: number | null;
  is_cover?: boolean | null;
};

export type FeedMediaSigningRow = {
  media_storage_provider?: string | null;
  media_url?: string | null;
  media_storage_key?: string | null;
  media_items?: readonly FeedMediaItemSigningRow[] | null;
  thumbnail_storage_provider?: string | null;
  thumbnail_url?: string | null;
  thumbnail_storage_key?: string | null;
};

export type SignedStorageUrlResult = {
  path?: string | null;
  signedUrl?: string | null;
};

const isPublicUrl = (value: string) => /^https?:\/\//i.test(value);

export function storedMediaPaths(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
    }
  } catch {
    // Legacy rows may contain a single URL or storage path.
  }
  return [value];
}

export function collectFeedStorageSigningPaths(rows: readonly FeedMediaSigningRow[]) {
  const mediaPaths = new Set<string>();
  const thumbnailPaths = new Set<string>();

  for (const row of rows) {
    if (row.media_storage_provider !== "r2") {
      for (const path of storedMediaPaths(row.media_url)) if (!isPublicUrl(path)) mediaPaths.add(path);
      if (row.media_storage_key && !isPublicUrl(row.media_storage_key)) mediaPaths.add(row.media_storage_key);
      for (const item of row.media_items ?? []) {
        const path = item.storage_path;
        if (item.storage_provider !== "r2" && path && !isPublicUrl(path)) mediaPaths.add(path);
      }
    }

    if (row.thumbnail_storage_provider !== "r2") {
      for (const path of storedMediaPaths(row.thumbnail_url)) if (!isPublicUrl(path)) thumbnailPaths.add(path);
      if (row.thumbnail_storage_key && !isPublicUrl(row.thumbnail_storage_key)) thumbnailPaths.add(row.thumbnail_storage_key);
    }
  }

  return { mediaPaths: [...mediaPaths], thumbnailPaths: [...thumbnailPaths] };
}

export function createSignedStorageUrlMap(items: readonly SignedStorageUrlResult[] | null | undefined) {
  const urls = new Map<string, string>();
  for (const item of items ?? []) {
    if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

/** Attach each carousel slide to its own durable source instead of reusing the post cover URL. */
export function resolveFeedMediaItems(
  items: readonly FeedMediaItemSigningRow[] | null | undefined,
  mediaUrl: string | null | undefined,
  mediaType: string | null | undefined,
  signedUrls: ReadonlyMap<string, string>,
  fallbackMediaUrl?: string,
  defaultProvider?: string | null,
) {
  const storedPaths = storedMediaPaths(mediaUrl);
  const sourceItems = items?.length
    ? items
    : storedPaths.length > 1
      ? storedPaths.map((storage_path, position) => ({ storage_path, position }))
      : [];

  return sourceItems.map((item, index) => {
    const position = Number.isInteger(item.position) ? Number(item.position) : index;
    const storagePath = item.storage_path ?? storedPaths[position] ?? (position === 0 ? storedPaths[0] : null);
    const provider = item.storage_provider ?? defaultProvider ?? "supabase";
    const directUrl = storagePath && isPublicUrl(storagePath) ? storagePath : undefined;
    const isCover = item.is_cover ?? index === 0;
    const src = directUrl ?? (provider === "r2"
      ? (isCover || index === 0 ? fallbackMediaUrl : undefined)
      : storagePath ? signedUrls.get(storagePath) : undefined);

    return {
      ...item,
      position,
      media_type: item.media_type ?? mediaType ?? "",
      frame_ratio: item.frame_ratio ?? "original",
      focal_x: Number(item.focal_x ?? 50),
      focal_y: Number(item.focal_y ?? 50),
      zoom: Number(item.zoom ?? 1),
      is_cover: isCover,
      storage_path: storagePath,
      storage_provider: provider,
      src,
    };
  });
}
