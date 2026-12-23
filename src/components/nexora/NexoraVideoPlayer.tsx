import {
  forwardRef, useCallback, useEffect, useRef, useState, type VideoHTMLAttributes,
} from "react";
import { Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { NexoraMediaThumbnail, shouldSkipBackgroundMediaPrefetch } from "@/components/nexora/NexoraMediaThumbnail";

type NativeVideoProps = Omit<VideoHTMLAttributes<HTMLVideoElement>, "src" | "poster" | "autoPlay" | "muted" | "playsInline" | "preload" | "onEnded" | "onError">;
export type NexoraVideoPlayerProps = NativeVideoProps & {
  videoUrl: string; posterUrl?: string | null; isActive?: boolean; autoPlay?: boolean;
  defaultMuted?: boolean; muted?: boolean; showMuteButton?: boolean; showEndOverlay?: boolean;
  showPlayBlockedOverlay?: boolean; onMutedChange?: (muted: boolean) => void;
  onWatchMore?: () => void; onEnded?: () => void; onPlaybackError?: (failedUrl: string) => void;
  preload?: "none" | "metadata" | "auto"; playbackRate?: number;
};

export const NexoraVideoPlayer = forwardRef<HTMLVideoElement, NexoraVideoPlayerProps>(
  function NexoraVideoPlayer({
    videoUrl, posterUrl, isActive = true, autoPlay = true, defaultMuted = true,
    muted: controlledMuted, showMuteButton = true, showEndOverlay = true,
    showPlayBlockedOverlay = true, onMutedChange, onWatchMore, onEnded,
    onPlaybackError, preload, playbackRate = 1, className = "h-full w-full object-cover",
    controls = true, loop = false, onPlay, onTimeUpdate, onClick, controlsList, ...rest
  }, forwardedRef) {
    const localRef = useRef<HTMLVideoElement | null>(null);
    const sourceRef = useRef(videoUrl);
    const attemptRef = useRef(0);
    const [localMuted, setLocalMuted] = useState(defaultMuted);
    const [ended, setEnded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [firstFrameReady, setFirstFrameReady] = useState(false);
    const [playBlocked, setPlayBlocked] = useState(false);
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
    );
    const currentMuted = controlledMuted ?? localMuted;
    const [lowDataConnection, setLowDataConnection] = useState(() => shouldSkipBackgroundMediaPrefetch());

    useEffect(() => {
      const connection = typeof navigator !== "undefined"
        ? (navigator as Navigator & { connection?: EventTarget }).connection
        : undefined;
      const update = () => setLowDataConnection(shouldSkipBackgroundMediaPrefetch());
      update();
      connection?.addEventListener?.("change", update);
      return () => connection?.removeEventListener?.("change", update);
    }, []);

    const attachRef = (element: HTMLVideoElement | null) => {
      localRef.current = element;
      if (typeof forwardedRef === "function") forwardedRef(element);
      else if (forwardedRef) forwardedRef.current = element;
    };

    const attemptPlay = useCallback((allowReducedMotion = false) => {
      const video = localRef.current;
      if (!video || !videoUrl || !isActive || document.visibilityState === "hidden" || (prefersReducedMotion && !allowReducedMotion)) return;
      const source = videoUrl;
      const attempt = ++attemptRef.current;
      try {
        void video.play().then(() => {
          if (attemptRef.current !== attempt || sourceRef.current !== source || localRef.current !== video || !isActive) {
            video.pause();
            return;
          }
          setPlayBlocked(false);
          setFailed(false);
        }).catch(() => {
          if (attemptRef.current === attempt && sourceRef.current === source && localRef.current === video) setPlayBlocked(true);
        });
      } catch {
        if (attemptRef.current === attempt && sourceRef.current === source) setPlayBlocked(true);
      }
    }, [videoUrl, isActive, prefersReducedMotion]);

    useEffect(() => {
      sourceRef.current = videoUrl;
      attemptRef.current++;
      setEnded(false); setFailed(false); setPlayBlocked(false); setFirstFrameReady(false);
      const video = localRef.current;
      if (video) { video.pause(); video.load(); }
    }, [videoUrl]);

    useEffect(() => {
      const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      if (!media) return;
      const update = () => setPrefersReducedMotion(media.matches);
      update();
      media.addEventListener?.("change", update);
      return () => media.removeEventListener?.("change", update);
    }, []);

    useEffect(() => {
      const video = localRef.current;
      if (!video) return;
      if (!isActive || document.visibilityState === "hidden" || prefersReducedMotion) {
        attemptRef.current++;
        video.pause();
      } else if (autoPlay && !prefersReducedMotion) {
        if (lowDataConnection) setPlayBlocked(true);
        else attemptPlay();
      }
    }, [isActive, autoPlay, attemptPlay, videoUrl, prefersReducedMotion, lowDataConnection]);

    useEffect(() => {
      if (localRef.current) localRef.current.muted = currentMuted;
    }, [currentMuted]);

    useEffect(() => {
      if (localRef.current && Number.isFinite(playbackRate)) {
        localRef.current.playbackRate = Math.min(2, Math.max(0.25, playbackRate));
      }
    }, [playbackRate, videoUrl]);

    useEffect(() => {
      const syncVisibility = () => {
        const video = localRef.current;
        if (!video) return;
        if (document.visibilityState !== "visible") { attemptRef.current++; video.pause(); }
        else if (isActive && autoPlay && !prefersReducedMotion && video.paused) {
          if (lowDataConnection) setPlayBlocked(true);
          else attemptPlay();
        }
      };
      document.addEventListener("visibilitychange", syncVisibility);
      return () => document.removeEventListener("visibilitychange", syncVisibility);
    }, [isActive, autoPlay, attemptPlay, prefersReducedMotion, lowDataConnection]);

    useEffect(() => () => {
      attemptRef.current++;
      const video = localRef.current;
      video?.pause();
    }, []);

    if (!videoUrl) return posterUrl
      ? <img src={posterUrl} alt="" className={className} loading="lazy" />
      : <div className="grid h-full w-full place-items-center bg-zinc-950 text-xs text-white/60">Video unavailable</div>;

    return (
      <div className="relative h-full w-full overflow-hidden bg-black">
        <video {...rest} ref={attachRef} src={videoUrl} poster={posterUrl || undefined}
          crossOrigin="anonymous" autoPlay={false} muted={currentMuted} playsInline
          preload={lowDataConnection ? "none" : preload ?? (isActive ? "metadata" : "none")} controls={controls} loop={loop}
          controlsList={controlsList}
          onPlay={(event) => { if (sourceRef.current !== videoUrl) { event.currentTarget.pause(); return; } setFailed(false); onPlay?.(event); }}
          onTimeUpdate={(event) => { if (sourceRef.current === videoUrl) onTimeUpdate?.(event); }}
          onClick={(event) => { if (sourceRef.current === videoUrl) onClick?.(event); }}
          onLoadedData={() => { if (sourceRef.current === videoUrl) { setFailed(false); setPlayBlocked(false); setFirstFrameReady(true); } }}
          onError={(event) => {
            if (sourceRef.current !== videoUrl) return;
            attemptRef.current++; event.currentTarget.pause(); setFailed(true);
            onPlaybackError?.(event.currentTarget.currentSrc || videoUrl);
          }}
          onEnded={() => { if (sourceRef.current === videoUrl) { setEnded(true); onEnded?.(); } }}
          className={className} />
        {posterUrl && <NexoraMediaThumbnail src={posterUrl} cacheKey={`media-poster:${posterUrl.split("?")[0]}`} alt="" fallbackLabel="Video poster" className={`pointer-events-none absolute inset-0 z-[1] h-full w-full object-cover transition-opacity duration-150 ${firstFrameReady ? "opacity-0" : "opacity-100"}`} />}

        {failed && <div role="alert" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-white">
          <p className="text-sm font-semibold">This video couldn't be loaded.</p>
          <p className="max-w-xs text-xs text-white/65">Check your connection and try again.</p>
          <button type="button" onClick={() => { setFailed(false); setPlayBlocked(false); const video = localRef.current; if (video) { video.load(); attemptPlay(true); } }} className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black">Try again</button>
        </div>}
        {showPlayBlockedOverlay && playBlocked && !failed && isActive && <button type="button" onClick={() => attemptPlay(true)} className="absolute inset-0 z-10 grid place-items-center bg-black/25 text-white" aria-label="Tap to play video"><span className="rounded-full bg-black/75 px-5 py-3 text-sm font-semibold ring-1 ring-white/30">Tap to play</span></button>}
        {ended && showEndOverlay && <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/65 text-white">
          {onWatchMore && <button type="button" onClick={onWatchMore} className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black"><Play className="h-3.5 w-3.5 fill-current" /> Watch more reels</button>}
          <button type="button" onClick={() => { setEnded(false); const video = localRef.current; if (video) { video.currentTime = 0; attemptPlay(true); } }} className="flex items-center gap-1.5 text-xs font-medium"><RotateCcw className="h-3.5 w-3.5" /> Watch again</button>
        </div>}
        {showMuteButton && <button type="button" onClick={(event) => {
          event.stopPropagation(); const next = !currentMuted;
          if (controlledMuted === undefined) setLocalMuted(next);
          if (localRef.current) localRef.current.muted = next;
          onMutedChange?.(next);
        }} aria-label={currentMuted ? "Unmute video" : "Mute video"} className="absolute bottom-3 right-3 z-30 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white">{currentMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>}
      </div>
    );
  },
);
NexoraVideoPlayer.displayName = "NexoraVideoPlayer";
