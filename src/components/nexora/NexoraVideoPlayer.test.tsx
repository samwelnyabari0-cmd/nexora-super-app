import { describe, expect, it } from "vitest";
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

  it("renders a poster-only fallback without mounting video when URL is empty", () => {
    const markup = renderToStaticMarkup(<NexoraVideoPlayer videoUrl="" posterUrl="https://media.example/poster.webp" />);
    expect(markup).toContain('src="https://media.example/poster.webp"');
    expect(markup).not.toContain("<video");
  });
});
