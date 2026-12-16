import type { SupabaseClient } from "@supabase/supabase-js";

export type NexoraStory = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: "image" | "video";
  duration_ms: number;
  caption: string | null;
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
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("stories")
    .select("id,user_id,media_url,media_type,duration_ms,caption,created_at,expires_at,author:profiles!stories_user_id_fkey(id,handle,avatar_url)")
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true });
  if (error) throw error;
  const stories = (data ?? []) as unknown as Omit<NexoraStory, "isSeen">[];
  if (!stories.length) return [];

  const ids = stories.map((story) => story.id);
  const { data: views, error: viewsError } = await supabase
    .from("story_views")
    .select("story_id")
    .eq("viewer_id", currentUserId)
    .in("story_id", ids);
  if (viewsError) throw viewsError;
  const seen = new Set((views ?? []).map((view) => view.story_id));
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
    group.stories.push({ ...story, isSeen });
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
  const { error } = await supabase.from("story_views").insert({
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
  const { error } = await supabase.from("story_replies").insert({
    story_id: story.id,
    sender_id: senderId,
    recipient_id: story.user_id,
    body: cleanBody,
  });
  if (error) throw error;
}
