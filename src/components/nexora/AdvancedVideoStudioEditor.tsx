import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Mic,
  Pause,
  Play,
  Scissors,
  Sliders,
  Sparkles,
  Sticker,
  Type,
  Volume2,
  Gauge,
} from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  videoSrc: string;
  onExported: (file: Blob) => void;
  beatSnapEnabled?: boolean;
  onBeatSnapEnabledChange?: (enabled: boolean) => void;
  duckMusicUnderVoiceover?: boolean;
  onDuckMusicUnderVoiceoverChange?: (enabled: boolean) => void;
  canBeatSnap?: boolean;
  canDuckMusic?: boolean;
};

type EditorTab = "trim" | "speed" | "filters" | "audio" | "branding";

const FILTERS: Record<string, (intensity: number) => string> = {
  original: () => "none",
  vivid: (value) => `saturate(${1 + value * 0.8}) contrast(${1 + value * 0.3})`,
  cinema: (value) => `contrast(${1 + value * 0.4}) sepia(${value * 0.35})`,
  mono: (value) => `grayscale(${value}) contrast(${1 + value * 0.2})`,
  soft: (value) => `brightness(${1 + value * 0.15}) contrast(${1 - value * 0.15}) blur(${value * 0.5}px)`,
};

export function snapToBeat(time: number, bpm: number, subdivision = 1): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? Math.min(240, Math.max(40, bpm)) : 120;
  const safeSubdivision = Number.isFinite(subdivision) ? Math.max(1, subdivision) : 1;
  const interval = 60 / safeBpm / safeSubdivision;
  return Math.round(Math.max(0, time) / interval) * interval;
}

