import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NexoraVideoPlayer } from "./NexoraVideoPlayer";

describe("NexoraVideoPlayer", () => {
  it("renders a mobile-safe video with its dedicated poster before playback", () => {
    const markup = renderToStaticMarkup(
      <NexoraVideoPlayer
        videoUrl="https://media.example/video.mp4"
        posterUrl="https://media.example/poster.webp"
        isActive={false}
      />,
    );

    expect(markup).toContain('src="https://media.example/video.mp4"');
    expect(markup).toContain('poster="https://media.example/poster.webp"');
    expect(markup).toContain("playsinline");
    expect(markup).toContain('preload="metadata"');
    expect(markup).toContain("muted");
  });

  it("renders a poster-only fallback without mounting a video when no video URL exists", () => {
    const markup = renderToStaticMarkup(
      <NexoraVideoPlayer videoUrl="" posterUrl="https://media.example/poster.webp" />,
    );

    expect(markup).toContain('src="https://media.example/poster.webp"');
    expect(markup).not.toContain("<video");
  });
});
