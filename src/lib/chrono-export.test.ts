import { afterEach, describe, expect, it, vi } from "vitest";
import { supportedChronoVideoType } from "./chrono-export";

afterEach(() => vi.unstubAllGlobals());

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
    Object¶»§q«^