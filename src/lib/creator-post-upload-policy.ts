const R2_POST_MEDIA_TYPES = new Set([
  "video/mp4", "video/webm", "video/quicktime", "video/x-matroska",
  "image/jpeg", "image/png", "image/webp", "image/avif",
]);

const MAX_R2_POST_MEDIA_BYTES = 10 * 1024 ** 3;

export function shouldUseR2ForCreatorPost(input: {
  enabled: boolean;
  mediaCount: number;
  mediaType: string;
  size: number;
}): boolean {
  return input.enabled &&
    input.mediaCount === 1 &&
    R2_POST_MEDIA_TYPES.has(input.mediaType) &&
    input.size > 0 &&
    input.size <= MAX_R2_POST_MEDIA_BYTES;
}
