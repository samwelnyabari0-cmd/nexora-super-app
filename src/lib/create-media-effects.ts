export type CreateMediaFilter = "original" | "vivid" | "mono" | "cinema" | "soft";

export type SlideImageAdjustments = { brightness: number; contrast: number; saturation: number; warmth: number };

export function normalizeCreateMediaFilter(value: string): CreateMediaFilter {
  if (value === "vivid" || value === "mono" || value === "cinema" || value === "soft") return value;
  return "original";
}

/** Canonical CSS filter used by the Create preview and still-image export. */
export function getCreateMediaFilterCss(value: string, intensityPercent = 80): string {
  const intensity = Math.max(0, Math.min(100, intensityPercent)) / 100;
  const filter = normalizeCreateMediaFilter(value);
  if (filter === "original") return "none";
  const rounded = (value: number) => Number(value.toFixed(3));
  if (filter === "vivid") return `saturate(${rounded(0.5 + intensity * 1.5)})`;
  if (filter === "mono") return `grayscale(${rounded(intensity)})`;
  if (filter === "cinema") return `contrast(${rounded(0.9 + intensity * 0.4)}) saturate(${rounded(0.8 + intensity * 0.4)})`;
  return `brightness(${rounded(0.9 + intensity * 0.15)}) saturate(${rounded(0.85 + intensity * 0.3)})`;
}

/** Bake the canonical filter into a still image before upload. Video files are left
 * untouched here; moving-video export is handled by the video editor pipeline. */
export async function bakeCreateImageFilter(file: Blob, filter: string, intensityPercent = 80, adjustments?: SlideImageAdjustments): Promise<Blob> {
  const hasAdjustments = !!adjustments && (adjustments.brightness !== 100 || adjustments.contrast !== 100 || adjustments.saturation !== 100 || adjustments.warmth !== 0);
  if (!file.type.startsWith("image/") || (normalizeCreateMediaFilter(filter) === "original" && !hasAdjustments)) return file;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    throw new Error("Filtered image export is not supported in this browser. Try another browser or choose Original.");
  }

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image filter export is unavailable in this browser.");
    const baseFilter = getCreateMediaFilterCss(filter, intensityPercent);
    const adjustmentFilter = adjustments
      ? `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%) sepia(${Math.max(0, adjustments.warmth) / 200}) hue-rotate(${adjustments.warmth < 0 ? adjustments.warmth * 0.25 : 0}deg)`
      : "";
    context.filter = [baseFilter === "none" ? "" : baseFilter, adjustmentFilter].filter(Boolean).join(" ") || "none";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    context.filter = "none";
    const mimeType = file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";
    if (typeof canvas.toBlob !== "function") throw new Error("Image export is unavailable in this browser.");
    const output = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not export the filtered image.")), mimeType, 0.94);
    });
    if (typeof File !== "undefined" && file instanceof File) return new File([output], file.name, { type: output.type, lastModified: file.lastModified });
    return output;
  } finally {
    bitmap.close();
  }
}
