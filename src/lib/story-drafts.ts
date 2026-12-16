import { supabase } from "@/integrations/supabase/client";
import { deleteAccountStorageFile, uploadAccountStorageFile } from "@/lib/account-storage-upload";
import type { StoryEditorState } from "@/lib/story-editor";

export type StoryDraftSummary = {
  id: string;
  caption: string;
  media_paths: string[];
  media_type: string | null;
  story_editor_state: StoryEditorState;
  story_audience: StoryEditorState["audience"];
  story_reply_permission: StoryEditorState["replyPermission"];
  updated_at: string;
};

export async function listStoryDrafts(userId: string): Promise<StoryDraftSummary[]> {
  const { data, error } = await (supabase as any)
    .from("creator_drafts")
    .select("id,caption,media_paths,media_type,story_editor_state,story_audience,story_reply_permission,updated_at")
    .eq("user_id", userId)
    .eq("content_type", "story")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as StoryDraftSummary[];
}

export async function saveStoryDraft(input: {
  userId: string;
  draftId?: string | null;
  mediaPath?: string | null;
  file?: File | null;
  caption: string;
  editorState: StoryEditorState;
}): Promise<{ id: string; mediaPath: string }> {
  let mediaPath = input.mediaPath ?? null;
  let uploadedNewMedia = false;
  if (!mediaPath) {
    if (!input.file) throw new Error("Choose media before saving a Story draft.");
    const extension = input.file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    mediaPath = `${input.userId}/stories/${crypto.randomUUID()}.${extension}`;
    await uploadAccountStorageFile("creator-drafts", mediaPath, input.file, {
      contentType: input.file.type,
      cacheControl: "86400",
      skipDailyLimit: true,
    });
    uploadedNewMedia = true;
  }

  const payload = {
    user_id: input.userId,
    caption: input.caption,
    media_paths: [mediaPath],
    media_type: input.file?.type.startsWith("video/") ? "video" : input.file?.type.startsWith("image/") ? "image" : null,
    content_type: "story",
    audience: "private",
    filter: input.editorState.filter,
    format: "story",
    story_editor_state: input.editorState,
    story_audience: input.editorState.audience,
    story_reply_permission: input.editorState.replyPermission,
    updated_at: new Date().toISOString(),
  };

  const result = input.draftId
    ? await (supabase as any).from("creator_drafts").update(payload).eq("id", input.draftId).eq("user_id", input.userId).select("id").single()
    : await (supabase as any).from("creator_drafts").insert(payload).select("id").single();

  if (result.error || !result.data?.id) {
    if (uploadedNewMedia) await deleteAccountStorageFile("creator-drafts", mediaPath).catch(() => undefined);
    throw result.error ?? new Error("Your Story draft could not be saved.");
  }
  return { id: result.data.id as string, mediaPath };
}

export async function restoreStoryDraft(userId: string, draftId: string): Promise<{
  draft: StoryDraftSummary;
  file: File;
}> {
  const { data, error } = await (supabase as any)
    .from("creator_drafts")
    .select("id,caption,media_paths,media_type,story_editor_state,story_audience,story_reply_permission,updated_at")
    .eq("id", draftId)
    .eq("user_id", userId)
    .eq("content_type", "story")
    .single();
  if (error) throw error;
  const draft = data as StoryDraftSummary;
  const mediaPath = draft.media_paths[0];
  if (!mediaPath) throw new Error("This Story draft has no saved media.");
  const { data: blob, error: downloadError } = await supabase.storage.from("creator-drafts").download(mediaPath);
  if (downloadError || !blob) throw downloadError ?? new Error("The draft media could not be downloaded.");
  const fileName = mediaPath.split("/").pop() ?? "story-media";
  const fallbackType = fileName.toLowerCase().endsWith(".mp4") ? "video/mp4" : "image/jpeg";
  return { draft, file: new File([blob], fileName, { type: blob.type || fallbackType }) };
}

export async function deleteStoryDraft(userId: string, draftId: string): Promise<void> {
  const { data, error } = await (supabase as any)
    .from("creator_drafts")
    .select("media_paths")
    .eq("id", draftId)
    .eq("user_id", userId)
    .eq("content_type", "story")
    .single();
  if (error) throw error;
  const paths = (data?.media_paths ?? []) as string[];
  for (const path of paths) await deleteAccountStorageFile("creator-drafts", path);
  const { error: deleteError } = await (supabase as any)
    .from("creator_drafts")
    .delete()
    .eq("id", draftId)
    .eq("user_id", userId);
  if (deleteError) throw deleteError;
}
