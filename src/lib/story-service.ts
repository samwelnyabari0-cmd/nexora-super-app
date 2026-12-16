import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoryEditorState } from "@/lib/story-editor";

export type NexoraStory = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: "image" | "video";
  duration_ms: number;
  caption: string | null;
  editor_state?: StoryEditorState | null;
  created_at: string;
  expires_at: string;
  author: { id: string; handle: string; avatar_url: string | null } | null;
  isSeen: boolean;
};
export type StoryGroup = {
  user: NonNullable<NexoraStory["author"]>;
  isOwn: boolean;
  hasUnseen: boolean;
  stories: NexoraStory[];
};

export async function fetchStoryTray(
  supabase: SupabaseClient,
  currentUserId: string,
): Promise<StoryGroup[]> {
  const { data, error } = await (supabase as any).rpc("get_active_stories_tray");
  if (error) throw error;
  const stories = (data ?? []) as unknown as Omit<NexoraStory, "isSeen">[];
  if (!stories.length) return [];

  const ids = stories.map((story) => story.id);
  const [{ data: views, error: viewsError }, { data: editorRows, error: editorError }] = await Promise.all([
    (supabase as any).from("story_views").select("story_id").eq("viewer_id", currentUserId).in("story_id", ids),
    (supabase as any).from("stories").select("id,editor_state,media_storage_bucket,media_storage_key,media_storage_provider").in("id", ids),
  ]);
  if (viewsError) throw viewsError;
  if (editorError) throw editorError;
  const seen = new Set((views ?? []).map((view) => view.story_id));
  const editorStates = new Map((editorRows ?? []).map((row: { id: string; editor_state: StoryEditorState | null }) => [row.id, row.editor_state]));
  const signedMediaUrls = new Map<string, string>();
  await Promise.all((editorRows ?? []).map(async (row: {
    id: string;
    media_storage_bucket: string | null;
    media_storage_key: string | null;
    media_storage_provider: string | null;
  }) => {
    if (row.media_storage_provider !== "supabase" || !row.media_storage_bucket || !row.media_storage_key) return;
    const { data: signed, error: signingError } = await supabase.storage
      .from(row.media_storage_bucket)
      .createSignedUrl(row.media_storage_key, 60 * 60);
    if (!signingError && signed?.signedUrl) signedMediaUrls.set(row.id, signed.signedUrl);
  }));
  const groups = new Map<string, StoryGroup>();

  for (const story of stories) {
    if (!story.author) continue;
    const group = groups.get(story.user_id) ?? {
      user: story.author,
      isOwn: story.user_id === currentUserId,
      hasUnseen: false,
      stories: [],
    };
    const isSeen = seen.has(story.id);
    group.hasUnseen ||= !isSeen;
    group.stories.push({ ...story, media_url: signedMediaUrls.get(story.id) ?? story.media_url, editor_state: editorStates.get(story.id) ?? null, isSeen });
    groups.set(story.user_id, group);
  }

  return [...groups.values()].sort((a, b) => {
    if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    return new Date(b.stories.at(-1)?.created_at ?? 0).getTime()
      - new Date(a.stories.at(-1)?.created_at ?? 0).getTime();
  });
}

export async function markStoryViewed(
  supabase: SupabaseClient,
  storyId: string,
  viewerId: string,
): Promise<void> {
  const { error } = await (supabase as any).from("story_views").insert({
    story_id: storyId,
    viewer_id: viewerId,
  });
  // A duplicate view is expected when a viewer reopens a Story.
  if (error && error.code !== "23505") throw error;
}

export async function sendStoryReply(
  supabase: SupabaseClient,
  story: Pick<NexoraStory, "id" | "user_id">,
  senderId: string,
  body: string,
): Promise<void> {
  const cleanBody = body.trim();
  if (!cleanBody || cleanBody.length > 1000) throw new Error("Reply must be 1–1000 characters.");
  const { error } = await (supabase as any).from("story_replies").insert({
    story_id: story.id,
    sender_id: senderId,
    recipient_id: story.user_id,
    body: cleanBody,
  });
  if (error) throw error;
}
export async function setStoryCloseFriend(
  supabase: SupabaseClient,
  ownerId: string,
  friendId: string,
  enabled: boolean,
): Promise<void> {
  if (ownerId === friendId) throw new Error("You cannot add yourself to Close Friends.");
  const query = (supabase as any).from("story_close_friends");
  const result = enabled
    ? await query.upsert({ owner_id: ownerId, friend_id: friendId }, { onConflict: "owner_id,friend_id" })
    : await query.delete().eq("owner_id", ownerId).eq("friend_id", friendId);
  if (result.error) throw result.error;
}

export async function setStoryHiddenUser(
  supabase: SupabaseClient,
  ownerId: string,
  hiddenUserId: string,
  hidden: boolean,
): Promise<void> {
  if (ownerId === hiddenUserId) throw new Error("You cannot hide your Story from yourself.");
  const query = (supabase as any).from("story_hidden_users");
  const result = hidden
    ? await query.upsert({ owner_id: ownerId, hidden_user_id: hiddenUserId }, { onConflict: "owner_id,hidden_user_id" })
    : await query.delete().eq("owner_id", ownerId).eq("hidden_user_id", hiddenUserId);
  if (result.error) throw result.error;
}

