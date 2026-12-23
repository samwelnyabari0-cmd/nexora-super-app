export const LEGACY_MEDIA_POSTER_TARGETS = [
  { id: "23490140-f8cf-41ba-9893-6bbcef62104b", label: "Hello" },
  { id: "48f915f3-f788-479e-a8f4-7e3033660968", label: "Not verified 😕" },
] as const;

export type LegacyMediaPosterRecord = {
  media_storage_provider: string | null;
  media_storage_key: string | null;
  thumbnail_url: string | null;
  thumbnail_storage_key: string | null;
};

export function shouldRepairLegacyMediaPoster(
  record: LegacyMediaPosterRecord | null | undefined,
): boolean {
  return Boolean(
    record &&
      record.media_storage_provider === "r2" &&
      record.media_storage_key &&
      !record.thumbnail_url &&
      !record.thumbnail_storage_key,
  );
}
