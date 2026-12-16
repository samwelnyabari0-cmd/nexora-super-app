import { supabase } from "@/integrations/supabase/client";
import { deleteAccountStorageFile, uploadAccountStorageFile } from "@/lib/account-storage-upload";

export type CreatorMusicVisibility = "private" | "public";
export type CreatorMusicTrack = {
  id: string;
  owner_id: string;
  title: string;
  artist_name: string;
  storage_key: string;
  mime_type: string;
  file_size_bytes: number;
  duration_ms: number | null;
  visibility: CreatorMusicVisibility;
  rights_confirmed: boolean;
  status: "active" | "removed";
  created_at: string;
  playbackUrl?: string;
};

export const CREATOR_MUSIC_MAX_BYTES = 30 * 1024 * 1024;
export const CREATOR_MUSIC_MIME_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
] as const;

export function validateCreatorMusicFile(file: Pick<File, "type" | "size">): string | null {
  if (!CREATOR_MUSIC_MIME_TYPES.includes(file.type as (typeof CREATOR_MUSIC_MIME_TYPES)[number])) {
    return "Choose a supported audio file (MP3, MP4, AAC, WAV, OGG, WebM or FLAC).";
  }
  if (file.size <= 0 || file.size > CREATOR_MUSIC_MAX_BYTES) {
    return "Music files must be larger than 0 bytes and no bigger than 30 MB.";
  }
  return null;
}

export async function uploadCreatorMusicTrack(input: {
  userId: string;
  file: File;
  title: string;
  artistName?: string;
  visibility: CreatorMusicVisibility;
  rightsConfirmed: boolean;
  durationMs?: number | null;
}): Promise<CreatorMusicTrack> {
  const validationError = validateCreatorMusicFile(input.file);
  if (validationError) throw new Error(validationError);
  const title = input.title.trim();
  const artistName = input.artistName?.trim() ?? "";
  if (!title || title.length > 120) throw new Error("Track title must be 1–120 characters.");
  if (artistName.length > 120) throw new Error("Artist name must be 120 characters or fewer.");
  if (!input.rightsConfirmed) throw new Error("Confirm that you own or have permission to upload this music.");
  if (input.visibility === "public" && !input.rightsConfirmed) {
    throw new Error("Permission confirmation is required before publishing a track.");
  }

  const extension = input.file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "audio";
  const storageKey = `${input.userId}/music/${crypto.randomUUID()}.${extension}`;
  await uploadAccountStorageFile("creator-music", storageKey, input.file, {
    contentType: input.file.type,
    cacheControl: "86400",
  });

  const { data, error } = await (supabase as any)
    .from("creator_music_tracks")
    .insert({
      owner_id: input.userId,
      title,
      artist_name: artistName,
      storage_key: storageKey,
      mime_type: input.file.type,
      file_size_bytes: input.file.size,
      duration_ms: input.durationMs ?? null,
      visibility: input.visibility,
      rights_confirmed: true,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !data) {
    await deleteAccountStorageFile("creator-music", storageKey).catch(() => undefined);
    await (supabase as any).rpc("release_daily_media_upload", {
      p_object_key: storageKey,
      p_provider: "supabase",
    }).catch(() => undefined);
    throw error ?? new Error("The track could not be saved to your library.");
  }
  return data as CreatorMusicTrack;
}

export async function listCreatorMusicTracks(): Promise<CreatorMusicTrack[]> {
  const { data, error } = await (supabase as any)
    .from("creator_music_tracks")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false });
  if (error) throw error;

  return Promise.all((data ?? []).map(async (track: CreatorMusicTrack) => {
    const { data: signed, error: signedError } = await supabase.storage
      .from("creator-music")
      .createSignedUrl(track.storage_key, 60 * 60);
    if (signedError) return track;
    return { ...track, playbackUrl: signed.signedUrl };
  }));
}

export async function setCreatorMusicVisibility(
  trackId: string,
  visibility: CreatorMusicVisibility,
  rightsConfirmed: boolean,
): Promise<void> {
  if (visibility === "public" && !rightsConfirmed) {
    throw new Error("Confirm that you own or have permission to publish this track.");
  }
  const { error } = await (supabase as any)
    .from("creator_music_tracks")
    .update({ visibility, rights_confirmed: rightsConfirmed })
    .eq("id", trackId);
  if (error) throw error;
}

export async function reportCreatorMusicTrack(trackId: string, reporterId: string, reason: string): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 3 || cleanReason.length > 500) {
    throw new Error("Please provide a report reason between 3 and 500 characters.");
  }
  const { error } = await (supabase as any).from("creator_music_reports").insert({
    track_id: trackId,
    reporter_id: reporterId,
    reason: cleanReason,
  });
  if (error) throw error;
}
export async function removeCreatorMusicTrack(track: Pick<CreatorMusicTrack, "id" | "storage_key">): Promise<void> {
  const { error } = await (supabase as any)
    .from("creator_music_tracks")
    .update({ status: "removed", visibility: "private" })
    .eq("id", track.id);
  if (error) throw error;
  await deleteAccountStorageFile("creator-music", track.storage_key);
}

