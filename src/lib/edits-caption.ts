export type CaptionAnchor = { x: number; y: number };

export function getCaptionAnchor(caption: {
  captionX?: number;
  captionY?: number;
  captionPosition?: "top" | "center" | "bottom";
}): CaptionAnchor {
  const fallbackY = caption.captionPosition === "top" ? 0.16 : caption.captionPosition === "center" ? 0.52 : 0.84;
  return {
    x: clampCaptionCoordinate(caption.captionX ?? 0.5),
    y: clampCaptionCoordinate(caption.captionY ?? fallbackY),
  };
}

export function clampCaptionCoordinate(value: number, inset = 0.04): number {
  const safeInset = Math.max(0, Math.min(0.49, inset));
  return Math.max(safeInset, Math.min(1 - safeInset, Number.isFinite(value) ? value : 0.5));
}

export function getCaptionAnchorFromPointer(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number },
  offset: CaptionAnchor = { x: 0, y: 0 },
): CaptionAnchor {
  return {
    x: clampCaptionCoordinate((clientX - bounds.left) / Math.max(1, bounds.width) - offset.x),
    y: clampCaptionCoordinate((clientY - bounds.top) / Math.max(1, bounds.height) - offset.y),
  };
}
