import { describe, expect, it, vi } from "vitest";
import { applyChronoCanvasMask, type ChronoCanvasMask } from "./chrono-mask";

function createContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    roundRect: vi.fn(),
    rect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    filter: "none",
    globalCompositeOperation: "source-over",
    fillStyle: "#fff",
  } as unknown as CanvasRenderingContext2D;
}

describe("Chrono shared canvas masks", () => {
  it("leaves a normal full-frame rectangle untouched", () => {
    const target = createContext();
    const maskContext = createContext();

    applyChronoCanvasMask(
      target,
      {} as HTMLCanvasElement,
      maskContext,
      { shape: "rectangle", feather: 0, inverted: false },
      1080,
      1920,
    );

    expect(maskContext.clearRect).not.toHaveBeenCalled();
    expect(target.drawImage).not.toHaveBeenCalled();
  });

  it("subtracts an inverted rectangle from the full mask, producing a fully transparent result", () => {
    const target = createContext();
    const maskContext = createContext();

    applyChronoCanvasMask(
      target,
      {} as HTMLCanvasElement,
      maskContext,
      { shape: "rectangle", feather: 0, inverted: true },
      1080,
      1920,
    );

    expect(maskContext.fillRect).toHaveBeenCalledWith(0, 0, 1080, 1920);
    expect(maskContext.rect).toHaveBeenCalledWith(0, 0, 1080, 1920);
    expect(target.drawImage).toHaveBeenCalledOnce();
    expect(target.globalCompositeOperation).toBe("source-over");
  });

  it.each([
    ["circle", "ellipse"],
    ["rounded", "roundRect"],
    ["diamond", "moveTo"],
    ["triangle", "moveTo"],
    ["hexagon", "moveTo"],
    ["pentagon", "moveTo"],
    ["star", "moveTo"],
    ["heart", "moveTo"],
  ] as const)("uses shared %s geometry for preview and export", (shape, method) => {
    const target = createContext();
    const maskContext = createContext();

    applyChronoCanvasMask(
      target,
      {} as HTMLCanvasElement,
      maskContext,
      { shape, feather: 0, inverted: false } as ChronoCanvasMask,
      1000,
      1000,
    );

    expect((maskContext as unknown as Record<string, ReturnType<typeof vi.fn>>)[method]).toHaveBeenCalled();
    expect(target.drawImage).toHaveBeenCalledOnce();
  });

  it("uses the same clamped feather scale for every compositor", () => {
    const target = createContext();
    const maskContext = createContext();
    const setFilter = vi.fn();
    Object.defineProperty(maskContext, "filter", {
      configurable: true,
      get: () => "none",
      set: setFilter,
    });

    applyChronoCanvasMask(
      target,
      {} as HTMLCanvasElement,
      maskContext,
      { shape: "circle", feather: 80, inverted: false },
      100,
      100,
    );

    expect(setFilter).toHaveBeenCalledWith("blur(10px)");
    expect(setFilter).toHaveBeenLastCalledWith("none");
    expect(maskContext.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(maskContext.ellipse).toHaveBeenCalled();
  });
});
