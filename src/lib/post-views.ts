import { supabase } from "@/integrations/supabase/client";
import type { CreatorAnalyticsSource } from "@/lib/creator-analytics";

function createEventKey() {
  return crypto.randomUUID();
}

async function recordCreatorContentEvent(postId: string, eventType: "impression" | "view", source: CreatorAnalyticsSource) {
  const { error } = await (supabase as any).rpc("record_creator_content_event", {
    p_post_id: postId,
    p_event_type: eventType,
    p_source: source,
    p_event_key: createEventKey(),
  });
  if (error) console.debug(`NEXORA ${eventType} attribution could not be recorded:`, error.message);
}

// The canonical post-view counter remains unchanged; attribution is recorded separately.
export async function recordUserMediaPostView(postId: string, source: CreatorAnalyticsSource = "unknown") {
  if (!postId) return;
  const { error } = await (supabase as any).rpc("increment_post_views", {
    target_post_id: postId,
  });
  if (error) {
    console.debug("NEXORA view could not be recorded:", error.message);
    return;
  }
  await recordCreatorContentEvent(postId, "view", source);
}

export async function recordUserMediaPostImpression(postId: string, source: CreatorAnalyticsSource = "unknown") {
  if (!postId) return;
  await recordCreatorContentEvent(postId, "impression", source);
}
