import { describe, expect, it } from "vitest";
import {
  createChronoProject,
  decodeChronoProject,
  encodeChronoProject,
  type ChronoProject,
} from "./chrono-project";

function mixedProject(): ChronoProject {
  return createChronoProject({
    id: "project-1",
    ownerId: "owner-1",
    title: "Launch edit",
    now: 100,
    tracks: [
      {
        id: "track-video",
        type: "video",
        name: "Video",
        order: 0,
        muted: false,
        clips: [
          {
            id: "clip-video",
            assetId: "asset-video",
            type: "video",
            src: "https://media.example/video.webm",
            start: 0,
            duration: 12,
            trim: { start: 1, end: 13 },
            aspectRatio: "9:16",
            filter: "cinema",
          },
        ],
      },
      {
        id: "track-image",
        type: "overlay",
        name: "Photos",
        order: 1,
        muted: false,
        clips: [
          {
            id: "clip-image",
            assetId: "asset-image",
            type: "image",
            src: "https://media.example/image.jpg",
            start: 2,
            duration: 4,
            trim: { start: 0, end: 4 },
            aspectRatio: "1:1",
            filter: "original",
          },
        ],
      },
    ],
  });
}

describe("Chrono project serialization", () => {
  it("round-trips mixed photo/video tracks without changing stable IDs or order", () => {
    const project = mixedProject();
    expect(decodeChronoProject(encodeChronoProject(project))).toEqual(project);
  });

  it("rejects a future schema without mutating the source snapshot", () => {
    const future = { ...mixedProject(), schemaVersion: 99 };
    const encoded = JSON.stringify(future);
    expect(() => decodeChronoProject(encoded)).toThrow(/newer|unsupported/i);
    expect(JSON.parse(encoded).schemaVersion).toBe(99);
  });

  it("migrates version zero projects with defaults while preserving IDs", () => {
    const legacy = {
      schemaVersion: 0,
      id: "legacy-project",
      ownerId: "owner-1",
      title: "Legacy",
      tracks: [],
    };
    const migrated = decodeChronoProject(JSON.stringify(legacy));
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.id).toBe("legacy-project");
    expect(migrated.tracks).toEqual([]);
  });

  it("migrates legacy media clips with missing trim and filter fields", () => {
    const legacy = {
      schemaVersion: 0,
      id: "legacy-project",
      ownerId: "owner-1",
      title: "Old edit",
      tracks: [
        {
          id: "old-track",
          clips: [{ id: "old-clip", type: "photo", src: "https://media.example/old.jpg" }],
        },
      ],
    };
    const migrated = decodeChronoProject(JSON.stringify(legacy));
    expect(migrated.tracks[0].id).toBe("old-track");
    expect(migrated.tracks[0].clips[0]).toMatchObject({
      id: "old-clip",
      type: "image",
      filter: "original",
      trim: { start: 0, end: 5 },
    });
  });

  it("round-trips an ordered stack of independently adjustable effects", () => {
    const project = mixedProject();
    const stacked = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          effectLayers: [
            { id: "fx-glow", kind: "glow" as const, enabled: true, intensity: 0.35, keyframes: [{ time: 0, intensity: 0.2 }, { time: 2, intensity: 0.8 }] },
            { id: "fx-blur", kind: "blur" as const, enabled: false, intensity: 0.5, mask: { shape: "circle" as const, feather: 12, inverted: false } },
          ],
        })),
      })),
    };
    const decoded = decodeChronoProject(encodeChronoProject(stacked));
    expect(decoded.tracks[0].clips[0].effectLayers).toEqual(stacked.tracks[0].clips[0].effectLayers);
  });

  it("round-trips effect-layer opacity and blend mode and rejects invalid values", () => {
    const project = mixedProject();
    const layered = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          effectLayers: [{
            id: "fx-screen",
            kind: "glow" as const,
            enabled: true,
            intensity: 0.7,
            opacity: 0.42,
            blendMode: "screen" as const,
          }],
        })),
      })),
    };
    const decoded = decodeChronoProject(encodeChronoProject(layered));
    expect(decoded.tracks[0].clips[0].effectLayers?.[0]).toMatchObject({
      opacity: 0.42,
      blendMode: "screen",
    });
    const invalidOpacity = {
      ...layered,
      tracks: layered.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          effectLayers: [{ ...clip.effectLayers![0], opacity: 1.5 }],
        })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(invalidOpacity))).toThrow(/effect layer opacity/i);
    const invalidBlend = {
      ...layered,
      tracks: layered.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          effectLayers: [{ ...clip.effectLayers![0], blendMode: "invalid" }],
        })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(invalidBlend))).toThrow(/effect layer blend mode/i);
  });

  it("round-trips supported blend modes and rejects unsupported modes", () => {
    const project = mixedProject();
    const blended = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, blendMode: "screen" as const })),
      })),
    };
    expect(decodeChronoProject(encodeChronoProject(blended)).tracks[0].clips[0].blendMode).toBe("screen");
    const invalid = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, blendMode: "not-a-mode" })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(invalid))).toThrow(/blend mode/i);
  });

  it("rejects invalid trim ranges and out-of-range opacity", () => {
    const project = mixedProject();
    const invalidTrim = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({
          ...clip,
          trim: { start: 4, end: 2 },
        })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(invalidTrim))).toThrow(/trim end/i);
    const invalidOpacity = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, opacity: 2 })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(invalidOpacity))).toThrow(/opacity/i);
  });

  it("rejects an invalid owner or duplicate clip identity", () => {
    const project = mixedProject();
    expect(() => decodeChronoProject(JSON.stringify({ ...project, ownerId: "" }))).toThrow(
      /owner/i,
    );
    const duplicated = {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, id: "same" })),
      })),
    };
    expect(() => decodeChronoProject(JSON.stringify(duplicated))).toThrow(/duplicate/i);
  });
});


