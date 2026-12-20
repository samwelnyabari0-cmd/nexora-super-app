import { describe, expect, it, vi } from "vitest";
import { createFeedVideoPlaybackCoordinator } from "./feed-video-playback";

function makeVideo(play: () => Promise<void> = () => Promise.resolve()) {
  let paused = true;
  const video = {
    muted: true,
    play: vi.fn(() => {
      paused = false;
      return play();
    }),
    pause: vi.fn(() => {
      paused = true;
    }),
    get paused() {
      return paused;
    },
  };
  return video as unknown as HTMLVideoElement;
}

describe("feed video playback coordinator", () => {
  it("plays only the most visible eligible video during rapid scrolling", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const videos = [makeVideo(), makeVideo(), makeVideo()];
    videos.forEach((video) => coordinator.register(video));
    coordinator.updateVisibility(videos[0], 0.95);
    coordinator.updateVisibility(videos[1], 0.99);
    coordinator.updateVisibility(videos[2], 0.88);
    expect(coordinator.getActiveVideo()).toBe(videos[1]);
    expect(videos[0].paused).toBe(true);
    expect(videos[2].paused).toBe(true);
    expect(videos[1].paused).toBe(false);
  });

  it("keeps the existing 70 percent activation threshold", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video);
    coordinator.updateVisibility(video, 0.7);
    expect(video.paused).toBe(false);
    const below = makeVideo();
    coordinator.register(below);
    coordinator.updateVisibility(below, 0.69);
    expect(below.play).not.toHaveBeenCalled();
  });

  it("pauses the previous video when it leaves eligibility", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const first = makeVideo();
    const second = makeVideo();
    coordinator.register(first);
    coordinator.register(second);
    coordinator.updateVisibility(first, 0.9);
    coordinator.updateVisibility(second, 0.8);
    coordinator.updateVisibility(first, 0.2);
    expect(first.paused).toBe(true);
    expect(second.paused).toBe(false);
  });

  it("unregisters and pauses a video on unmount cleanup", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const first = makeVideo();
    const second = makeVideo();
    const unregister = coordinator.register(first);
    coordinator.register(second);
    coordinator.updateVisibility(first, 0.95);
    coordinator.updateVisibility(second, 0.8);
    unregister();
    expect(first.paused).toBe(true);
    expect(second.paused).toBe(false);
  });

  it("does not restart videos while the document is hidden", () => {
    const listeners = new Map<string, () => void>();
    const doc = {
      visibilityState: "visible" as DocumentVisibilityState,
      addEventListener: (name: string, callback: () => void) => listeners.set(name, callback),
      removeEventListener: (name: string) => listeners.delete(name),
    } as unknown as Document;
    const coordinator = createFeedVideoPlaybackCoordinator({ document: doc });
    const video = makeVideo();
    coordinator.register(video);
    coordinator.updateVisibility(video, 0.9);
    (doc as { visibilityState: DocumentVisibilityState }).visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    expect(video.paused).toBe(true);
    (doc as { visibilityState: DocumentVisibilityState }).visibilityState = "visible";
    listeners.get("visibilitychange")?.();
    expect(video.paused).toBe(false);
    coordinator.destroy();
    expect(listeners.has("visibilitychange")).toBe(false);
  });

  it("blocks automatic playback for reduced motion but permits an explicit gesture", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video);
    coordinator.setReducedMotion(true);
    coordinator.updateVisibility(video, 1);
    expect(video.play).not.toHaveBeenCalled();
    coordinator.requestPlayback(video, false);
    expect(video.play).toHaveBeenCalledOnce();
    expect(video.muted).toBe(false);
  });

  it("ignores stale autoplay rejection after a newer video becomes active", async () => {
    let rejectFirst!: (reason?: unknown) => void;
    const first = makeVideo(
      () =>
        new Promise<void>((_, reject) => {
          rejectFirst = reject;
        }),
    );
    const second = makeVideo();
    const coordinator = createFeedVideoPlaybackCoordinator();
    coordinator.register(first);
    coordinator.register(second);
    coordinator.updateVisibility(first, 0.9);
    coordinator.updateVisibility(second, 0.95);
    rejectFirst(new Error("autoplay blocked"));
    await Promise.resolve();
    expect(coordinator.getActiveVideo()).toBe(second);
    expect(second.paused).toBe(false);
  });
});
