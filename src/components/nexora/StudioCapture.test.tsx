import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioCapture } from "./StudioCapture";

describe("StudioCapture mobile presentation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens an immersive full-screen capture surface while camera permission is pending", async () => {
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => undefined));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    render(
      <StudioCapture
        onCapture={vi.fn()}
        onError={vi.fn()}
        openRequest={1}
        hiddenWhenIdle
      />,
    );

    const dialog = await waitFor(() => screen.getByRole("dialog", { name: "Camera capture" }));
    expect(dialog.className).toContain("fixed");
    expect(dialog.className).toContain("inset-0");
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("Opening camera");
  });
});
