import type { ChronoClip, ChronoProject } from "./chrono-project";
import { getChronoAudioGain, getChronoClipRenderState } from "./chrono-render";

export type ChronoExportResult = {
  blob: Blob;
  mimeType: string;
  extension: "jpg" | "png" | "webm";
};

export function supportedChronoVideoType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return (
    ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    ) ?? null
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The selected image could not be loaded for export."));
    image.src = src;
  });
}

export async function exportChronoImage(
  clip: ChronoClip,
  options: { width: number; height: number; format: "image/jpeg" | "image/png"; quality: number },
): Promise<ChronoExportResult> {
  if (clip.type !== "image") throw new Error("Select a photo clip to export an image.");
  const image = await loadImage(clip.src);
  const canvas = document.createElement("canvas");
  canvas.width = options.width;
  canvas.height = options.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas export is not supported in this browser.");
  const filters: Record<string, string> = {
    origi¶»§q«^