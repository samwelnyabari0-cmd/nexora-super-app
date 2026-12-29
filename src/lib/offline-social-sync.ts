import { supabase } from "@/integrations/supabase/client";
import { flushOfflineActionQueue } from "@/lib/offline-action-sync";
import { getOfflineActionBlob } from "@/lib/offline-storage";
import type { OfflineAction } from "@/lib/offline-storage";

function payloadString(action: OfflineAction, key: string): string {
  const value = action.payload[key];
  if (typeof value !== "string" || !value) throw new Error(`Offline action is missing ${key}.`);
  return value;
}

async function uploadOfflinePostAttachment(blob: NonNullable<Awaited<ReturnType<typeof getOfflineActionBlob>>>): Promise<void> {
  if (!blob.bucket || !blob.path) throw new Error("A queued attachment is missing its storage destination.");
  const storage = supabase.storage.from(blob.bucket);
  const isCover = blob.name === "post-cover";

  // Both reservation RPCs are idempotent by owner/provider/object key. Keeping
  // them active across an interrupted request lets a retry finish accounting.
  if (!isCover) {
    const { error: dailyReserveError } = await (supabase as any).rpc("reserve_daily_media_upload", {
      p_object_key: blob.path,
      p_provider: "supabase",
    });
    if (dailyReserveError) throw dailyReserveError;
  }

  const { error: storageReserveError } = await (supabase as any).rpc("reserve_account_storage", {
    p_provider: "supabase",
    p_bucket_id: blob.bucket,
    p_object_key: blob.path,
    p_bytes: blob.size,
  });
  if (storageReserveError) {
    if (!isCover) {
      await (supabase as any).rpc("release_daily_media_upload", {
        p_object_key: blob.path,
        p_provider: "supabase",
      });
    }
    throw storageReserveError;
  }

  // A previous attempt may have completed the object upload but lost its
  // response, or crashed before quota finalization. Never upload it twice.
  const slash = blob.path.lastIndexOf("/");
  const folder = slash >= 0 ? blob.path.slice(0, slash) : "";
  const fileName = slash >= 0 ? blob.path.slice(slash + 1) : blob.path;
  const { data: existingObjects, error: listError } = await storage.list(folder, { search: fileName });
  if (listError) throw listError;
  const objectExists = (existingObjects ?? []).some((item: { name: string }) => item.name === fileName);

  if (!objectExists) {
    const { error: uploadError } = await storage.upload(
      blob.path,
      blob.blob,
      { contentType: blob.mimeType || "application/octet-stream", upsert: false },
    );
    // The response can be lost after storage has accepted the object. Keep
    // reservations so the next replay can discover the object and finalize.
    if (uploadError) throw uploadError;
  }

  const { error: storageCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
    p_provider: "supabase",
    p_bucket_id: blob.bucket,
    p_object_key: blob.path,
    p_actual_bytes: blob.size,
  });
  if (storageCommitError) throw storageCommitError;

  if (!isCover) {
    const { error: dailyCommitError } = await (supabase as any).rpc("complete_daily_media_upload", {
      p_object_key: blob.path,
      p_provider: "supabase",
    });
    // Do not delete an uploaded/committed object on a quota-finalization
    // interruption. The idempotent completion RPCs make the next replay safe.
    if (dailyCommitError) throw dailyCommitError;
  }
}

