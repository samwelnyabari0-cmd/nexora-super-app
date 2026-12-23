import type { Preferences } from "./workspace";

export const DEFAULT_PREFERENCES: Preferences = {
  privateProfile: false,
  allowMessages: true,
  activityNotices: true,
  reduceMotion: false,
  largeText: false,
  highContrast: false,
  themeMode: "obsidian",
};

export function normalizePreferences(value: unknown): Preferences {
  const settings = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return {
    privateProfile: typeof settings.privateProfile === "boolean" ? settings.privateProfile : DEFAULT_PREFERENCES.privateProfile,
    allowMessages: typeof settings.allowMessages === "boolean" ? settings.allowMessages : DEFAULT_PREFERENCES.allowMessages,
    activityNotices: typeof settings.activityNotices === "boolean" ? settings.activityNotices : DEFAULT_PREFERENCES.activityNotices,
    reduceMotion: typeof settings.reduceMotion === "boolean" ? settings.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
    largeText: typeof settings.largeText === "boolean" ? settings.largeText : DEFAULT_PREFERENCES.largeText,
    highContrast: typeof settings.highContrast === "boolean" ? settings.highContrast : DEFAULT_PREFERENCES.highContrast,
    themeMode: settings.themeMode === "light" || settings.themeMode === "highContrast" || settings.themeMode === "obsidian" ? settings.themeMode : DEFAULT_PREFERENCES.themeMode,
  };
}
