import { FEED_VIDEO_ACTIVE_THRESHOLD } from "@/lib/feed-card-interactions";

type VideoEntry = { ratio: number; muted: boolean };
type PlaybackCoordinatorOptions = {
  document?: Document;
  reducedMotionQuery?: MediaQueryList | null;
};

export function createFeedVideoPlaybackCoordinator(
  options: PlaybackCoordinatorOptions = {},
) {
  const entries = new Map<HTMLVideoElement, VideoEntry>();
  let activeVideo: HTMLVideoElement | null = null;
  let reducedMotion = false;
  let pageVisible = options.document?.visibilityState !== "hidden";
  let generation = 0;

  const pauseExcept = (keep: HTMLVideoElement | null) => {
    for (const video of entries.keys()) {
      if (video !== keep && !video.paused) video.pause();
    }
  };

  const safePlay = (
    video: HTMLVideoElement,
    muted: boolean,
    token: number,
    allowReducedMotion = false,
  ) => {
    video.muted = muted;
    if (!video.paused) return;
    try {
      const result = video.play();
      if (result && typeof result.then === "function") {
        void result
          .catch(() => {
            // Autoplay rejection is expected on some browsers. Leave the video
            // paused and let a later visibility/user gesture retry it.
          })
          .then(() => {
            if (
              token !== generation ||
              activeVideo !== video ||
              !pageVisible ||
              (reducedMotion && !allowReducedMotion)
            ) {
              if (!video.paused) video.pause();
            }
          });
      }
    } catch {
      // Some media shims throw synchronously instead of returning a rejected promise.
    }
  };

  const reconcile = () => {
    const token = ++generation;
    if (!pageVisible || reducedMotion) {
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
    if (activeVideo && activeVideo !== next && !activeVideo.paused) {
      activeVideo.pause();
    }
    activeVideo = next;
    pauseExcept(next);
    if (next) safePlay(next, entries.get(next)?.muted ?? true, token);
  };

  const doc = options.document;
  const onVisibilityChange = () => {
    pageVisible = doc?.visibilityState !== "hidden";
    reconcile();
  };
  doc?.addEventListener("visibilitychange", onVisibilityChange);

  return {
    register(video: HTMLVideoElement, muted = true) {
      entries.set(video, { ratio: 0, muted });
      return () => {
        entries.delete(video);
        if (activeVideo === video) activeVideo = null;
        generation++;
        if (!video.paused) video.pause();
        reconcile();
      };
    },
    updateVisibility(video: HTMLVideoElement, ratio: number, muted = true) {
      const entry = entries.get(video);
      if (!entry) return;
      entry.ratio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
      entry.muted = muted;
      reconcile();
    },
    setReducedMotion(value: boolean) {
      reducedMotion = value;
      reconcile();
    },
    requestPlayback(video: HTMLVideoElement, muted = true) {
      if (!entries.has(video)) entries.set(video, { ratio: 0, muted });
      if (!pageVisible) return;
      // Explicit user playback is allowed even with reduced motion enabled.
      activeVideo = video;
      const token = ++generation;
      pauseExcept(video);
      safePlay(video, muted, token, true);
    },
    getActiveVideo() {
      return activeVideo;
    },
    destroy() {
      generation++;
      activeVideo = null;
      pauseExcept(null);
      entries.clear();
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}

const feedVideoPlayback = createFeedVideoPlaybackCoordinator(
  typeof document === "undefined" ? {} : { document },
);

export const registerFeedVideo = (video: HTMLVideoElement, muted = true) =>
  feedVideoPlayback.register(video, muted);
export const updateFeedVideoVisibility = (
  video: HTMLVideoElement,
  ratio: number,
  muted = true,
) => feedVideoPlayback.updateVisibility(video, ratio, muted);
export const setFeedVideoReducedMotion = (value: boolean) =>
  feedVideoPlayback.setReducedMotion(value);
export const requestFeedVideoPlayback = (
  video: HTMLVideoElement,
  muted = true,
) => feedVideoPlayback.requestPlayback(video, muted);
