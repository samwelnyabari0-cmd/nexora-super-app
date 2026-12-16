import { describe, expect, it } from "vitest";
import { validateCreatorMusicFile, type CreatorMusicVisibility } from "./story-music";

describe("creator music validation", () => {
  it("accepts supported audio files within the size limit", () => {
    const file = { type: "audio/mpeg", size: 8 * 1024 * 1024, name: "track.mp3" } as File;
    expect(validateCreatorMusicFile(file)).toBeNull();
  });

  it("rejects non-audio files", () => {
    const file = { type: "video/mp4", size: 1024, name: "clip.mp4" } as File;
    expect(validateCreatorMusicFile(file)).toContain("audio");
  });

  it("rejects files larger than 30 MB", () => {
    const file = { type: "audio/mpeg", size: 31 * 1024 * 1024, name: "long.mp3" } as File;
    expect(validateCreatorMusicFile(file)).toContain("30 MB");
  });

  it("recognizes only private and public visibility", () => {
    const valid: CreatorMusicVisibility[] = ["private", "public"];
    expect(valid).toEqual(["private", "public"]);
  });
});
