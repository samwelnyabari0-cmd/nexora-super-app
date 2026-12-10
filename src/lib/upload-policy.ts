export type UploadAccountTier = "personal" | "creator" | "creator_pro" | "studio_vip";
export type UploadFormat = "short" | "feed" | "long_form";

export const MAX_REEL_DURATION_SECONDS = 90;

export const DAILY_MEDIA_UPLOAD_LIMITS = {
  personal: 3,
  creator: 7,
  creator_pro: 15,
  studio_vip: 30,
} as const;

export const DAILY_UPLOAD_LIMIT_MESSAGE = "You have reached your daily media upload limit for this plan. Your allowance resets at midnight UTC.";

export const UPLOAD_POLICY = {
  personal: { short: 5, feed: 10, long_form: 2, maxBytes: 500 * 1024 ** 2, maxLongSeconds: 10 * 60 },
  creator: { short: 10, feed: 20, long_form: 5, maxBytes: 2 * 1024 ** 3, maxLongSeconds: 30 * 60 },
  creator_pro: { short: 25, feed: 50, long_form: 15, maxBytes: 5 * 1024 ** 3, maxLongSeconds: 60 * 60 },
  studio_vip: { short: Infinity, feed: Infinity, long_form: Infinity, maxBytes: 10 * 1024 ** 3, maxLongSeconds: Infinity },
} as const;

export const FILE_SIZE_LIMIT_MESSAGE = "File size exceeds your plan limit. Upgrade your Nexora account to upload higher-resolution videos up to 10 GB.";

export function accountTierFromUser(user: { app_metadata?: Record<string, unknown> } | null | undefined, profileAccountType?: string | null): UploadAccountTier {
  const metadata = user?.app_metadata ?? {};
  const raw = metadata.account_tier;

  if (raw === "creator") return "creator";

  if (raw === "studio_vip" || raw === "creator_pro") {
    const expiresAt = Date.parse(String(metadata.subscription_expires_at ?? ""));
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return "personal";
    return raw;
  }

  if (profileAccountType === "creator" || profileAccountType === "business" || metadata.account_type === "creator" || metadata.account_type === "business") return "creator";

  return "personal";
}

export function uploadFormat(
  type: string,
  durationSeconds?: number,
  width?: number,
  height?: number,
): UploadFormat {
  if (type.startsWith("image/")) return "feed";
  const shortEnough = durationSeconds === undefined || durationSeconds <= MAX_REEL_DURATION_SECONDS;
  const isPortrait = width === undefined || height === undefined ? true : height > width;
  return shortEnough && isPortrait ? "short" : "long_form";
}

export function validateUpload(
  file: Pick<File, "size" | "type">,
  tier: UploadAccountTier,
  durationSeconds?: number,
  width?: number,
  height?: number,
): string | null {
  const limits = UPLOAD_POLICY[tier];
  if (file.size <= 0) return "This file is empty. Choose another file.";
  if (file.size > limits.maxBytes) return FILE_SIZE_LIMIT_MESSAGE;
  if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) return "Choose an image or video.";
  if (file.type.startsWith("video/") && durationSeconds !== undefined) {
    const format = uploadFormat(file.type, durationSeconds, width, height);
    if (format === "long_form" && durationSeconds > limits.maxLongSeconds) {
      return `Videos for your plan can be up to ${Math.round(limits.maxLongSeconds / 60)} minutes.`;
    }
  }
  return null;
}
