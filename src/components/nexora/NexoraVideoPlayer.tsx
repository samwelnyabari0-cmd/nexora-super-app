import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type VideoHTMLAttributes,
} from "react";
import { Play, RotateCcw, Volume2, VolumeX } from "lucide-react";

type NativeVideoProps = Omit<
  VideoHTMLAttributes<HTMLVideoElement>,
  "src" | "poster" | "autoPlay" | "muted" | "playsInline" | "preload" | "onEnded" | "onError"
>;

export type NexoraVideoPlayerProps = NativeVideoProps & {
  videoUrl: string;
  posterUrl?: string | null;
  isActive?: boolean;
  autoPlay?: boolean;
  defaultMuted?: boolean;
  muted?: boolean;
  showMuteButton?: boolean;
  showEndOverlay?: boolean;
  showPlayBlockedOverlay?: boolean;
  onMutedChange?: (muted: boolean) => void;
  onWatchMore?: () => void;
  onEnded?: () => void;
  onPlaybackError?: (failedUrl: string) => void;
  preload?: "none" | "metadata" | "auto";
};

export const NexoraVideoPlayer = forwardRef<HTMLVideoElement, NexoraVideoPlayerProps>(
  function NexoraVideoPlayer({
    videoUrl,
    posterUrl,
    isActive = true,
    autoPlay = true,
    defaultMuted = true,
    muted: controlledMuted,
    showMuteButton = true,
    showEndOverlay = true,
    showPlayBlockedOverlay = true,
    onMutedChange,
    onWatchMore,
    onEnded,
    onPlaybackError,
    preload,
    className = "h-full w-full object-cover",
    controls = true,
    loop = false,
    onPlay,
    onTimeUpdate,
    onClick,
    controlsList,
    ...rest
  }, forwardedRef) {
    const localRef = useRef<HTMLVideoElement | null>(null);
    const [localMuted, setLocalMuted] = useState(defaultMuted);
    const [ended, setEnded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [playBlocked, setPlayBlocked] = useState(false);
    const currentMuted = controlledMuted ?? localMuted;

    const attachRef = (element: HTMLVideoElement | null) => {
      localRef.current = element;
      if (typeof forwardedRef === "function") forwardedRef(element);
      else if (forwardedRef) forwardedRef.current = element;
    };

    const attemptPlay = useCallback(() => {
      const video = localRef.current;
      if (!video) return;
      video.muted = currentMuted;
      void video.play().then(() => setPlayBlocked(false)).catch(() => setPlayBlocked(true));
    }, [currentMuted]);

    useEffect(() => {
      setEnded(false);
      setFailed(false);
      setPlayBlocked(false);
      const video = localRef.current;
      if (video) {
        video.pause();
        video.load();
      }
    }, [videoUrl]);

    useEffect(() => {
      const video = localRef.current;
      if (!video) return;
      if (!isActive) {
        video.pause();
        return;
      }
      if (autoPlay) attemptPlay();
    }, [isActive, autoPlay, attemptPlay, videoUrl]);

    useEffect(() => {
      if (localRef.current) localRef.current.muted = currentMuted;
    }, [currentMuted]);

    useEffect(() => {
      const pauseWhenHidden = () => {
        const video = localRef.current;
        if (document.visibilityState !== "visible") video?.pause();
        else if (isActive && autoPlay && video?.paused) attemptPlay();
      };
      document.addEventListener("visibilitychange", pauseWhenHidden);
      return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
    }, [isActive, autoPlay, attemptPlay]);

    useEffect(() => () => {
      const video = localRef.current;
      video?.pause();
    }, []);

    if (!videoUrl) {
      return posterUrl ? (
        <img src={posterUrl} alt="" className={className} loading="lazy" />
      ) : (
        <div className="grid h-full w-full place-items-center bg-zinc-950 text-xs text-white/60">
          Video unavailable
        </div>
      );
    }

    return (
      <div className="relative h-full w-full overflow-hidden bg-black">
        <video
          {...rest}
          ref={attachRef}
          src={videoUrl}
          poster={posterUrl || undefined}
          autoPlay={false}
          muted={currentMuted}
          playsInline
          preload={preload ?? (isActive ? "metadata" : "none")}
          controls={controls}
          loop={loop}
          controlsList={controlsList}
          onPlay={(event) => { setFailed(false); onPlay?.(event); }}
          onTimeUpdate={onTimeUpdate}
          onClick={onClick}
          onLoadedData={() => { setFailed(false); setPlayBlocked(false); }}
          onError={(event) => {
            setFailed(true);
            onPlaybackError?.(event.currentTarget.currentSrc || videoUrl);
          }}
          onEnded={() => { setEnded(true); onEnded?.(); }}
          className={className}
        />

        {failed && (
          <div role="alert" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-white">
            <p className="text-sm font-semibold">This video couldn't be loaded.</p>
            <p className="max-w-xs text-xs text-white/65">Check your connection and try again.</p>
            <button type="button" onClick={() => { setFailed(false); const video = localRef.current; if (video) { video.load(); attemptPlay(); } }}
              className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black">Try again</button>
          </div>
        )}

        {showPlayBlockedOverlay && playBlocked && !failed && isActive && (
          <button type="button" onClick={attemptPlay} className="absolute inset-0 z-10 grid place-items-center bg-black/25 text-white" aria-label="Tap to play video">
            <span className="rounded-full bg-black/75 px-5 py-3 text-sm font-semibold ring-1 ring-white/30">Tap to play</span>
          </button>
        )}

        {ended && showEndOverlay && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/65 text-white">
            {onWatchMore && (
              <button type="button" onClick={onWatchMore} className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black">
                <Play className="h-3.5 w-3.5 fill-current" /> Watch more reels
              </button>
            )}
            <button type="button" onClick={() => { setEnded(false); const video = localRef.current; if (video) { video.currentTime = 0; attemptPlay(); } }}
              className="flex items-center gap-1.5 text-xs font-medium"><RotateCcw className="h-3.5 w-3.5" /> Watch again</button>
          </div>
        )}

        {showMuteButton && (
          <button type="button" onClick={(event) => {
            event.stopPropagation();
            const next = !currentMuted;
            if (controlledMuted === undefined) setLocalMuted(next);
            if (localRef.current) localRef.current.muted = next;
            onMutedChange?.(next);
          }} aria-label={currentMuted ? "Unmute video" : "Mute video"}
            className="absolute bottom-3 right-3 z-30 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white">
            {currentMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        )}
      </div>
    );
  },
);

NexoraVideoPlayer.displayName = "NexoraVideoPlayer";