function supportedVideoType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export default function AdvancedVideoStudioEditor({ videoSrc, onExported, beatSnapEnabled: sharedBeatSnap, onBeatSnapEnabledChange, duckMusicUnderVoiceover: sharedDuckMusic, onDuckMusicUnderVoiceoverChange, canBeatSnap = true, canDuckMusic = true }: Props) {
  const previewRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micChunksRef = useRef<Blob[]>([]);
  const musicUrlRef = useRef<string | null>(null);
  const voiceUrlRef = useRef<string | null>(null);
  const exportedUrlRef = useRef<string | null>(null);

  const [tab, setTab] = useState<EditorTab>("trim");
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [beatSnapEnabled, setBeatSnapEnabled] = useState(false);
  const [beatBpm, setBeatBpm] = useState(120);
  const [beatSubdivision, setBeatSubdivision] = useState(1);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [mirrorHorizontal, setMirrorHorizontal] = useState(false);
  const [filter, setFilter] = useState("vivid");
  const [intensity, setIntensity] = useState(0.8);
  const [videoVolume, setVideoVolume] = useState(1);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [duckMusicUnderVoiceover, setDuckMusicUnderVoiceover] = useState(true);
  const [musicUrl, setMusicUrl] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [overlayText, setOverlayText] = useState("@yourusername");
  const [position, setPosition] = useState<"top-left" | "top-right" | "bottom-left" | "bottom-right">("bottom-right");
  const [sticker, setSticker] = useState("");
  const [textOverlay, setTextOverlay] = useState({ x: 0.78, y: 0.84, scale: 1 });
  const [stickerOverlay, setStickerOverlay] = useState({ x: 0.5, y: 0.5, scale: 1 });
  const overlayPointers = useRef(new Map<number, { x: number; y: number }>());
  const overlayGesture = useRef<{ kind: "text" | "sticker"; pointerIds: number[]; x: number; y: number; scale: number; distance: number; width: number; height: number; anchorX: number; anchorY: number } | null>(null);
  const beginOverlayGesture = (kind: "text" | "sticker", event: React.PointerEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); const bounds = event.currentTarget.parentElement?.getBoundingClientRect(); if (!bounds) return; overlayPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); const current = kind === "text" ? textOverlay : stickerOverlay; const active = [...overlayPointers.current.entries()].slice(-2); const distance = active.length === 2 ? Math.hypot(active[1][1].x - active[0][1].x, active[1][1].y - active[0][1].y) : 0; overlayGesture.current = { kind, pointerIds: active.map(([id]) => id), x: current.x, y: current.y, scale: current.scale, distance, width: bounds.width, height: bounds.height, anchorX: event.clientX, anchorY: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); };
  const moveOverlayGesture = (event: React.PointerEvent<HTMLElement>) => { const gesture = overlayGesture.current; if (!gesture || !gesture.pointerIds.includes(event.pointerId)) return; overlayPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); const active = gesture.pointerIds.map((id) => overlayPointers.current.get(id)).filter((point): point is { x: number; y: number } => !!point); const setOverlay = gesture.kind === "text" ? setTextOverlay : setStickerOverlay; if (active.length >= 2 && gesture.distance > 0) { const distance = Math.hypot(active[1].x - active[0].x, active[1].y - active[0].y); setOverlay({ x: gesture.x, y: gesture.y, scale: Math.max(0.45, Math.min(3.5, gesture.scale * distance / gesture.distance)) }); } else if (active.length === 1) setOverlay({ x: Math.max(0.04, Math.min(0.96, gesture.x + (event.clientX - gesture.anchorX) / Math.max(1, gesture.width))), y: Math.max(0.04, Math.min(0.96, gesture.y + (event.clientY - gesture.anchorY) / Math.max(1, gesture.height))), scale: gesture.scale }); };
  const endOverlayGesture = (event: React.PointerEvent<HTMLElement>) => { overlayPointers.current.delete(event.pointerId); overlayGesture.current = null; };
  const [exporting, setExporting] = useState(false);
  const [exportedUrl, setExportedUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { if (sharedBeatSnap !== undefined) setBeatSnapEnabled(sharedBeatSnap); }, [sharedBeatSnap]);
  useEffect(() => { if (sharedDuckMusic !== undefined) setDuckMusicUnderVoiceover(sharedDuckMusic); }, [sharedDuckMusic]);

  useEffect(() => {
    const video = previewRef.current;
    if (!video) return;
    const loaded = () => {
      const length = Number.isFinite(video.duration) ? video.duration : 0;
      setDuration(length);
      setStart(0);
      setEnd(length);
    };
    video.addEventListener("loadedmetadata", loaded);
    if (video.readyState >= 1) loaded();
    return () => video.removeEventListener("loadedmetadata", loaded);
  }, [videoSrc]);

  useEffect(() => {
    if (previewRef.current) previewRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed, videoSrc]);

  useEffect(() => () => {
    if (musicUrlRef.current) URL.revokeObjectURL(musicUrlRef.current);
    if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
    if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  function chooseMusic(file?: File) {
    if (!file) return;
    if (musicUrlRef.current) URL.revokeObjectURL(musicUrlRef.current);
    const nextUrl = URL.createObjectURL(file);
    musicUrlRef.current = nextUrl;
    setMusicUrl(nextUrl);
    setError("");
  }

  async function startVoiceRecording() {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Voice recording is not supported in this browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      micChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data.size) micChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(micChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
        const nextUrl = URL.createObjectURL(blob);
        voiceUrlRef.current = nextUrl;
        setVoiceUrl(nextUrl);
        stream.getTracks().forEach((track) => track.stop());
        micStreamRef.current = null;
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Microphone access was unavailable.");
    }
  }

  function stopVoiceRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecordingVoice(false);
  }

  async function exportVideo() {
    const mimeType = supportedVideoType();
    if (!mimeType) {
      setError("This browser cannot export video. Please use the latest Chrome browser on Android or desktop.");
      return;
    }
    if (!Number.isFinite(end) || end <= start || end - start < 0.25) {
      setError("Choose a valid trim range of at least 0.25 seconds.");
      return;
    }

    setExporting(true);
    setError("");
    let audioContext: AudioContext | null = null;
    let canvasStream: MediaStream | null = null;
    let outputStream: MediaStream | null = null;
    let renderVideo: HTMLVideoElement | null = null;
    let musicAudio: HTMLAudioElement | null = null;
    let musicGainNode: GainNode | null = null;
    let voiceAudio: HTMLAudioElement | null = null;
    let animationFrame = 0;
    let videoFrameCallbackId: number | null = null;
    let requestCanvasFrame: (() => void) | null = null;
    let frameSyncedVideo: (HTMLVideoElement & { requestVideoFrameCallback?: (callback: () => void) => number; cancelVideoFrameCallback?: (id: number) => void }) | null = null;
    let recorder: MediaRecorder | null = null;

    try {
      const canvas = document.createElement("canvas");
      renderVideo = document.createElement("video");
      frameSyncedVideo = renderVideo as HTMLVideoElement & {
        requestVideoFrameCallback?: (callback: () => void) => number;
        cancelVideoFrameCallback?: (id: number) => void;
      };
      renderVideo.src = videoSrc;
      renderVideo.preload = "auto";
      renderVideo.playsInline = true;
      renderVideo.muted = false;
      renderVideo.playbackRate = playbackSpeed;

      await new Promise<void>((resolve, reject) => {
        if (!renderVideo) return reject(new Error("Video could not be opened."));
        renderVideo.onloadedmetadata = () => resolve();
        renderVideo.onerror = () => reject(new Error("The selected video could not be decoded."));
        renderVideo.load();
      });

      const sourceWidth = renderVideo.videoWidth || 1280;
      const sourceHeight = renderVideo.videoHeight || 720;
      const maxPixels = 1920 * 1080;
      const scale = Math.min(
        1,
        1920 / sourceWidth,
        1920 / sourceHeight,
        Math.sqrt(maxPixels / (sourceWidth * sourceHeight)),
      );
      canvas.width = Math.max(2, Math.floor(sourceWidth * scale));
      canvas.height = Math.max(2, Math.floor(sourceHeight * scale));
      const context = canvas.getContext("2d");
      if (!context || typeof canvas.captureStream !== "function") {
        throw new Error("Canvas video export is not supported by this browser.");
      }

      audioContext = new AudioContext();
      const mix = audioContext.createMediaStreamDestination();
      const videoSource = audioContext.createMediaElementSource(renderVideo);
      const originalGain = audioContext.createGain();
      originalGain.gain.value = videoVolume;
      videoSource.connect(originalGain);
      originalGain.connect(mix);

      if (musicUrl) {
        musicAudio = new Audio(musicUrl);
        musicAudio.loop = true;
        const musicSource = audioContext.createMediaElementSource(musicAudio);
        musicGainNode = audioContext.createGain();
        musicGainNode.gain.value = musicVolume;
        musicSource.connect(musicGainNode);
        musicGainNode.connect(mix);
      }

      if (voiceUrl) {
        voiceAudio = new Audio(voiceUrl);
        const voiceSource = audioContext.createMediaElementSource(voiceAudio);
        voiceSource.connect(mix);
        const restoreMusic = () => {
          if (!musicGainNode || !audioContext || !duckMusicUnderVoiceover) return;
          musicGainNode.gain.cancelScheduledValues(audioContext.currentTime);
          musicGainNode.gain.setTargetAtTime(musicVolume, audioContext.currentTime, 0.12);
        };
        voiceAudio.addEventListener("play", () => {
          if (!musicGainNode || !audioContext || !duckMusicUnderVoiceover) return;
          musicGainNode.gain.cancelScheduledValues(audioContext.currentTime);
          musicGainNode.gain.setTargetAtTime(musicVolume * 0.2, audioContext.currentTime, 0.08);
        });
        voiceAudio.addEventListener("pause", restoreMusic);
        voiceAudio.addEventListener("ended", restoreMusic);
      }

      const supportsManualCanvasFrames = typeof CanvasCaptureMediaStreamTrack !== "undefined" && "requestFrame" in CanvasCaptureMediaStreamTrack.prototype;
      canvasStream = canvas.captureStream(supportsManualCanvasFrames ? 0 : 30);
      const canvasVideoTrack = canvasStream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
      requestCanvasFrame = canvasVideoTrack?.requestFrame ? () => canvasVideoTrack.requestFrame?.() : null;
      outputStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...mix.stream.getAudioTracks(),
      ]);
      recorder = new MediaRecorder(outputStream, { mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };

      const stopped = new Promise<void>((resolve, reject) => {
        if (!recorder) return reject(new Error("Video recorder could not start."));
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("Video export failed while recording."));
      });

      const drawFrame = () => {
        if (!context || !renderVideo) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.filter = FILTERS[filter]?.(intensity) ?? "none";
        context.save();
        if (mirrorHorizontal) {
          context.translate(canvas.width, 0);
          context.scale(-1, 1);
        }
        context.drawImage(renderVideo, 0, 0, canvas.width, canvas.height);
        context.restore();
        context.filter = "none";

        if (overlayText.trim()) {
          const padding = Math.max(18, Math.round(canvas.width * 0.025));
          const fontSize = Math.max(18, Math.round(canvas.width * 0.035)) * textOverlay.scale;
          context.font = `bold ${fontSize}px Arial, sans-serif`;
          context.textBaseline = "middle";
          const textWidth = context.measureText(overlayText).width;
          const left = textOverlay.x * canvas.width - textWidth / 2;
          const top = textOverlay.y * canvas.height - fontSize / 2;
          context.fillStyle = "rgba(0,0,0,0.58)";
          context.fillRect(left - padding / 2, top - padding / 2, textWidth + padding, fontSize + padding);
          context.fillStyle = "#ffffff";
          context.textAlign = "center"; context.fillText(overlayText, textOverlay.x * canvas.width, textOverlay.y * canvas.height); context.textAlign = "start";
        }
        if (sticker) {
          context.font = `${Math.round(canvas.width * 0.09) * stickerOverlay.scale}px sans-serif`;
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(sticker, stickerOverlay.x * canvas.width, stickerOverlay.y * canvas.height);
          context.textAlign = "start";
        }
        requestCanvasFrame?.();
        if (renderVideo.currentTime >= end || renderVideo.ended) {
          if (recorder?.state === "recording") recorder.stop();
          renderVideo.pause();
          musicAudio?.pause();
          voiceAudio?.pause();
          cancelAnimationFrame(animationFrame);
          if (videoFrameCallbackId !== null) frameSyncedVideo?.cancelVideoFrameCallback?.(videoFrameCallbackId);
          return;
        }
        if (frameSyncedVideo?.requestVideoFrameCallback) {
          videoFrameCallbackId = frameSyncedVideo.requestVideoFrameCallback(drawFrame);
        } else {
          animationFrame = requestAnimationFrame(drawFrame);
        }
      };

      await new Promise<void>((resolve) => {
        if (!renderVideo || start <= 0.01) return resolve();
        renderVideo.addEventListener("seeked", () => resolve(), { once: true });
        renderVideo.currentTime = start;
      });
      await audioContext.resume();
      recorder.start(250);
      await renderVideo.play();
      if (musicAudio) await musicAudio.play().catch(() => undefined);
      if (voiceAudio) await voiceAudio.play().catch(() => undefined);
      drawFrame();
      await stopped;

      const output = new Blob(chunks, { type: recorder.mimeType || mimeType });
      if (!output.size) throw new Error("The exported video was empty. Please try again.");
      const nextUrl = URL.createObjectURL(output);
      setExportedUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        exportedUrlRef.current = nextUrl;
        return nextUrl;
      });
      onExported(output);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export this video.");
    } finally {
      if (recorder?.state === "recording") recorder.stop();
      cancelAnimationFrame(animationFrame);
      if (videoFrameCallbackId !== null) frameSyncedVideo?.cancelVideoFrameCallback?.(videoFrameCallbackId);
      renderVideo?.pause();
      musicAudio?.pause();
      voiceAudio?.pause();
      outputStream?.getTracks().forEach((track) => track.stop());
      canvasStream?.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== "closed") await audioContext.close().catch(() => undefined);
      setExporting(false);
    }
  }

  const previewFilter = FILTERS[filter]?.(intensity) ?? "none";

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold"><Sparkles className="h-4 w-4 text-primary" /> Advanced video editor</h2>
          <p className="text-xs text-muted-foreground">Edits are rendered into a new downloadable video.</p>
        </div>
        <span className="rounded-full border px-2 py-1 text-[10px] font-semibold">STUDIO</span>
      </div>

      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={previewRef} src={videoSrc} controls playsInline className="max-h-[55dvh] w-full object-contain" style={{ filter: previewFilter, transform: mirrorHorizontal ? "scaleX(-1)" : undefined }} />
        {overlayText.trim() && <span role="slider" aria-label="Move and scale branding text" onPointerDown={(event) => beginOverlayGesture("text", event)} onPointerMove={moveOverlayGesture} onPointerUp={endOverlayGesture} onPointerCancel={endOverlayGesture} className="absolute z-10 cursor-move select-none rounded bg-black/60 px-2 py-1 text-xs font-bold text-white ring-1 ring-white/30" style={{ left: (textOverlay.x * 100) + "%", top: (textOverlay.y * 100) + "%", transform: "translate(-50%, -50%) scale(" + textOverlay.scale + ")", touchAction: "none" }}>{overlayText}</span>}
        {sticker && <span role="slider" aria-label="Move and scale sticker" onPointerDown={(event) => beginOverlayGesture("sticker", event)} onPointerMove={moveOverlayGesture} onPointerUp={endOverlayGesture} onPointerCancel={endOverlayGesture} className="absolute z-10 cursor-move select-none text-5xl" style={{ left: (stickerOverlay.x * 100) + "%", top: (stickerOverlay.y * 100) + "%", transform: "translate(-50%, -50%) scale(" + stickerOverlay.scale + ")", touchAction: "none" }}>{sticker}</span>}
      </div>

      <div className="grid grid-cols-5 gap-1 rounded-xl bg-muted p-1">
        {([
          ["trim", "Trim", Scissors],
          ["speed", "Speed", Gauge],
          ["filters", "Filters", Sliders],
          ["audio", "Audio", Volume2],
          ["branding", "Brand", Type],
        ] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-lg px-1 py-2 text-xs font-semibold ${tab === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
            <Icon className="mx-auto mb-1 h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {tab === "trim" && (
        <div className="space-y-3 rounded-xl bg-muted/40 p-3">
          <div className="flex justify-between text-xs"><span>Start: {start.toFixed(2)}s</span><span>End: {end.toFixed(2)}s</span></div>
          <div className="rounded-lg border border-primary/20 bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold"><input aria-label="Snap trim to beat grid" type="checkbox" checked={beatSnapEnabled} disabled={!canBeatSnap} onChange={(event) => { setBeatSnapEnabled(event.target.checked); onBeatSnapEnabledChange?.(event.target.checked); }} /> Snap to beat grid{!canBeatSnap && " · Pro"}</label>
              <span className="text-[10px] text-muted-foreground">{(60 / beatBpm / beatSubdivision).toFixed(3)}s grid</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-[10px]">Tempo (BPM)<input aria-label="Beat grid BPM" type="number" min="40" max="240" value={beatBpm} onChange={(event) => setBeatBpm(Math.min(240, Math.max(40, Number(event.target.value) || 120)))} className="mt-1 w-full rounded-md border bg-background p-2 text-xs" /></label>
              <label className="text-[10px]">Grid division<select aria-label="Beat grid division" value={String(beatSubdivision)} onChange={(event) => setBeatSubdivision(Number(event.target.value))} className="mt-1 w-full rounded-md border bg-background p-2 text-xs"><option value="1">1/1 · Beat</option><option value="2">1/2 · Eighth</option><option value="4">1/4 · Sixteenth</option></select></label>
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">Trim handles align to the selected tempo grid when snapping is enabled.</p>
          </div>
          <label className="block text-xs">Trim start
            <input aria-label="Trim start" type="range" min="0" max={Math.max(0, end - 0.25)} step="0.1" value={start} onChange={(event) => { const value = Number(event.target.value); setStart(beatSnapEnabled ? snapToBeat(value, beatBpm, beatSubdivision) : value); }} className="mt-2 w-full accent-primary" />
          </label>
          <label className="block text-xs">Trim end
            <input aria-label="Trim end" type="range" min={Math.min(duration, start + 0.25)} max={Math.max(duration, 0.25)} step="0.1" value={Math.min(end, Math.max(duration, 0.25))} onChange={(event) => { const value = Number(event.target.value); setEnd(beatSnapEnabled ? snapToBeat(value, beatBpm, beatSubdivision) : value); }} className="mt-2 w-full accent-primary" />
          </label>
          <p className="text-xs text-muted-foreground">Selected length: {Math.max(0, end - start).toFixed(1)} seconds</p>
        </div>
      )}

      {tab === "speed" && (
        <div className="space-y-3 rounded-xl bg-muted/40 p-3">
          <label className="block text-xs">Playback speed · {playbackSpeed.toFixed(2)}×
            <select aria-label="Playback speed" value={String(playbackSpeed)} onChange={(event) => setPlaybackSpeed(Number(event.target.value))} className="mt-2 w-full rounded-lg border bg-background p-2">
              <option value="0.5">0.5× · Slow motion</option>
              <option value="0.75">0.75× · Smooth slow</option>
              <option value="1">1× · Normal</option>
              <option value="1.25">1.25× · Fast</option>
              <option value="1.5">1.5× · Faster</option>
              <option value="2">2× · Double speed</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input aria-label="Mirror horizontally" type="checkbox" checked={mirrorHorizontal} onChange={(event) => setMirrorHorizontal(event.target.checked)} />
            Mirror horizontally
          </label>
          <p className="text-xs text-muted-foreground">Speed and mirror settings are applied to the exported clip, not just the preview.</p>
        </div>
      )}

      {tab === "filters" && (
        <div className="space-y-3 rounded-xl bg-muted/40 p-3">
          <div className="flex flex-wrap gap-2">
            {Object.keys(FILTERS).map((name) => <Button key={name} type="button" size="sm" variant={filter === name ? "default" : "outline"} className="capitalize" onClick={() => setFilter(name)}>{name}</Button>)}
          </div>
          <label className="block text-xs">Filter intensity: {Math.round(intensity * 100)}%
            <input aria-label="Filter intensity" type="range" min="0" max="100" value={Math.round(intensity * 100)} onChange={(event) => setIntensity(Number(event.target.value) / 100)} className="mt-2 w-full accent-primary" />
          </label>
        </div>
      )}

      {tab === "audio" && (
        <div className="space-y-4 rounded-xl bg-muted/40 p-3">
          <label className="block text-xs">Original audio: {Math.round(videoVolume * 100)}%
            <input aria-label="Original audio volume" type="range" min="0" max="100" value={Math.round(videoVolume * 100)} onChange={(event) => setVideoVolume(Number(event.target.value) / 100)} className="mt-2 w-full accent-primary" />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input aria-label="Duck music under voiceover" type="checkbox" checked={duckMusicUnderVoiceover} disabled={!canDuckMusic} onChange={(event) => { setDuckMusicUnderVoiceover(event.target.checked); onDuckMusicUnderVoiceoverChange?.(event.target.checked); }} />
            Duck music under voiceover{!canDuckMusic && " · Pro"}
          </label>
          <p className="text-[11px] text-muted-foreground">Music fades to 20% while the voiceover plays, then smoothly returns to its selected level.</p>
          <label className="block text-xs">Background music volume: {Math.round(musicVolume * 100)}%
            <input aria-label="Background music volume" type="range" min="0" max="100" value={Math.round(musicVolume * 100)} onChange={(event) => setMusicVolume(Number(event.target.value) / 100)} className="mt-2 w-full accent-primary" />
          </label>
          <label className="block cursor-pointer rounded-lg border bg-background p-3 text-center text-xs font-semibold">
            Choose background music
            <input type="file" accept="audio/*" className="sr-only" onChange={(event) => chooseMusic(event.target.files?.[0])} />
          </label>
          {musicUrl && <p className="text-xs text-muted-foreground">Background music selected.</p>}
          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <span className="flex items-center gap-2 text-xs"><Mic className="h-4 w-4" /> Voiceover</span>
            <Button type="button" size="sm" variant={recordingVoice ? "destructive" : "outline"} onClick={() => recordingVoice ? stopVoiceRecording() : void startVoiceRecording()}>
              {recordingVoice ? <><Pause className="mr-1 h-3 w-3" /> Stop recording</> : <><Play className="mr-1 h-3 w-3" /> Record voice</>}
            </Button>
          </div>
          {voiceUrl && <audio controls src={voiceUrl} className="w-full" />}
        </div>
      )}

      {tab === "branding" && (
        <div className="space-y-3 rounded-xl bg-muted/40 p-3">
          <label className="block text-xs">Text or watermark
            <input aria-label="Branding text" value={overlayText} onChange={(event) => setOverlayText(event.target.value)} maxLength={80} className="mt-2 w-full rounded-lg border bg-background p-2 text-sm" placeholder="@yourusername" />
          </label>
          <label className="block text-xs">Text position
            <select aria-label="Branding position" value={position} onChange={(event) => { const next = event.target.value as typeof position; setPosition(next); setTextOverlay((current) => ({ ...current, x: next.endsWith("left") ? 0.22 : 0.78, y: next.startsWith("top") ? 0.16 : 0.84 })); }} className="mt-2 w-full rounded-lg border bg-background p-2">
              <option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
            </select>
          </label>
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs"><Sticker className="h-4 w-4" /> Sticker</p>
            <div className="flex flex-wrap gap-2">{["🔥", "❤️", "😂", "⭐", "🚀", "👏", "✨"].map((item) => <button key={item} type="button" aria-label={`Sticker ${item}`} aria-pressed={sticker === item} onClick={() => setSticker(sticker === item ? "" : item)} className={`rounded-lg p-2 text-xl ${sticker === item ? "bg-primary/20 ring-1 ring-primary" : "bg-background"}`}>{item}</button>)}</div>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {exporting && <p role="status" className="text-xs text-muted-foreground">Rendering your video in real time. Keep this page open until export finishes.</p>}
      <Button type="button" className="w-full" disabled={exporting || !duration} onClick={() => void exportVideo()}>
        <CheckCircle2 className="mr-2 h-4 w-4" />{exporting ? "Exporting video…" : "Export edited video"}
      </Button>
      {exportedUrl && (
        <a href={exportedUrl} download="nexora-edited-video.webm" className="flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold text-primary">
          <Download className="h-4 w-4" /> Download edited video
        </a>
      )}
      <p className="text-[11px] text-muted-foreground">Exports as WebM. The original upload stays available until you choose to publish the edited copy.</p>
    </section>
  );
}
