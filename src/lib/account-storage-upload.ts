import { supabase } from "@/integrations/supabase/client";

export type AccountStorageBucket = "chat-media" | "academy-videos" | "academy-resources" | "post-media";

export async function uploadAccountStorageFile(
  bucket: AccountStorageBucket,
  path: string,
  file: File | Blob,
  options: { contentType?: string; cacheControl?: string; upsert?: boolean } = {},
): Promise<void> {
  const { error: reserveError } = await (supabase as any).rpc("reserve_account_storage", {
    p_provider: "supabase",
    p_bucket_id: bucket,
    p_object_key: path,
    p_bytes: file.size,
  });
  if (reserveError) throw new Error(reserveError.message || "Your account storage limit has been reached.");

  const { error: uploadError } = await (supabase as any).storage.from(bucket).upload(path, file, {
    cacheControl: options.cacheControl ?? "3600",
    upsert: options.upsert ?? false,
    ...(options.contentType ? { contentType: options.contentType } : {}),
  });
  if (uploadError) {
    await (supabase as any).rpc("release_account_storage_reservation", {
      p_provider: "supabase", p_bucket_id: bucket, p_object_key: path,
    });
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
    if (!removeError) {
      await (supabase as any).rpc("release_account_storage_object", {
        p_provider: "supabase", p_bucket_id: bucket, p_object_key: path,
      });
    }
    await (supabase as any).rpc("release_account_storage_reservation", {
      p_provider: "supabase", p_bucket_id: bucket, p_object_key: path,
    });
    throw new Error(commitError.message || "Could not update your account storage usage.");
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
