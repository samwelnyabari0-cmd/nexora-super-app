import { describe, expect, it } from "vitest";
import {
  buildAuroraRenderPlan, clampFrame, compileEffectLayers, compileEffectStack, createCompositionDocument,
  frameToSeconds, interpolateFrameValue, pushHistory, redoHistory, reorderEffectLayer,
  secondsToFrame, undoHistory, visualSequenceEndFrame,
  type AuroraCompositionClip, type AuroraEffectLayer,
} from "./aurora-composition";

const clip = (id: string, startFrame: number, durationFrames: number, track: "video" | "audio" = "video"): AuroraCompositionClip => ({
  id, track, title: id, startFrame, durationFrames, operations: [],
});

const layer = (id: string, kind: AuroraEffectLayer["kind"], intensity = 1): AuroraEffectLayer => ({
  id, kind, name: id, enabled: true, opacity: 1, blendMode: "normal", intensity, parameters: {},
});

describe("NEXORA Aurora composition core", () => {
  it("uses integer frames and round-trips frame time", () => {
    expect(secondsToFrame(1.25, 30)).toBe(38);
    expect(frameToSeconds(38, 30)).toBeCloseTo(38 / 30);
  });

  it("ends the visual sequence at the final video frame and clamps to its last frame", () => {
    const clips = [clip("v1", 0, 90), clip("v2", 120, 45), clip("a1", 0, 999, "audio")];
    expect(visualSequenceEndFrame(clips)).toBe(165);
    expect(clampFrame(999, 165)).toBe(164);
  });

  it("composes enabled effect layers in order and excludes disabled layers", () => {
    const stack = [layer("film", "film"), layer("blur", "blur", 0.5), { ...layer("off", "neon"), enabled: false }];
    expect(compileEffectStack(stack)).toContain("contrast(1.08)");
    expect(compileEffectStack(stack)).toContain("blur(2.5px)");
    expect(compileEffectStack(stack)).not.toContain("saturate(1.65)");
  });

  it("keeps per-layer opacity, blend mode and mask data in the compiled render plan", () => {
    const masked = {
      ...layer("masked-neon", "neon", 1.5),
      opacity: 0.65,
      blendMode: "screen" as const,
      mask: { kind: "ellipse" as const, x: -0.2, y: 0.1, width: 1.2, height: 0.8, feather: 18, inverted: true },
    };
    const compiled = compileEffectLayers([masked, { ...layer("disabled", "film"), enabled: false }]);
    expect(compiled).toHaveLength(1);
    expect(compiled[0]).toMatchObject({
      id: "masked-neon",
      blendMode: "screen",
      opacity: 0.65,
      intensity: 1.5,
      mask: { kind: "ellipse", x: 0, y: 0.1, width: 1, height: 0.8, feather: 18, inverted: true },
    });
    expect(compiled[0].filter).toContain("saturate(1.65)");
  });

  it("builds the render plan from the same operations and evaluates transform keyframes", () => {
    const source = clip("video", 0, 60);
    source.operations = [
      { id: "fx1", kind: "effect", layer: layer("neon", "neon") },
      { id: "tr1", kind: "transform", value: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, keyframes: { scale: [{ frame: 0, value: 1 }, { frame: 30, value: 2 }] } } },
    ];
    const plan = buildAuroraRenderPlan([source], 15);
    expect(plan.clips).toHaveLength(1);
    expect(plan.clips[0].cssFilter).toContain("saturate(1.65)");
    expect(plan.clips[0].effectLayers).toHaveLength(1);
    expect(plan.clips[0].effectLayers[0].blendMode).toBe("normal");
    expect(plan.clips[0].cssTransform).toContain("scale(1.5)");
  });

  it("interpolates keyed values and honors hold segments", () => {
    expect(interpolateFrameValue([{ frame: 0, value: 0 }, { frame: 10, value: 20 }], 5, 99)).toBe(10);
    expect(interpolateFrameValue([{ frame: 0, value: 4, interpolation: "hold" }, { frame: 10, value: 20 }], 5, 0)).toBe(4);
  });

  it("supports bounded immutable undo and redo history", () => {
    const first = { value: 1 };
    const second = { value: 2 };
    const third = { value: 3 };
    const history = pushHistory(pushHistory({ past: [], present: first, future: [] }, second), third);
    expect(undoHistory(history).present).toBe(second);
    expect(redoHistory(undoHistory(history)).present).toBe(third);
    expect(pushHistory(history, { value: 4 }, 1).past).toHaveLength(1);
  });

  it("reorders effect layers without mutating the original list", () => {
    const layers = [layer("a", "film"), layer("b", "glow"), layer("c", "prism")];
    const reordered = reorderEffectLayer(layers, 0, 2);
    expect(reordered.map((item) => item.id)).toEqual(["b", "c", "a"]);
    expect(layers.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  it("starts a new composition empty and normalizes invalid project settings", () => {
    const doc = createCompositionDocument({ id: "project-1", ratio: "bad" as never, frameRate: 0 as never });
    expect(doc.clips).toEqual([]);
    expect(doc.ratio).toBe("9:16");
    expect(doc.frameRate).toBe(30);
  });
});
