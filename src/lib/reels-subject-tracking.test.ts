import { describe, expect, it } from "vitest";
import { chooseReelsSubjectDetection, getReelsSubjectCrop } from "./reels-subject-tracking";

describe("Reels AI subject tracking helpers", () => {
  it("prefers a detected person over unrelated high-confidence objects", () => {
    const result = chooseReelsSubjectDetection([
      { label: "chair", score: 0.99, box: { xmin: 10, ymin: 10, xmax: 220, ymax: 220 } },
      { label: "person", score: 0.78, box: { xmin: 60, ymin: 20, xmax: 140, ymax: 230 } },
    ]);
    expect(result?.label).toBe("person");
  });

  it("keeps following the nearest same-class subject across frames", () => {
    const result = chooseReelsSubjectDetection([
      { label: "person", score: 0.91, box: { xmin: 180, ymin: 10, xmax: 230, ymax: 150 } },
      { label: "person", score: 0.76, box: { xmin: 35, ymin: 10, xmax: 85, ymax: 150 } },
    ], { x: 60, y: 80 }, "person");
    expect((result!.box.xmin + result!.box.xmax) / 2).toBe(60);
  });

  it("converts a detected subject box into bounded crop and zoom keyframes", () => {
    const crop = getReelsSubjectCrop(
      { label: "person", score: 0.9, box: { xmin: 90, ymin: 20, xmax: 150, ymax: 140 } },
      256, 144, 1920, 1080, 9 / 16, 3.5,
    );
    expect(crop.time).toBe(3.5);
    expect(crop.x).toBeGreaterThanOrEqual(0);
    expect(crop.x).toBeLessThanOrEqual(100);
    expect(crop.y).toBeGreaterThanOrEqual(0);
    expect(crop.y).toBeLessThanOrEqual(100);
    expect(crop.zoom).toBeGreaterThanOrEqual(100);
    expect(crop.zoom).toBeLessThanOrEqual(250);
  });

  it("falls back to a centered frame when the source is already the target ratio", () => {
    const crop = getReelsSubjectCrop(
      { label: "person", score: 0.9, box: { xmin: 20, ymin: 20, xmax: 220, ymax: 120 } },
      240, 135, 1920, 1080, 16 / 9, 0,
    );
    expect(crop.x).toBe(50);
    expect(crop.y).toBe(50);
  });

  it("ignores invalid or low-confidence detections", () => {
    expect(chooseReelsSubjectDetection([
      { label: "person", score: 0.1, box: { xmin: 10, ymin: 10, xmax: 20, ymax: 20 } },
      { label: "person", score: 0.9, box: { xmin: 10, ymin: 10, xmax: 10, ymax: 20 } },
    ])).toBeNull();
  });
});
