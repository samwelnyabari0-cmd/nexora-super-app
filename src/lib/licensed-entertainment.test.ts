import { describe, expect, it } from "vitest";
import { isHlsManifestUrl, isPlayableCommercialTitle, isWatchHlsQaPreviewHost, type LicensedEntertainmentTitle } from "./licensed-entertainment";

const validTitle: LicensedEntertainmentTitle = {
  id: "title-1",
  title: "Verified independent film",
  synopsis: "A creator-authorized feature.",
  content_type: "movie",
  series_title: null,
  season_number: null,
  episode_number: null,
  release_year: 2024,
  genres: ["Drama"],
  poster_url: null,
  playback_url: "https://media.example.com/film.mp4",
  playback_type: "video",
  provider_name: "Authorized Studio",
  provider_url: "https://studio.example.com",
  subtitle_url: null,
  subtitle_language: null,
  duration_seconds: 5400,
  license_name: "CC BY 4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
  rights_evidence_url: "https://studio.example.com/rights/film",
  attribution_text: "© Authorized Studio. Original credits retained.",
  commercial_use_allowed: true,
  rights_verified_at: "2026-11-28T00:00:00Z",
  is_published: true,
};

describe("commercial entertainment playback gate", () => {
  it("allows a published title with verified commercial rights, attribution and secure sources", () => {
    expect(isPlayableCommercialTitle(validTitle)).toBe(true);
  });

  it("does not allow unpublished or non-commercial titles", () => {
    expect(isPlayableCommercialTitle({ ...validTitle, is_published: false })).toBe(false);
    expect(isPlayableCommercialTitle({ ...validTitle, commercial_use_allowed: false })).toBe(false);
  });

  it("does not allow titles without rights evidence, attribution or a verification timestamp", () => {
    expect(isPlayableCommercialTitle({ ...validTitle, rights_verified_at: null })).toBe(false);
    expect(isPlayableCommercialTitle({ ...validTitle, rights_evidence_url: "" })).toBe(false);
    expect(isPlayableCommercialTitle({ ...validTitle, attribution_text: "" })).toBe(false);
  });

  it("rejects insecure or invalid playback, provider and license URLs", () => {
    expect(isPlayableCommercialTitle({ ...validTitle, playback_url: "http://media.example.com/film.mp4" })).toBe(false);
    expect(isPlayableCommercialTitle({ ...validTitle, provider_url: "not-a-url" })).toBe(false);
    expect(isPlayableCommercialTitle({ ...validTitle, license_url: "http://creativecommons.org/licenses/by/4.0/" })).toBe(false);
  });
});


describe("HLS manifest detection", () => {
  it("recognizes secure HLS manifests with query strings", () => {
    expect(isHlsManifestUrl("https://cdn.example.com/master.m3u8?token=abc")).toBe(true);
  });

  it("does not classify MP4 files, insecure URLs, or unrelated paths as HLS", () => {
    expect(isHlsManifestUrl("https://cdn.example.com/movie.mp4")).toBe(false);
    expect(isHlsManifestUrl("http://cdn.example.com/master.m3u8")).toBe(false);
    expect(isHlsManifestUrl("https://cdn.example.com/watch/master")).toBe(false);
  });

  it("allows the HLS QA panel only when Vercel marks the deployment as preview", () => {
    expect(isWatchHlsQaPreviewHost("nexora-git-feature-abc.vercel.app", "preview")).toBe(true);
    expect(isWatchHlsQaPreviewHost("nexora-git-feature-abc.vercel.app", "production")).toBe(false);
    expect(isWatchHlsQaPreviewHost("samwelnyabari0-cmd-nexora-super-app.vercel.app", "production")).toBe(false);
    expect(isWatchHlsQaPreviewHost("samwelnyabari0-cmd-nexora-super-app-228c8630-9p69mh5aw.vercel.app", "production")).toBe(false);
    expect(isWatchHlsQaPreviewHost("nexora.example.com", "preview")).toBe(false);
    expect(isWatchHlsQaPreviewHost("localhost", "development")).toBe(false);
  });
});
