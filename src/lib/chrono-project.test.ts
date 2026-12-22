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
¶»§q«^