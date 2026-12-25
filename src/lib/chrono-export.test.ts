import { afterEach, describe, expect, it, vi } from "vitest";
import { getChronoOverlayFrameBounds, getChronoTimelineExportDuration, supportedChronoVideoType } from "./chrono-export";
import type { ChronoClip, ChronoTrack } from "./chrono-project";

afterEach(() => vi.unstubAllGlobals());

describe("Chrono overlay frame parity", () => {
  it("uses the full composition frame for masked text and shape overlays", () => {
    expect(getChronoOverlayFrameBounds(1080, 1920)).toEqual({
      x: -540,
      y: -960,
      width: 1080,
      height: 1920,
    });
    expect(getChronoOverlayFrameBounds(1920, 1080)).toEqual({
      x: -960,
      y: -540,
      width: 1920,
      height: 1080,
    });
  });
});

describe("Chrono export capabilities", () => {
  it("reports no video export when MediaRecorder is unavailable", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    expect(supportedChronoVideoType()).toBeNull();
  });

  it("chooses only a browser-confirmed WebM recording profile", () => {
    class RecorderMock {
      static isTypeSupported(type: string) {
        return type === "video/webm;codecs=vp8";
      }
    }
    vi.stubGlobal("MediaRecorder", RecorderMock);
    expect(supportedChronoVideoType()).toBe("video/webm;codecs=vp8");
  });
});

describe("saving Chrono exports to the device", () => {
  const imageResult = {
    blob: new Blob(["image"], { type: "image/png" }),
    mimeType: "image/png",
    extension: "png" as const,
  };

  afterEach(() => {
    delete (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker;
    vi.restoreAllMocks();
  });

  it("uses the browser download fallback when the file picker is unavailable", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:chrono-test"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: undefined,
    });

    const { saveChronoExportToDevice } = await import("./chrono-export");
    await expect(saveChronoExportToDevice(imageResult, "edited-photo")).resolves.toBe("downloaded");
    expect(click).toHaveBeenCalledOnce();
  });

  it("writes to the selected file handle before reporting saved", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: vi.fn().mockResolvedValue({
        createWritable: vi.fn().mockResolvedValue({ write, close }),
      }),
    });

    const { saveChronoExportToDevice } = await import("./chrono-export");
    await expect(saveChronoExportToDevice(imageResult, "edited-photo")).resolves.toBe("saved");
    expect(write).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("propagates file picker cancellation without claiming a save", async () => {
    const cancelled = new DOMException("User cancelled", "AbortError");
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: vi.fn().mockRejectedValue(cancelled),
    });

    const { saveChronoExportToDevice } = await import("./chrono-export");
    await expect(saveChronoExportToDevice(imageResult, "edited-photo")).rejects.toBe(cancelled);
  });
});

function timelineClip(id: string, type: ChronoClip["type"], start: number, duration: number): ChronoClip {
  return {
    id,
    type,
    src: "",
    start,
    duration,
    trim: { start: 0, end: duration },
    filter: "original",
    opacity: 1,
  };
}

function timelineTrack(type: ChronoTrack["type"], clips: ChronoClip[]): ChronoTrack {
  return { id: type, type, name: type, order: 0, muted: false, clips };
}

describe("Chrono timeline export duration", () => {
  it("stops at the final visual frame when audio or captions extend further", () => {
    const project = {
      frameRate: 30 as const,
      tracks: [
        timelineTrack("video", [
          timelineClip("video-1", "video", 0, 12),
          timelineClip("video-2", "video", 12, 4.5),
        ]),
        timelineTrack("audio", [timelineClip("audio-1", "audio", 0, 90)]),
        timelineTrack("text", [timelineClip("caption-1", "text", 2, 40)]),
      ],
    };
    expect(getChronoTimelineExportDuration(project)).toBeCloseTo(16.5);
  });

  it("uses audio duration for audio-only projects", () => {
    const project = {
      frameRate: 24 as const,
      tracks: [timelineTrack("audio", [timelineClip("audio-1", "audio", 1, 18)])],
    };
    expect(getChronoTimelineExportDuration(project)).toBe(19);
  });

  it("returns zero for an empty project", () => {
    expect(getChronoTimelineExportDuration({ frameRate: 30, tracks: [] })).toBe(0);
  });
});
