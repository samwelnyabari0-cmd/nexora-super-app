import { describe, expect, it } from "vitest";
import { createCutStudioChronoProject } from "./cutstudio-chrono-bridge";

describe("Cut Studio to Chrono multi-track handoff", () => {
  it("preserves split clip order and source trims in the video track", () => {
    const project = createCutStudioChronoProject({
      id: "project-1",
      ownerId: "owner-1",
      title: "Launch.mp4",
      assetId: "asset-1",
      mediaType: "video",
      sourceDuration: 12,
      timelineClips: [
        { id: "clip-left", sourceStart: 0, sourceEnd: 4 },
        { id: "clip-right", sourceStart: 4, sourceEnd: 12 },
      ],
      ratio: "16:9",
      speed: 2,
    });
    expect(project.tracks[0].clips.map((clip) => ({
      id: clip.id,
      start: clip.start,
      duration: clip.duration,
      trim: clip.trim,
      src: clip.src,
    }))).toEqual([
      { id: "clip-left", start: 0, duration: 2, trim: { start: 0, end: 4 }, src: "asset://asset-1" },
      { id: "clip-right", start: 2, duration: 4, trim: { start: 4, end: 12 }, src: "asset://asset-1" },
    ]);
    expect(project.tracks[0].clips.map((clip) => clip.speed)).toEqual([2, 2]);
    expect(project.duration).toBe(6);
    expect(project.width).toBe(1920);
    expect(project.height).toBe(1080);
  });

  it("creates dedicated caption and audio tracks without mixing media into the video track", () => {
    const project = createCutStudioChronoProject({
      id: "project-2",
      ownerId: "owner-1",
      title: "Story.mp4",
      assetId: "asset-2",
      mediaType: "video",
      sourceDuration: 8,
      timelineClips: [{ id: "clip-a", sourceStart: 0, sourceEnd: 8 }],
      caption: "NEXORA CREATOR",
      captionStart: 1,
      captionEnd: 5,
    });
    expect(project.tracks.map((track) => track.type)).toEqual(["video", "overlay", "audio"]);
    expect(project.tracks[1].clips[0]).toMatchObject({
      type: "text",
      text: "NEXORA CREATOR",
      start: 1,
      duration: 4,
    });
    expect(project.tracks[2].clips).toEqual([]);
  });


  it("keeps captions on still-image clips in the five-second image timeline", () => {
    const project = createCutStudioChronoProject({
      id: "project-image",
      ownerId: "owner-1",
      title: "Cover.png",
      assetId: "asset-image",
      mediaType: "image",
      sourceDuration: 0,
      timelineClips: [],
      caption: "NEXORA",
      captionStart: 1,
      captionEnd: 4,
      captionStyle: "box",
    });
    expect(project.tracks[0].clips[0]).toMatchObject({ type: "image", duration: 5 });
    expect(project.tracks[1].clips[0]).toMatchObject({
      type: "text",
      start: 0,
      duration: 5,
      text: "NEXORA",
      textStyle: { background: "rgba(0,0,0,0.68)" },
    });
    expect(project.duration).toBe(5);
  });

  it("rejects a handoff without an owner or media asset", () => {
    expect(() => createCutStudioChronoProject({
      id: "project-3",
      ownerId: "",
      title: "Story.mp4",
      assetId: "asset-3",
      mediaType: "video",
      sourceDuration: 5,
      timelineClips: [],
    })).toThrow(/owner/i);
  });
});
