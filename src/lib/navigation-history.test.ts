import { describe, expect, it, vi } from "vitest";
import { goBackOrFallback } from "./navigation-history";

describe("goBackOrFallback", () => {
  it("returns to the previous in-app screen when browser history exists", () => {
    const back = vi.fn();
    const fallback = vi.fn();

    goBackOrFallback(back, fallback, 3);

    expect(back).toHaveBeenCalledOnce();
    expect(fallback).not.toHaveBeenCalled();
  });

  it("uses a safe route fallback when the page was opened directly", () => {
    const back = vi.fn();
    const fallback = vi.fn();

    goBackOrFallback(back, fallback, 1);

    expect(fallback).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();
  });
});
