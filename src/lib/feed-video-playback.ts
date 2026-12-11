import { FEED_VIDEO_ACTIVE_THRESHOLD } from "@/lib/feed-card-interactions";

type VideoEntry = { ratio: number; muted: boolean };

export function createFeedVideoPlaybackCoordinator() {
  const entries = new Map<HTMLVideoElement, VideoEntry>();
  let activeVideo: HTMLVideoElement | null = null;
  let reducedMotion = false;

  const pauseExcept = (keep: HTMLVideoElement | null) => {
    for (const video of entries.keys()) {
      if (video !== keep && !video.paused) video.pause();
    }
  };

  const play = (video: HTMLVideoElement, muted: boolean) => {
    video.muted = muted;
    if (video.paused) void video.play().catch(() => undefined);
  };

  const reconcile = () => {
    if (reducedMotion) {
      activeVideo = null;
      pauseExcept(null);
      return;
    }

    let next: HTMLVideoElement | null = null;
    let highestRatio = -1;
    for (const [video, entry] of entries) {
      if (
        entry.ratio >= FEED_VIDEO_ACTIVE_THRESHOLD &&
        (next === null || entry.ratio > highestRatio)
      ) {
        next = video;
        highestRatio = entry.ratio;
      }
    }

    if (activeVideo && activeVideo !== next && !activeVideo.paused) activeVideo.pause();
    activeVideo = next;
    pauseExcept(activeVideo);
    if (activeVideo) play(activeVideo, entries.get(activeVideo)?.muted ?? true);
  };

  return {
    register(video: HTMLVideoElement, muted = true) {
      entries.set(video, { ratio: 0, muted });
      return () => {
        entries.delete(video);
        if (activeVideo === video) activeVideo = null;
        if (!video.paused) video.pause();
        reconcile();
      };
    },
    updateVisibility(video: HTMLVideoElement, ratio: number, muted = true) {
      const entry = entries.get(video);
      if (!entry) return;
      entry.ratio = Math.max(0, Math.min(1, ratio));
      entry.muted = muted;
      reconcile();
    },
    setReducedMotion(value: boolean) {
      reducedMotion = value;
      reconcile();
    },
    requestPlayback(video: HTMLVideoElement, muted = true) {
      if (!entries.has(video)) entries.set(video, { ratio: 0, muted });
      activeVideo = video;
      pauseExcept(video);
      play(video, muted);
    },
    getActiveVideo() {
      return activeVideo;
    },
  };
}

const feedVideoPlayback = createFeedVideoPlaybackCoordinator();

export const registerFeedVideo = (video: HTMLVideoElement, muted = true) =>
  feedVideoPlayback.register(video, muted);
export const updateFeedVideoVisibility = (video: HTMLVideoElement, ratio: number, muted = true) =>
  feedVideoPlayback.updateVisibility(video, ratio, muted);
export const setFeedVideoReducedMotion = (value: boolean) =>
  feedVideoPlayback.setReducedMotion(value);
export const requestFeedVideoPlayback = (video: HTMLVideoElement, muted = true) =>
  feedVideoPlayback.requestPlayback(video, muted);