export async function applyOfflineSocialAction(action: OfflineAction): Promise<{ serverId?: string } | void> {
  const db = supabase as any;
  for (const blobId of action.blobIds) {
    const queuedBlob = await getOfflineActionBlob(action.ownerId, blobId);
    if (!queuedBlob?.bucket || !queuedBlob.path) {
      throw new Error("A queued attachment is missing its storage destination.");
    }
    if (action.kind === "post.create" && queuedBlob.bucket === "post-media") {
      await uploadOfflinePostAttachment(queuedBlob);
      continue;
    }
    const { error: uploadError } = await supabase.storage.from(queuedBlob.bucket).upload(
      queuedBlob.path,
      queuedBlob.blob,
      { contentType: queuedBlob.mimeType || "application/octet-stream", upsert: true },
    );
    if (uploadError) throw uploadError;
  }
  switch (action.kind) {
    case "post.like": {
      const { error } = await db.rpc("like_user_media_post", { target_post_id: payloadString(action, "postId") });
      if (error) throw error;
      return;
    }
    case "post.unlike": {
      const { error } = await db.rpc("unlike_user_media_post", { target_post_id: payloadString(action, "postId") });
      if (error) throw error;
      return;
    }
    case "post.bookmark": {
      const { error } = await db.from("user_media_post_bookmarks").upsert(
        { user_id: action.ownerId, post_id: payloadString(action, "postId") },
        { onConflict: "user_id,post_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      return;
    }
    case "post.unbookmark": {
      const { error } = await db.from("user_media_post_bookmarks").delete()
        .eq("user_id", action.ownerId).eq("post_id", payloadString(action, "postId"));
      if (error) throw error;
      return;
    }
    case "post.repost": {
      const { error } = await db.rpc("repost_user_media_post", {
        target_post_id: payloadString(action, "postId"),
      });
      if (error) throw error;
      return;
    }
    case "post.unrepost": {
      const { error } = await db.rpc("unrepost_user_media_post", {
        target_post_id: payloadString(action, "postId"),
      });
      if (error) throw error;
      return;
    }
    case "post.comment": {
      const { data, error } = await db.rpc("add_user_media_post_comment_idempotent", {
        target_post_id: payloadString(action, "postId"),
        comment_text: payloadString(action, "text"),
        client_request_id: action.id,
      });
      if (error) throw error;
      if (!data) throw new Error("The server did not confirm the comment.");
      return { serverId: String(data) };
    }
    case "post.create": {
      const row = action.payload.row;
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Queued post has no canonical row payload.");
      const { data, error } = await db.from("user_media_posts")
        .insert({ ...(row as Record<string, unknown>), id: action.id, user_id: action.ownerId })
        .select("id").single();
      if (error?.code === "23505") {
        const { data: existing, error: lookupError } = await db.from("user_media_posts")
          .select("id")
          .eq("id", action.id)
          .eq("user_id", action.ownerId)
          .maybeSingle();
        if (lookupError || !existing?.id) throw lookupError ?? error;
        return { serverId: String(existing.id) };
      }
      if (error) throw error;
      return { serverId: String(data.id) };
    }
    case "draft.upsert": {
      const row = action.payload.row;
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Queued draft has no canonical row payload.");
      const { error } = await db.from("creator_drafts").upsert(
        { ...(row as Record<string, unknown>), id: action.id, user_id: action.ownerId },
        { onConflict: "id" },
      );
      if (error) throw error;
      return;
    }
    case "draft.delete": {
      const { error } = await db.from("creator_drafts").delete().eq("id", payloadString(action, "draftId")).eq("user_id", action.ownerId);
      if (error) throw error;
      return;
    }
    case "message.direct":
    case "message.group": {
      const table = action.kind === "message.direct" ? "direct_messages" : "chat_group_messages";
      const row = action.payload.row;
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Queued message has no canonical row payload.");
      const { error } = await db.from(table).insert(
        { ...(row as Record<string, unknown>), client_request_id: action.id, sender_id: action.ownerId },
      );
      if (error?.code === "23505") {
        const { data: existing, error: lookupError } = await db.from(table)
          .select("id")
          .eq("client_request_id", action.id)
          .eq("sender_id", action.ownerId)
          .maybeSingle();
        if (lookupError || !existing?.id) throw lookupError ?? error;
      } else if (error) {
        throw error;
      }
      return;
    }
    default:
      return;
  }
}

const activeSyncs = new Map<string, Promise<Awaited<ReturnType<typeof flushOfflineActionQueue>>>>();

/**
 * A reconnect event, a new enqueue event, and a foreground resume can happen
 * together. Share one flush per account so two tabs/events do not replay the
 * same IndexedDB records concurrently.
 */
export function syncNexoraOfflineActions(ownerId: string) {
  const existing = activeSyncs.get(ownerId);
  if (existing) return existing;

  const run = flushOfflineActionQueue(ownerId, {
    "post.like": applyOfflineSocialAction,
    "post.unlike": applyOfflineSocialAction,
    "post.bookmark": applyOfflineSocialAction,
    "post.unbookmark": applyOfflineSocialAction,
    "post.repost": applyOfflineSocialAction,
    "post.unrepost": applyOfflineSocialAction,
    "post.comment": applyOfflineSocialAction,
    "post.create": applyOfflineSocialAction,
    "draft.upsert": applyOfflineSocialAction,
    "draft.delete": applyOfflineSocialAction,
    "message.direct": applyOfflineSocialAction,
    "message.group": applyOfflineSocialAction,
  }).finally(() => {
    if (activeSyncs.get(ownerId) === run) activeSyncs.delete(ownerId);
  });
  activeSyncs.set(ownerId, run);
  return run;
}
