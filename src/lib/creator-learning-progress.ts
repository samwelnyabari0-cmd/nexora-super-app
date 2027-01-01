import { supabase } from "@/integrations/supabase/client";

export function normalizeCompletedLessonIds(value: unknown, validIds: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(validIds);
  const seen = new Set<string>();
  return value.filter((item): item is string => {
    if (typeof item !== "string" || !allowed.has(item) || seen.has(item)) return false;
    seen.add(item);
    return true;
  });
}

export function mergeCompletedLessonIds(
  local: unknown,
  remote: unknown,
  validIds: readonly string[],
): string[] {
  return normalizeCompletedLessonIds(
    [...normalizeCompletedLessonIds(local, validIds), ...normalizeCompletedLessonIds(remote, validIds)],
    validIds,
  );
}

export function mergeProfileSettings(
  settings: unknown,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const current = settings && typeof settings === "object" && !Array.isArray(settings)
    ? settings as Record<string, unknown>
    : {};
  return { ...current, [key]: value };
}

let profileSettingsWriteQueue: Promise<void> = Promise.resolve();

export async function loadCreatorLearningProgress(
  userId: string,
  settingKey: string,
  validIds: readonly string[],
): Promise<string[] | null> {
  const { data, error } = await (supabase as any)
    .from("profiles")
    .select("settings")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  const stored = data?.settings?.[settingKey];
  return stored === undefined ? null : normalizeCompletedLessonIds(stored, validIds);
}

export function saveCreatorLearningProgress(
  userId: string,
  settingKey: string,
  completedIds: readonly string[],
): Promise<void> {
  const operation = profileSettingsWriteQueue.then(async () => {
    const { data, error: readError } = await (supabase as any)
      .from("profiles")
      .select("settings")
      .eq("id", userId)
      .maybeSingle();
    if (readError || !data) throw readError ?? new Error("Creator profile settings are unavailable.");
    const settings = mergeProfileSettings(data.settings, settingKey, [...completedIds]);
    const { error: saveError } = await (supabase as any)
      .from("profiles")
      .update({ settings })
      .eq("id", userId);
    if (saveError) throw saveError;
  });
  profileSettingsWriteQueue = operation.catch(() => undefined);
  return operation;
}
