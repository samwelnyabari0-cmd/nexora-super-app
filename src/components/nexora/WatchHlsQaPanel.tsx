import { useEffect, useRef, useState } from "react";
import { isHlsManifestUrl, isWatchHlsQaPreviewHost } from "@/lib/licensed-entertainment";

const APPLE_HLS_SAMPLE = "https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8";

export function WatchHlsQaPanel() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [allowed, setAllowed] = useState(false);
  const [status, setStatus] = useState("Checking preview environment…");
  const [error, setError] = useState("");

  useEffect(() => {
    setAllowed(isWatchHlsQaPreviewHost(window.location.hostname, import.meta.env.VITE_VERCEL_ENV));
  }, []);

  useEffect(() => {
    if (!allowed) return;
    const video = videoRef.current;
    if (!video || !isHlsManifestUrl(APPLE_HLS_SAMPLE)) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;

    const start = async () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = APPLE_HLS_SAMPLE;
        setStatus("Native HLS selected. Press Play to test the sample.");
        return;
      }

      const { default: HlsEngine } = await import("hls.js");
      if (cancelled) return;
      if (!HlsEngine.isSupported()) {
        setStatus("This browser does not support HLS playback.");
        return;
      }

      const hls = new HlsEngine({ enableWorker: true, capLevelToPlayerSize: true });
      destroy = () => hls.destroy();
      hls.on(HlsEngine.Events.MEDIA_ATTACHED, () => {
        if (!cancelled) setStatus("HLS.js attached. Loading Apple sample manifest…");
      });
      hls.on(HlsEngine.Events.MANIFEST_PARSED, () => {
        if (!cancelled) setStatus("Manifest loaded. Press Play to verify video and audio.");
      });
      hls.on(HlsEngine.Events.ERROR, (_event, data) => {
        if (!data.fatal || cancelled) return;
        setError("The sample stream failed to load. Check network access and try again.");
        setStatus("HLS playback failed.");
      });
      hls.attachMedia(video);
      hls.loadSource(APPLE_HLS_SAMPLE);
    };

    void start().catch(() => {
      if (!cancelled) {
        setError("The HLS player could not be initialized in this browser.");
        setStatus("Player initialization failed.");
      }
    });

    return () => {
      cancelled = true;
      destroy?.();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [allowed]);

  if (!allowed) {
    return (
      <section aria-label="HLS test unavailable" className="rounded-2xl border border-amber-500/30 bg-card p-4">
        <h2 className="text-sm font-bold">HLS test is preview-only</h2>
        <p className="mt-1 text-xs text-muted-foreground">This temporary test player is disabled on the production domain.</p>
      </section>
    );
  }

  return (
    <section aria-label="HLS streaming test player" className="space-y-3 rounded-2xl border border-cyan-400/30 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-400">Preview QA · Not a catalogue title</p>
          <h2 className="text-base font-black">HLS Test Player</h2>
        </div>
        <span className="rounded-full border border-cyan-400/30 px-2.5 py-1 text-[10px] font-semibold">Apple Bip Bop sample</span>
      </div>
      <div className="aspect-video overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} controls playsInline preload="none" className="h-full w-full object-contain" aria-label="Apple Bip Bop HLS sample video" />
      </div>
      <p role="status" className="text-xs text-muted-foreground">{status}</p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <p className="text-[11px] leading-relaxed text-muted-foreground">Temporary public sample for player QA only. It is not a Nexora movie, is not stored in the rights-cleared catalogue, and does not grant commercial redistribution rights.</p>
      <a href={APPLE_HLS_SAMPLE} target="_blank" rel="noopener noreferrer" className="inline-flex text-xs font-semibold text-primary underline">Open raw HLS manifest</a>
    </section>
  );
}
