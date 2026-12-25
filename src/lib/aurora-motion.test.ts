import { describe, expect, it } from "vitest";
import { estimateMotionVectors, filterMotionDirection, smoothMotionVectors, buildWaveformPeaks, interpolateKeyframes } from "./aurora-motion";

function frame(width: number, height: number, shiftX = 0) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sourceX = Math.max(0, Math.min(width - 1, x - shiftX));
    const value = (sourceX * 73 + y * 151 + sourceX * y * 29 + (sourceX * sourceX * 17)) % 256;
    const i = (y * width + x) * 4;
    pixels[i] = value; pixels[i + 1] = value; pixels[i + 2] = value; pixels[i + 3] = 255;
  }
  return pixels;
}

describe("Aurora motion analysis", () => {
  it("detects a consistent horizontal translation between real frame buffers", () => {
    const vectors = estimateMotionVectors(frame(48, 36), frame(48, 36, 2), 48, 36, { columns: 4, rows: 3, blockSize: 6, searchRadius: 3 });
    const confident = vectors.filter((vector) => vector.confidence > 0.1);
    expect(confident.length).toBeGreaterThan(4);
    expect(confident.reduce((sum, vector) => sum + vector.dx, 0) / confident.length).toBeCloseTo(2, 0);
  });

  it("smooths noisy motion while retaining vector coordinates", () => {
    const current = [{ x: 4, y: 5, dx: 10, dy: 0, magnitude: 10, angle: 0, confidence: 1 }];
    const previous = [{ x: 4, y: 5, dx: 2, dy: 0, magnitude: 2, angle: 0, confidence: 1 }];
    expect(smoothMotionVectors(current, previous, 0.75)[0].dx).toBe(4);
  });

  it("filters vectors by the requested direction cone", () => {
    const vectors = [
      { x: 0, y: 0, dx: 2, dy: 0, magnitude: 2, angle: 0, confidence: 1 },
      { x: 1, y: 0, dx: 0, dy: 2, magnitude: 2, angle: 90, confidence: 1 },
    ];
    expect(filterMotionDirection(vectors, 0, 35)).toHaveLength(1);
  });

  it("builds bounded waveform peaks from audio samples", () => {
    const peaks = buildWaveformPeaks(new Float32Array([0, -0.2, 0.7, -0.4, 0.1, 0.9, 0, 0, 0]), 3);
    expect(peaks).toHaveLength(3);
    expect(peaks[0]).toBeCloseTo(0.7);
    expect(peaks[1]).toBeCloseTo(0.9);
    expect(peaks.every((peak) => peak >= 0 && peak <= 1)).toBe(true);
  });

  it("interpolates keyframed numeric values and clamps outside the key range", () => {
    const keys = [{ time: 0, value: 1 }, { time: 2, value: 3 }];
    expect(interpolateKeyframes(keys, 1)).toBe(2);
    expect(interpolateKeyframes(keys, 4)).toBe(3);
  });
});