describe("Chrono project resume selection", () => {
  it("resumes the explicitly active project instead of restoring an older cloud draft", async () => {
    const { chooseChronoProjectForResume } = await import("./chrono-project");
    const active = createChronoProject({ id: "active-empty", ownerId: "owner-1", now: 100, tracks: [] });
    const staleCloud = createChronoProject({ id: "old-cloud", ownerId: "owner-1", now: 900, tracks: [] });
    expect(chooseChronoProjectForResume("owner-1", [active], [staleCloud], "active-empty")?.id).toBe("active-empty");
  });

  it("prefers the latest local snapshot over an older cloud copy of the same project", async () => {
    const { chooseChronoProjectForResume } = await import("./chrono-project");
    const local = createChronoProject({ id: "same-project", ownerId: "owner-1", now: 300, tracks: [] });
    const cloud = createChronoProject({ id: "same-project", ownerId: "owner-1", now: 200, tracks: [] });
    expect(chooseChronoProjectForResume("owner-1", [local], [cloud], "same-project")?.updatedAt).toBe(300);
  });
});


describe("Chrono mask persistence", () => {
  it("round-trips every mask shape exposed by the editor", () => {
    const project = mixedProject();
    const shapes = ["rectangle", "rounded", "circle", "diamond", "triangle", "hexagon", "pentagon", "star", "heart"] as const;
    for (const shape of shapes) {
      const masked = {
        ...project,
        tracks: project.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => ({ ...clip, mask: { shape, feather: 8, inverted: false } })),
        })),
      };
      expect(decodeChronoProject(encodeChronoProject(masked)).tracks[0].clips[0].mask?.shape).toBe(shape);
    }
  });
});

it("keeps the local recovery snapshot when cloud and local timestamps are equal", async () => {
  const { chooseChronoProjectForResume } = await import("./chrono-project");
  const local = createChronoProject({ id: "same-time", ownerId: "owner-1", title: "Local recovery", now: 400, tracks: [] });
  const cloud = createChronoProject({ id: "same-time", ownerId: "owner-1", title: "Stale cloud", now: 400, tracks: [] });
  expect(chooseChronoProjectForResume("owner-1", [local], [cloud], "same-time")?.title).toBe("Local recovery");
});
