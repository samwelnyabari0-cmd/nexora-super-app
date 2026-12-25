import { afterEach, describe, expect, it, vi } from "vitest";
import { getChronoOverlayFrameBounds, supportedChronoVideoType } from "./chrono-export";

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
