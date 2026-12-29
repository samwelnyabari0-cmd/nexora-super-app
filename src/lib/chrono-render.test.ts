import { describe, expect, it } from "vitest";
import { getChronoMaskPolygonPoints } from "./chrono-mask";
import { getChronoAudioGain, getChronoClipFilter, getChronoClipRenderState, getChronoEffectLayerFilter, getChronoEffectLayerMask, getChronoOverlayShapeClipPath, getChronoPreviewEffectLayers } from "./chrono-render";

function clip() {
  return {
    id: "clip",
    type: "image" as const,
    src: "image.jpg",
    start: 0,
    duration: 5,
    trim: { start: 0, end: 5 },
    filter: "vivid",
    opacity: 1,
    volume: 0.8,
  };
}

describe("Chrono render metadata", () => {
  it("preserves the built-in star overlay shape path", () => {
    expect(getChronoOverlayShapeClipPath("star")).toContain("polygon(");
    expect(getChronoOverlayShapeClipPath("circle")).toBeUndefined();
    expect(getChronoOverlayShapeClipPath("rectangle")).toBeUndefined();
  });

  it("combines filter intensity and color adjustments", () => {
    const result = getChronoClipFilter({
      ...clip(),
      filterIntensity: 0.5,
      adjustments: { brightness: 1.1, contrast: 1, saturation: 1.2, temperature: 0.2, tint: 8 },
    });
    expect(result).toContain("saturate(1.3)");
    expect(result).toContain("brightness(1.1)");
    expect(result).toContain("hue-rotate(8deg)");
  });


  it("keeps neutral color adjustments visually neutral and clamps extreme values", () => {
    const neutral = getChronoClipFilter({
      ...clip(),
      filter: "original",
      adjustments: { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 },
    });
    expect(neutral).toContain("brightness(1)");
    expect(neutral).toContain("contrast(1)");
    expect(neutral).toContain("saturate(1)");
    expect(neutral).not.toContain("brightness(0)");
    const extreme = getChronoClipFilter({
      ...clip(),
      filter: "original",
      adjustments: { brightness: -100, contrast: 100, saturation: 100, temperature: -100, tint: 200 },
    });
    expect(extreme).toContain("brightness(0.05)");
    expect(extreme).toContain("contrast(2)");
    expect(extreme).not.toContain("sepia(-");
    expect(extreme).not.toContain("NaN");
  });

  it("treats legacy zero-valued color controls as neutral instead of black", () => {
    const legacy = getChronoClipFilter({
      ...clip(),
      filter: "original",
      adjustments: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0 },
    });
    expect(legacy).toContain("brightness(1)");
    expect(legacy).toContain("contrast(1)");
    expect(legacy).toContain("saturate(1)");
    expect(legacy).not.toContain("brightness(0)");
  });

  it("supports every filter offered by the Chrono FX selector", () => {
    for (const filter of ["original", "vivid", "cinematic", "mono", "warm", "cool"]) {
      const result = getChronoClipFilter({ ...clip(), filter });
      if (filter === "original") expect(result).toBe("none");
      else expect(result).not.toBe("none");
    }
  });

  it("interpolates opacity and scale keyframes and applies a transition", () => {
    const result = getChronoClipRenderState(
      {
        ...clip(),
        transform: { scale: 1, rotation: 15, x: 2, y: -1 },
        keyframes: [
          { time: 0, property: "opacity", value: 0 },
          { time: 2, property: "opacity", value: 1 },
          { time: 0, property: "scale", value: 1 },
          { time: 2, property: "scale", value: 2 },
          { time: 0, property: "rotation", value: 0 },
          { time: 2, property: "rotation", value: 30 },
          { time: 0, property: "x", value: 0 },
          { time: 2, property: "x", value: 10 },
          { time: 0, property: "y", value: 0 },
          { time: 2, property: "y", value: -4 },
        ],
        transition: { type: "crossfade", duration: 2 },
      },
      1,
    );
    expect(result.opacity).toBe(0.25);
    expect(result.scale).toBe(1.5);
    expect(result.rotation).toBe(15);
    expect(result.x).toBe(5);
    expect(result.y).toBe(-2);
  });

  it("mixes configurable audio fade envelopes with track mute and clip volume", () => {
    const audio = { ...clip(), type: "audio" as const, audioFadeIn: 2, audioFadeOut: 2 };
    expect(getChronoAudioGain(audio, 1)).toBeCloseTo(0.4);
    expect(getChronoAudioGain(audio, 4)).toBeCloseTo(0.4);
    expect(getChronoAudioGain(audio, 1, true)).toBe(0);
  });

  it("resolves each effect layer mask independently with clip-mask fallback", () => {
    const clipMask = { shape: "circle" as const, feather: 4, inverted: false };
    const layerMask = { shape: "star" as const, feather: 18, inverted: true };
    const layer = { id: "masked", kind: "blur" as const, enabled: true, intensity: 0.5, mask: layerMask };
    expect(getChronoEffectLayerMask(layer, clipMask)).toEqual(layerMask);
    expect(getChronoEffectLayerMask({ ...layer, mask: undefined }, clipMask)).toEqual(clipMask);
    expect(getChronoEffectLayerMask({ ...layer, mask: undefined })).toBeUndefined();
  });

  it("builds live preview layers in stack order with each layer's own filter and mask", () => {
    const result = getChronoPreviewEffectLayers({
      ...clip(),
      mask: { shape: "circle", feather: 4 },
      effectLayers: [
        { id: "blur", kind: "blur", enabled: true, intensity: 0.5, mask: { shape: "star", feather: 8, inverted: true } },
        { id: "disabled", kind: "sepia", enabled: false, intensity: 1 },
        { id: "mono", kind: "grayscale", enabled: true, intensity: 1 },
      ],
    }, 0);
    expect(result.map((layer) => layer.id)).toEqual(["blur", "mono"]);
    expect(result[0].filter).toBe("blur(6px)");
    expect(result[0].mask).toEqual({ shape: "star", feather: 8, inverted: true });
    expect(result[1].mask).toEqual({ shape: "circle", feather: 4 });
    expect(result[0].opacity).toBe(1);
    expect(result[0].blendMode).toBe("source-over");
  });

  it("preserves per-layer opacity and blend mode for preview compositing", () => {
    const result = getChronoPreviewEffectLayers({
      ...clip(),
      effectLayers: [{
        id: "screen-glow",
        kind: "glow",
        enabled: true,
        intensity: 0.7,
        opacity: 0.42,
        blendMode: "screen",
      }],
    });
    expect(result[0]).toMatchObject({ opacity: 0.42, blendMode: "screen" });
  });

  it("creates an independent effect filter at the animated layer intensity", () => {
    const layer = {
      id: "blur",
      kind: "blur" as const,
      enabled: true,
      intensity: 0.1,
      keyframes: [{ time: 0, intensity: 0.2 }, { time: 2, intensity: 0.8 }],
    };
    expect(getChronoEffectLayerFilter(layer, 1)).toBe("blur(6px)");
    expect(getChronoEffectLayerFilter({ ...layer, enabled: false }, 1)).toBe("none");
  });

  it("renders enabled effect layers in stack order with animated independent intensity", () => {
    const result = getChronoClipFilter({
      ...clip(),
      filter: "original",
      effectLayers: [
        { id: "glow", kind: "glow", enabled: true, intensity: 0.5 },
        { id: "blur", kind: "blur", enabled: true, intensity: 0.2, keyframes: [{ time: 0, intensity: 0.2 }, { time: 2, intensity: 0.8 }] },
        { id: "disabled", kind: "sepia", enabled: false, intensity: 1 },
      ],
    }, 1);
    expect(result.indexOf("drop-shadow")).toBeLessThan(result.indexOf("blur(6px)"));
    expect(result).toContain("blur(6px)");
    expect(result).not.toContain("sepia(");
  });

  it("fades a clip in and out when the fade transition is selected", () => {
    const result = getChronoClipRenderState(
      { ...clip(), transition: { type: "fade", duration: 1 } },
      4.75,
    );
    expect(result.opacity).toBeCloseTo(0.25);
  });
});

