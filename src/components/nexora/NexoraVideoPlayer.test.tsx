import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { NexoraVideoPlayer } from "./NexoraVideoPlayer";

describe("NexoraVideoPlayer", () => {
  it("renders mobile-safe video with poster and lazy preload while inactive", () => {
    const markup = renderToStaticMarkup(<NexoraVideoPlayer videoUrl="https://media.example/video.mp4" posterUrl="https://media.example/poster.webp" isActive={false} />);
    expect(markup).toContain('src="https://media.example/video.mp4"');
    expect(markup).toContain('poster="https://media.example/poster.webp"');
    expect(markup).toMatch(/playsinline(?:="")?/i);
    expect(markup).toContain('preload="none"');
    expect(markup).toContain("muted");
  });

  it("uses metadata preload for the active video", () => {
    const markup = renderToStaticMarkup(<NexoraVideoPlayer videoUrl="https://media.example/video.mp4" isActive />);
    expect(markup).toContain('preload="metadata"');
  });

  it("does not autoplay on mount or visibility return when reduced motion is enabled", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as MediaQueryList);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container, unmount } = render(<NexoraVideoPlayer videoUrl="https://media.example/video.mp4" isActive />);

    await waitFor(() => expect(container.querySelector("video")).toBeInTheDocument());
    expect(play).not.toHaveBeenCalled();
    fireEvent(document, new Event("visibilitychange"));
    expect(play).not.toHaveBeenCalled();

    unmount();
    vi.restoreAllMocks();
  });

  it("renders a poster-only fallback without mounting video when URL is empty", () => {
    const markup = renderToStaticMarkup(<NexoraVideoPlayer videoUrl="" posterUrl="https://media.example/poster.webp" />);
    expect(markup).toContain('src="https://media.example/poster.webp"');
    expect(markup).not.toContain("<video");
  });
});
