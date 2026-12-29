export type LicensedEntertainmentTitle = {
  id: string;
  title: string;
  synopsis: string | null;
  content_type: "movie" | "episode";
  series_title: string | null;
  season_number: number | null;
  episode_number: number | null;
  release_year: number | null;
  genres: string[];
  poster_url: string | null;
  playback_url: string;
  playback_type: "video" | "embed";
  provider_name: string;
  provider_url: string;
  subtitle_url: string | null;
  subtitle_language: string | null;
  duration_seconds: number | null;
  license_name: string;
  license_url: string;
  rights_evidence_url: string;
  attribution_text: string;
  commercial_use_allowed: boolean;
  rights_verified_at: string | null;
  is_published: boolean;
};

/** Accept only HTTPS HLS manifest URLs; query strings are permitted for signed CDN URLs. */
export function isHlsManifestUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.pathname.toLowerCase().endsWith(".m3u8");
  } catch {
    return false;
  }
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Defense-in-depth check before a catalog row is allowed into the player.
 * The database RLS policy applies the same publication and rights gates.
 */
export function isPlayableCommercialTitle(
  value: Partial<LicensedEntertainmentTitle> | null | undefined,
): value is LicensedEntertainmentTitle {
  return Boolean(
    value &&
      value.is_published === true &&
      value.commercial_use_allowed === true &&
      value.rights_verified_at &&
      value.title?.trim() &&
      value.license_name?.trim() &&
      value.attribution_text?.trim() &&
      isHttpsUrl(value.playback_url) &&
      isHttpsUrl(value.provider_url) &&
      isHttpsUrl(value.license_url) &&
      isHttpsUrl(value.rights_evidence_url),
  );
}

/** QA playback is intentionally available only on non-production Vercel preview hosts. */
export function isWatchHlsQaPreviewHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().endsWith(".") ? hostname.toLowerCase().slice(0, -1) : hostname.toLowerCase();
  return normalized.endsWith(".vercel.app") &&
    normalized !== "samwelnyabari0-cmd-nexora-super-app.vercel.app";
}
