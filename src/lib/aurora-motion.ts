export type MotionVector = {
  x: number; y: number; dx: number; dy: number;
  magnitude: number; angle: number; confidence: number;
};
export type MotionGridOptions = { columns?: number; rows?: number; blockSize?: number; searchRadius?: number };
export type NumericKeyframe = { time: number; value: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const luminance = (pixels: Uint8ClampedArray, width: number, x: number, y: number) => {
  const offset = (y * width + x) * 4;
  return pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722;
};

/** Estimate block motion with bounded SAD search. Input frames are same-size RGBA buffers. */
export function estimateMotionVectors(
  previous: Uint8ClampedArray,
  current: Uint8ClampedArray,
  width: number,
  height: number,
  options: MotionGridOptions = {},
): MotionVector[] {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 4 || height < 4
    || previous.length < width * height * 4 || current.length < width * height * 4) return [];
  const columns = Math.round(clamp(options.columns ?? 8, 1, 32));
  const rows = Math.round(clamp(options.rows ?? 5, 1, 24));
  const block = Math.round(clamp(options.blockSize ?? 8, 3, 32));
  const radius = Math.round(clamp(options.searchRadius ?? 3, 1, 12));
  const vectors: MotionVector[] = [];
  const score = (cx: number, cy: number, px: number, py: number) => {
    let error = 0, count = 0;
    for (let by = -Math.floor(block / 2); by <= Math.floor(block / 2); by += 2) {
      for (let bx = -Math.floor(block / 2); bx <= Math.floor(block / 2); bx += 2) {
        const ax = cx + bx, ay = cy + by, bx2 = px + bx, by2 = py + by;
        if (ax < 0 || ay < 0 || bx2 < 0 || by2 < 0 || ax >= width || bx2 >= width || ay >= height || by2 >= height) continue;
        error += Math.abs(luminance(current, width, ax, ay) - luminance(previous, width, bx2, by2));
        count++;
      }
    }
    return count ? error / count : Number.POSITIVE_INFINITY;
  };
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x = Math.round((column + 0.5) * width / columns);
    const y = Math.round((row + 0.5) * height / rows);
    let bestX = 0, bestY = 0, best = Number.POSITIVE_INFINITY, second = Number.POSITIVE_INFINITY;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const candidate = score(x, y, x + dx, y + dy);
      if (candidate < best) { second = best; best = candidate; bestX = dx; bestY = dy; }
      else if (candidate < second) second = candidate;
    }
    const confidence = Number.isFinite(second) ? clamp((second - best) / Math.max(1, second), 0, 1) : 0;
    const magnitude = Math.hypot(bestX, bestY);
    vectors.push({ x, y, dx: bestX, dy: bestY, magnitude, angle: Math.atan2(bestY, bestX) * 180 / Math.PI, confidence });
  }
  return vectors;
}

/** Exponential temporal smoothing. smoothing=0 follows current; 1 freezes previous. */
export function smoothMotionVectors(current: MotionVector[], previous: MotionVector[] = [], smoothing = 0.65): MotionVector[] {
  const amount = clamp(smoothing, 0, 0.98);
  const prior = new Map(previous.map((vector) => [`${vector.x}:${vector.y}`, vector]));
  return current.map((vector) => {
    const old = prior.get(`${vector.x}:${vector.y}`);
    if (!old) return vector;
    const dx = vector.dx * (1 - amount) + old.dx * amount;
    const dy = vector.dy * (1 - amount) + old.dy * amount;
    return { ...vector, dx, dy, magnitude: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI };
  });
}

export function filterMotionDirection(vectors: MotionVector[], directionDegrees: number, toleranceDegrees = 45): MotionVector[] {
  const target = ((directionDegrees % 360) + 360) % 360;
  const tolerance = clamp(toleranceDegrees, 1, 180);
  return vectors.filter((vector) => {
    const delta = Math.abs((((vector.angle - target) + 540) % 360) - 180);
    return vector.magnitude > 0.05 && delta <= tolerance;
  });
}

/** Peak-envelope waveform sampled into a fixed number of normalized bars. */
export function buildWaveformPeaks(samples: Float32Array, buckets: number): number[] {
  const count = Math.round(clamp(buckets, 1, 4096));
  if (!samples.length) return Array.from({ length: count }, () => 0);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * samples.length / count);
    const end = Math.max(start + 1, Math.floor((index + 1) * samples.length / count));
    let peak = 0;
    for (let i = start; i < Math.min(samples.length, end); i++) peak = Math.max(peak, Math.abs(Number.isFinite(samples[i]) ? samples[i] : 0));
    return clamp(peak, 0, 1);
  });
}

/** Linear keyframe interpolation with endpoint clamping. */
export function interpolateKeyframes(keyframes: NumericKeyframe[], time: number): number {
  if (!keyframes.length) return 0;
  const sorted = [...keyframes].filter((key) => Number.isFinite(key.time) && Number.isFinite(key.value)).sort((a, b) => a.time - b.time);
  if (!sorted.length) return 0;
  if (time <= sorted[0].time) return sorted[0].value;
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;
  for (let index = 1; index < sorted.length; index++) {
    const right = sorted[index], left = sorted[index - 1];
    if (time <= right.time) {
      const span = right.time - left.time;
      const progress = span > 0 ? (time - left.time) / span : 1;
      return left.value + (right.value - left.value) * progress;
    }
  }
  return sorted[sorted.length - 1].value;
}
