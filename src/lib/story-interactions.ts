import { supabase } from "@/integrations/supabase/client";

export type StoryStickerType = "poll" | "question" | "quiz";
export type StoryStickerDraft = {
  type: StoryStickerType;
  prompt: string;
  options: string[];
  correctOptionIndex: number | null;
};
export type StoryInteractiveSticker = {
  id: string;
  story_id: string;
  owner_id: string;
  sticker_type: StoryStickerType;
  prompt: string;
  options: string[];
  active: boolean;
  created_at: string;
};
export type StoryStickerResult = { option_index: number; response_count: number };
export type StoryStickerResponse = {
  id: string;
  sticker_id: string;
  responder_id: string;
  selected_option_index: number | null;
  answer_text: string | null;
  is_correct: boolean | null;
  created_at: string;
};

export function validateStoryStickerDraft(sticker: StoryStickerDraft): string | null {
  if (!sticker.prompt.trim() || sticker.prompt.trim().length > 240) {
    return "Sticker prompt must be 1–240 characters.";
  }
  if (sticker.type === "question") {
    return sticker.options.length === 0 ? null : "Question stickers do not use options.";
  }
  if (sticker.options.length < 2 || sticker.options.length > 4) {
    return "Polls and quizzes need 2–4 options.";
  }
  if (sticker.options.some((option) => !option.trim() || option.trim().length > 80)) {
    return "Each option must contain 1–80 characters.";
  }
  if (sticker.type === "quiz" && (
    sticker.correctOptionIndex === null
    || sticker.correctOptionIndex < 0
    || sticker.correctOptionIndex >= sticker.options.length
  )) {
    return "Choose a valid correct quiz answer.";
  }
  if (sticker.type === "poll" && sticker.correctOptionIndex !== null) {
    return "Polls do not have a correct answer.";
  }
  return null;
}

export async function createStoryInteractiveSticker(storyId: string, sticker: StoryStickerDraft): Promise<string> {
  const validationError = validateStoryStickerDraft(sticker);
  if (validationError) throw new Error(validationError);
  const { data, error } = await (supabase as any).rpc("create_story_interactive_sticker", {
    p_story_id: storyId,
    p_sticker_type: sticker.type,
    p_prompt: sticker.prompt.trim(),
    p_options: sticker.options.map((option) => option.trim()),
    p_correct_option_index: sticker.correctOptionIndex,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchStoryInteractiveStickers(storyId: string): Promise<StoryInteractiveSticker[]> {
  const { data, error } = await (supabase as any)
    .from("story_interactive_stickers")
    .select("id,story_id,owner_id,sticker_type,prompt,options,active,created_at")
    .eq("story_id", storyId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as StoryInteractiveSticker[];
}

export async function submitStoryStickerResponse(input: {
  stickerId: string;
  selectedOptionIndex?: number | null;
  answerText?: string | null;
}): Promise<{ responseId: string; isCorrect: boolean | null }> {
  const { data, error } = await (supabase as any).rpc("submit_story_sticker_response", {
    p_sticker_id: input.stickerId,
    p_selected_option_index: input.selectedOptionIndex ?? null,
    p_answer_text: input.answerText ?? null,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  return { responseId: result.response_id, isCorrect: result.is_correct };
}

export async function fetchStoryStickerResults(stickerId: string): Promise<StoryStickerResult[]> {
  const { data, error } = await (supabase as any).rpc("get_story_sticker_results", {
    p_sticker_id: stickerId,
  });
  if (error) throw error;
  return (data ?? []) as StoryStickerResult[];
}

export async function fetchStoryStickerResponses(stickerId: string): Promise<StoryStickerResponse[]> {
  const { data, error } = await (supabase as any)
    .from("story_sticker_responses")
    .select("id,sticker_id,responder_id,selected_option_index,answer_text,is_correct,created_at")
    .eq("sticker_id", stickerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as StoryStickerResponse[];
}
