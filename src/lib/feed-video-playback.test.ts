import { describe, expect, it, vi } from "vitest";
import { createFeedVideoPlaybackCoordinator } from "./feed-video-playback";

function makeVideo() {
  let paused = true;
  const video = {
    muted: true,
    play: vi.fn(() => {
      paused = false;
      return Promise.resolve();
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
  it("plays only the most visible eligible video", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const first = makeVideo();
    const second = makeVideo();
    coordinator.register(first);
    coordinator.register(second);

    coordinator.updateVisibility(first, 0.82);
    coordinator.updateVisibility(second, 0.91);

    expect(first.pause).toHaveBeenCalled();
    expect(first.paused).toBe(true);
    expect(second.paused).toBe(false);
    expect(coordinator.getActiveVideo()).toBe(second);
  });

  it("autoplays at exactly the existing 70 percent threshold", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video);

    coordinator.updateVisibility(video, 0.7);

    expect(video.paused).toBe(false);
  });

  it("does not autoplay below the unchanged 70 percent threshold", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video);

    coordinator.updateVisibility(video, 0.69);

    expect(video.play).not.toHaveBeenCalled();
    expect(video.paused).toBe(true);
  });

  it("pauses the previous video when the active video loses eligibility", () => {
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
    expect(coordinator.getActiveVideo()).toBe(second);
  });

  it("pauses and unregisters a card when it unmounts, then selects the next eligible video", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const first = makeVideo();
    const second = makeVideo();
    const unregisterFirst = coordinator.register(first);
    coordinator.register(second);
    coordinator.updateVisibility(first, 0.95);
    coordinator.updateVisibility(second, 0.8);

    unregisterFirst();

    expect(first.paused).toBe(true);
    expect(second.paused).toBe(false);
    expect(coordinator.getActiveVideo()).toBe(second);
  });

  it("disables automatic playback for reduced motion but allows explicit playback", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video);
    coordinator.setReducedMotion(true);
    coordinator.updateVisibility(video, 1);

    expect(video.play).not.toHaveBeenCalled();
    expect(video.paused).toBe(true);

    coordinator.requestPlayback(video, false);
    expect(video.play).toHaveBeenCalledOnce();
    expect(video.muted).toBe(false);
  });

  it("keeps playback muted according to the card setting", () => {
    const coordinator = createFeedVideoPlaybackCoordinator();
    const video = makeVideo();
    coordinator.register(video, false);
    coordinator.updateVisibility(video, 0.9, false);

    expect(video.muted).toBe(false);
  });
});
