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

export function collectFeedStorageSigningPaths(rows: readonly FeedMediaSigningRow[]) {
  const mediaPaths = new Set<string>();
  const thumbnailPaths = new Set<string>();

  for (const row of rows) {
    if (
      row.media_storage_provider !== "r2" &&
      (row.media_url || row.media_storage_key) &&
      !isPublicUrl(row.media_url ?? "")
    ) {
      mediaPaths.add(row.media_storage_key || row.media_url);
    }

    if (
      row.thumbnail_storage_provider !== "r2" &&
      (row.thumbnail_url || row.thumbnail_storage_key) &&
      !isPublicUrl(row.thumbnail_url ?? "")
    ) {
      thumbnailPaths.add(row.thumbnail_storage_key || row.thumbnail_url);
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