describe("advanced Chrono effects", () => {
  it("keys out the selected chroma colour and keeps distant colours", async () => {
    const { getChronoChromaKeyAlpha } = await import("./chrono-render");
    expect(getChronoChromaKeyAlpha(0, 255, 0, "#00ff00", 28, 18)).toBe(0);
    expect(getChronoChromaKeyAlpha(220, 30, 40, "#00ff00", 28, 18)).toBe(1);
  });

  it("clamps three-band equalizer values to a safe range", async () => {
    const { getChronoAudioEqValues } = await import("./chrono-render");
    expect(getChronoAudioEqValues({ low: -20, mid: 4, high: 18 })).toEqual({
      low: -12,
      mid: 4,
      high: 12,
    });
  });

  it("provides shape mask paths for preview", async () => {
    const { getChronoMaskClipPath } = await import("./chrono-render");
    expect(getChronoMaskClipPath({ shape: "circle" })).toContain("ellipse");
    expect(getChronoMaskClipPath({ shape: "rectangle" })).toBeUndefined();
    expect(getChronoMaskClipPath({ shape: "circle", inverted: true })).toBeUndefined();
    const { getChronoMaskImage } = await import("./chrono-render");
    expect(getChronoMaskImage({ shape: "circle", inverted: true, feather: 20 })).toContain("data:image/svg+xml");
    expect(getChronoMaskImage({ shape: "diamond", inverted: false, feather: 0 })).toContain("polygon");
  });

  it("feathers inverted mask edges by inverting the blurred alpha channel", async () => {
    const { getChronoMaskImage } = await import("./chrono-render");
    const maskImage = getChronoMaskImage({ shape: "circle", inverted: true, feather: 20 });
    const encodedSvg = maskImage?.split("data:image/svg+xml,")[1]?.split('"')[0] ?? "";
    const svg = decodeURIComponent(encodedSvg);
    expect(svg).toContain("<feComponentTransfer>");
    expect(svg).toContain('tableValues="1 0"');
    expect(svg).not.toContain('fill-opacity="0"');
  });

  it("keeps CSS preview and SVG mask polygons on the canvas renderer's normalized vertices", async () => {
    const { getChronoMaskClipPath, getChronoMaskImage } = await import("./chrono-render");
    const shapes = [
      ["diamond", "50,2 98,50 50,98 2,50", "50% 2%,98% 50%,50% 98%,2% 50%"],
      ["triangle", "50,2 98,98 2,98", "50% 2%,98% 98%,2% 98%"],
      ["hexagon", "25,2 75,2 98,50 75,98 25,98 2,50", "25% 2%,75% 2%,98% 50%,75% 98%,25% 98%,2% 50%"],
      ["pentagon", "50,2 98,38 80,98 20,98 2,38", "50% 2%,98% 38%,80% 98%,20% 98%,2% 38%"],
      ["star", "50,2 61,35 98,35 68,57 79,98 50,73 21,98 32,57 2,35 39,35", "50% 2%,61% 35%,98% 35%,68% 57%,79% 98%,50% 73%,21% 98%,32% 57%,2% 35%,39% 35%"],
      ["heart", "50,94 8,54 2,38 6,18 22,8 38,14 50,31 62,14 78,8 94,18 98,38 92,54", "50% 94%,8% 54%,2% 38%,6% 18%,22% 8%,38% 14%,50% 31%,62% 14%,78% 8%,94% 18%,98% 38%,92% 54%"],
    ] as const;

    for (const [shape, svgPoints, cssPoints] of shapes) {
      const clipPath = getChronoMaskClipPath({ shape });
      expect(clipPath).toBe("polygon(" + cssPoints + ")");
      const maskImage = getChronoMaskImage({ shape, feather: 0 });
      const encodedSvg = maskImage?.split("data:image/svg+xml,")[1]?.split('"')[0] ?? "";
      expect(decodeURIComponent(encodedSvg)).toContain('<polygon points="' + svgPoints + '"/>');
    }
  });
});


describe("shared Chrono mask geometry", () => {
  it("returns canonical normalized vertices for polygon masks", () => {
    expect(getChronoMaskPolygonPoints("diamond")).toEqual([[0.5, 0.02], [0.98, 0.5], [0.5, 0.98], [0.02, 0.5]]);
    expect(getChronoMaskPolygonPoints("triangle")).toEqual([[0.5, 0.02], [0.98, 0.98], [0.02, 0.98]]);
    expect(getChronoMaskPolygonPoints("hexagon")).toHaveLength(6);
    expect(getChronoMaskPolygonPoints("pentagon")).toHaveLength(5);
    expect(getChronoMaskPolygonPoints("star")).toHaveLength(10);
    expect(getChronoMaskPolygonPoints("heart")).toHaveLength(12);
    expect(getChronoMaskPolygonPoints("circle")).toBeUndefined();
    expect(getChronoMaskPolygonPoints("rounded")).toBeUndefined();
    expect(getChronoMaskPolygonPoints("rectangle")).toBeUndefined();
  });
});
