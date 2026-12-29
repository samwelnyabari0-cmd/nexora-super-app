import type { ChronoClip } from "./chrono-project";

export type ChronoCanvasMask = NonNullable<ChronoClip["mask"]>;

const MASK_VERTICES: Record<string, Array<[number, number]>> = {
  diamond: [[0.5, 0.02], [0.98, 0.5], [0.5, 0.98], [0.02, 0.5]],
  triangle: [[0.5, 0.02], [0.98, 0.98], [0.02, 0.98]],
  hexagon: [[0.25, 0.02], [0.75, 0.02], [0.98, 0.5], [0.75, 0.98], [0.25, 0.98], [0.02, 0.5]],
  pentagon: [[0.5, 0.02], [0.98, 0.38], [0.8, 0.98], [0.2, 0.98], [0.02, 0.38]],
  star: [[0.5, 0.02], [0.61, 0.35], [0.98, 0.35], [0.68, 0.57], [0.79, 0.98], [0.5, 0.73], [0.21, 0.98], [0.32, 0.57], [0.02, 0.35], [0.39, 0.35]],
  heart: [[0.5, 0.94], [0.08, 0.54], [0.02, 0.38], [0.06, 0.18], [0.22, 0.08], [0.38, 0.14], [0.5, 0.31], [0.62, 0.14], [0.78, 0.08], [0.94, 0.18], [0.98, 0.38], [0.92, 0.54]],
};

export function getChronoMaskPolygonPoints(shape: string): Array<[number, number]> | undefined {
  return MASK_VERTICES[shape];
}

/** Apply the same normalized mask geometry and feather scale in preview and export. */
export function applyChronoCanvasMask(
  target: CanvasRenderingContext2D,
  maskCanvas: HTMLCanvasElement,
  maskContext: CanvasRenderingContext2D,
  mask: ChronoCanvasMask | undefined,
  width: number,
  height: number,
): void {
  if (!mask || (mask.shape === "rectangle" && !mask.inverted)) return;

  maskContext.clearRect(0, 0, width, height);
  maskContext.filter = "none";
  maskContext.globalCompositeOperation = "source-over";
  if (mask.inverted) {
    maskContext.fillStyle = "#fff";
    maskContext.fillRect(0, 0, width, height);
    maskContext.globalCompositeOperation = "destination-out";
  }

  maskContext.fillStyle = "#fff";
  const feather = Math.max(0, Math.min(50, mask.feather ?? 0));
  const blur = (Math.min(width, height) / 100) * (feather / 5);
  if (blur > 0) maskContext.filter = "blur(" + blur + "px)";

  maskContext.beginPath();
  if (mask.shape === "circle") {
    maskContext.ellipse(width / 2, height / 2, width * 0.48, height * 0.48, 0, 0, Math.PI * 2);
  } else if (mask.shape === "rounded") {
    maskContext.roundRect(1, 1, width - 2, height - 2, Math.min(width, height) * 0.12);
  } else if (mask.shape === "rectangle") {
    maskContext.rect(0, 0, width, height);
  } else {
    const vertices = getChronoMaskPolygonPoints(mask.shape) ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
    maskContext.moveTo(vertices[0][0] * width, vertices[0][1] * height);
    vertices.slice(1).forEach(([x, y]) => maskContext.lineTo(x * width, y * height));
    maskContext.closePath();
  }
  maskContext.fill();
  maskContext.filter = "none";
  maskContext.globalCompositeOperation = "source-over";

  target.save();
  target.globalCompositeOperation = "destination-in";
  target.drawImage(maskCanvas, 0, 0);
  target.restore();
  target.globalCompositeOperation = "source-over";
}
