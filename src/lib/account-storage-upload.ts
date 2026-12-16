import { supabase } from "@/integrations/supabase/client";

export type AccountStorageBucket = "chat-media" | "academy-videos" | "academy-resources" | "post-media" | "creator-music" | "creator-drafts" | "story-media";

type UploadOptions = {
  contentType?: string;
  cacheControl?: string;
  upsert?: boolean;
  skipDailyLimit?: boolean;
};

export async function uploadAccountStorageFile(
  bucket: AccountStorageBucket,
  path: string,
  file: File | Blob,
  options: UploadOptions = {},
): Promise<void> {
  const trackDailyUsage = options.skipDailyLimit !== true;
  const dailyProvider = bucket === "post-media" || bucket === "creator-music" || bucket === "story-media" ? "supabase" : bucket;

  if (trackDailyUsage) {
    const { error: dailyReserveError } = await (supabase as any).rpc("reserve_daily_media_upload", {
      p_object_key: path,
      p_provider: dailyProvider,
    });
    if (dailyReserveError) throw new Error(dailyReserveError.message || "Your daily upload limit has been reached.");
  }

  const { error: reserveError } = await (supabase as any).rpc("reserve_account_storage", {
    p_provider: "supabase",
    p_bucket_id: bucket,
    p_object_key: path,
    p_bytes: file.size,
  });
  if (reserveError) {
    if (trackDailyUsage) {
      await (supabase as any).rpc("release_daily_media_upload", { p_object_key: path, p_provider: dailyProvider });
    }
    throw new Error(reserveError.message || "Your account storage limit has been reached.");
  }

  const { error: uploadError } = await (supabase as any).storage.from(bucket).upload(path, file, {
    cacheControl: options.cacheControl ?? "3600",
    upsert: options.upsert ?? false,
    ...(options.contentType ? { contentType: options.contentType } : {}),
  });
  if (uploadError) {
    await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: bucket, p_object_key: path });
    if (trackDailyUsage) {
      await (supabase as any).rpc("release_daily_media_upload", { p_object_key: path, p_provider: dailyProvider });
    }
    throw new Error(uploadError.message || "The file could not be uploaded.");
  }

  const { error: commitError } = await (supabase as any).rpc("complete_account_storage_upload", {
    p_provider: "supabase",
    p_bucket_id: bucket,
    p_object_key: path,
    p_actual_bytes: file.size,
  });
  if (commitError) {
    const { error: removeError } = await (supabase as any).storage.from(bucket).remove([path]);
    if (!removeError) await (supabase as any).rpc("release_account_storage_object", { p_provider: "supabase", p_bucket_id: bucket, p_object_key: path });
    await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: bucket, p_object_key: path });
    if (trackDailyUsage) {
      await (supabase as any).rpc("release_daily_media_upload", { p_object_key: path, p_provider: dailyProvider });
    }
    throw new Error(commitError.message || "Could not update your account storage usage.");
  }

  if (trackDailyUsage) {
    const { error: dailyCommitError } = await (supabase as any).rpc("complete_daily_media_upload", {
      p_object_key: path,
      p_provider: dailyProvider,
    });
    if (dailyCommitError) {
      const { error: removeError } = await (supabase as any).storage.from(bucket).remove([path]);
      if (!removeError) await (supabase as any).rpc("release_account_storage_object", { p_provider: "supabase", p_bucket_id: bucket, p_object_key: path });
      await (supabase as any).rpc("release_daily_media_upload", { p_object_key: path, p_provider: dailyProvider });
      throw new Error(dailyCommitError.message || "Could not finalize your daily upload allowance.");
    }
  }
}

export async function deleteAccountStorageFile(bucket: AccountStorageBucket, path: string): Promise<void> {
  const { error } = await (supabase as any).storage.from(bucket).remove([path]);
  if (error) throw new Error(error.message || "The stored file could not be deleted.");
  const { error: releaseError } = await (supabase as any).rpc("release_account_storage_object", {
    p_provider: "supabase", p_bucket_id: bucket, p_object_key: path,
  });
  if (releaseError) throw new Error(releaseError.message || "The file was deleted but storage usage could not be refreshed.");
}
