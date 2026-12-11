export type FeedMediaSigningRow = {
  media_storage_provider?: string | null;
  media_url?: string | null;
  media_storage_key?: string | null;
  thumbnail_storage_provider?: string | null;
  thumbnail_url?: string | null;
  thumbnail_storage_key?: string | null;
};

export type SignedStorageUrlResult = {
  path?: string | null;
  signedUrl?: string | null;
};

const isPublicUrl = (value: string) => /^https?:\/\//i.test(value);

function firstStoredPath(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.find((entry): entry is string => typeof entry === "string" && entry.length > 0);
  } catch {
    // Legacy rows may contain a single URL or storage path.
  }
  return value;
}

export function collectFeedStorageSigningPaths(rows: readonly FeedMediaSigningRow[]) {
  const mediaPaths = new Set<string>();
  const thumbnailPaths = new Set<string>();

  for (const row of rows) {
    const mediaPath = row.media_storage_key || firstStoredPath(row.media_url);
    if (row.media_storage_provider !== "r2" && mediaPath && !isPublicUrl(row.media_url ?? "")) {
      mediaPaths.add(mediaPath);
    }

    const thumbnailPath = row.thumbnail_storage_key || firstStoredPath(row.thumbnail_url);
    if (row.thumbnail_storage_provider !== "r2" && thumbnailPath && !isPublicUrl(row.thumbnail_url ?? "")) {
      thumbnailPaths.add(thumbnailPath);
    }
  }

  return {
    mediaPaths: [...mediaPaths],
    thumbnailPaths: [...thumbnailPaths],
  };
}

export function createSignedStorageUrlMap(items: readonly SignedStorageUrlResult[] | null | undefined) {
  const urls = new Map<string, string>();
  for (const item of items ?? []) {
    if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}
