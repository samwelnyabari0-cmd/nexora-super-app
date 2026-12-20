export type VideoHistoryEntry = { postId: string; watchedAt: string };
export type VideoPlaylist = { id: string; name: string; postIds: string[]; createdAt: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function parseVideoHistory(serialized: string | null | undefined): VideoHistoryEntry[] {
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is VideoHistoryEntry =>
      isRecord(entry) && typeof entry.postId === "string" && entry.postId.length > 0 &&
      typeof entry.watchedAt === "string" && Number.isFinite(Date.parse(entry.watchedAt)),
    ).slice(0, 100);
  } catch {
    return [];
  }
}

export function recordVideoHistory(
  entries: VideoHistoryEntry[],
  postId: string,
  watchedAt = new Date().toISOString(),
  limit = 100,
): VideoHistoryEntry[] {
  if (!postId.trim() || !Number.isFinite(Date.parse(watchedAt))) return entries.slice(0, limit);
  return [{ postId, watchedAt }, ...entries.filter((entry) => entry.postId !== postId)].slice(0, Math.max(1, limit));
}

export function parseVideoPlaylists(serialized: string | null | undefined): VideoPlaylist[] {
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is VideoPlaylist =>
      isRecord(entry) && typeof entry.id === "string" && typeof entry.name === "string" &&
      entry.name.trim().length > 0 && Array.isArray(entry.postIds) &&
      entry.postIds.every((id) => typeof id === "string") &&
      typeof entry.createdAt === "string",
    ).map((entry) => ({ ...entry, postIds: [...new Set(entry.postIds)] }));
  } catch {
    return [];
  }
}

export function createVideoPlaylist(
  playlists: VideoPlaylist[],
  name: string,
  id = `playlist-${Date.now()}`,
  createdAt = new Date().toISOString(),
): VideoPlaylist[] {
  const normalizedName = name.trim().slice(0, 60);
  if (!normalizedName || playlists.some((playlist) => playlist.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) return playlists;
  return [{ id, name: normalizedName, postIds: [], createdAt }, ...playlists];
}

export function addVideoToPlaylist(
  playlists: VideoPlaylist[],
  playlistId: string,
  postId: string,
): VideoPlaylist[] {
  if (!postId) return playlists;
  return playlists.map((playlist) => playlist.id === playlistId && !playlist.postIds.includes(postId)
    ? { ...playlist, postIds: [...playlist.postIds, postId] }
    : playlist);
}
