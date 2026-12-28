import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeft,
  AudioLines,
  Check,
  Download,
  Film,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Save,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { readClipDuration, renderReelsTimeline, type ReelsTimelineClip } from "@/lib/reels-editor-timeline";
import { aiTask, aiTranscribe } from "@/lib/ai.functions";
import { chooseReelsSubjectDetection, getReelsSubjectCrop } from "@/lib/reels-subject-tracking";
import {
  getReelsAudioSchedule,
  getReelsExportDimensions,
  getReelsFrameOpacity,
  getReelsPreviewOpacity,
  getReelsCropAt,
  getReelsFinalFrameTime,
  type ReelsCropKeyframe,
  getReelsMimeType,
  getReelsRatioValue,
  getReelsVideoFilter,
  type ReelsAudioTiming,
  type ReelsEffectPreset,
  type ReelsRatio,
  type ReelsTransition,
} from "@/lib/reels-editor-media";

type AudioTrack = ReelsAudioTiming & {
  id: string;
  name: string;
  buffer: AudioBuffer;
};

type MotionKeyframe = { time: number; scale: number; x: number; y: number; rotation: number; opacity: number };
type CaptionSegment = { start: number; end: number; text: string };
type CaptionFont = "sans" | "serif" | "rounded" | "mono" | "condensed";
const captionFontFamilies: Record<CaptionFont, string> = { sans: "Arial, sans-serif", serif: "Georgia, serif", rounded: "Trebuchet MS, sans-serif", mono: "ui-monospace, monospace", condensed: "Impact, sans-serif" };

type ExportFile = {
  blob: Blob;
  mimeType: string;
  extension: "mp4" | "webm";
  fileName: string;
};

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<{
    createWritable: () => Promise<{
      write: (file: File) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
};

const ratios: ReelsRatio[] = ["9:16", "4:5", "1:1", "16:9", "3:4", "4:3", "2:3", "source"];
const effectPresets: Array<{ id: ReelsEffectPreset; label: string }> = [
  { id: "none", label: "Original" },
  { id: "cinematic", label: "Cinematic" },
  { id: "vivid", label: "Vivid" },
  { id: "mono", label: "Mono" },
  { id: "warm", label: "Warm" },
];
const transitions: Array<{ id: ReelsTransition; label: string }> = [
  { id: "none", label: "Cut" },
  { id: "fade", label: "Fade" },
  { id: "flash", label: "Flash" },
];
let portraitMattingPipeline: Promise<(input: HTMLCanvasElement) => Promise<Array<{ toBlob: () => Promise<Blob> }>>> | null = null;

async function createPortraitCutout(input: HTMLCanvasElement): Promise<Blob> {
  const { pipeline } = await import("@huggingface/transformers");
  if (!portraitMattingPipeline) {
    portraitMattingPipeline = pipeline("background-removal", "Xenova/modnet") as unknown as NonNullable<typeof portraitMattingPipeline>;
  }
  const segmenter = await portraitMattingPipeline;
  const output = await segmenter(input);
  if (!output[0]) throw new Error("The portrait model did not return a cutout.");
  return output[0].toBlob();
}

const getMotionAt = (time: number, keyframes: MotionKeyframe[], fallback: Omit<MotionKeyframe, "time">) => {
  if (!keyframes.length) return fallback;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return sorted[0];
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1];
  const rightIndex = sorted.findIndex((frame) => frame.time >= time);
  const left = sorted[rightIndex - 1];
  const right = sorted[rightIndex];
  const progress = (time - left.time) / Math.max(0.001, right.time - left.time);
  const mix = (a: number, b: number) => a + (b - a) * progress;
  return { time, scale: mix(left.scale, right.scale), x: mix(left.x, right.x), y: mix(left.y, right.y), rotation: mix(left.rotation, right.rotation), opacity: mix(left.opacity, right.opacity) };
};

const formatTime = (value: number) => {
  if (!Number.isFinite(value)) return "0:00";
  const seconds = Math.max(0, Math.floor(value));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
const makeId = () =>
  globalThis.crypto?.randomUUID?.() ?? "audio-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);

function waitForSeek(video: HTMLVideoElement, target: number): Promise<void> {
  if (Math.abs(video.currentTime - target) < 0.005 && !video.seeking) return Promise.resolve();
  return new Promise((resolve) => {
    let timer = 0;
    const finish = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", finish);
      resolve();
    };
    video.addEventListener("seeked", finish, { once: true });
    timer = window.setTimeout(finish, 1200);
  });
}


async function captureVideoAudio(
  video: HTMLVideoElement,
  from: number,
  to: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<Blob> {
  const mediaVideo = video as HTMLVideoElement & {
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
  };
  const capture = mediaVideo.captureStream ?? mediaVideo.mozCaptureStream;
  if (!capture) throw new Error("This browser cannot extract audio from the preview. Try Chrome on Android or desktop.");
  if (typeof MediaRecorder === "undefined") throw new Error("Audio capture is not supported by this browser.");
  const sourceStream = capture.call(video);
  const audioTracks = sourceStream.getAudioTracks();
  if (!audioTracks.length) {
    sourceStream.getTracks().forEach((track) => track.stop());
    throw new Error("No audio track was found in this video.");
  }
  const audioStream = new MediaStream(audioTracks);
  const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];

  return new Promise<Blob>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("ended", stopRecorder);
      signal.removeEventListener("abort", abortRecording);
      sourceStream.getTracks().forEach((track) => track.stop());
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) { reject(error); return; }
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
      if (!blob.size) reject(new Error("The video did not produce an audio recording."));
      else resolve(blob);
    };
    const stopRecorder = () => {
      if (recorder.state !== "inactive") recorder.stop();
    };
    const onTimeUpdate = () => {
      const ratio = Math.max(0, Math.min(1, (video.currentTime - from) / Math.max(0.1, to - from)));
      onProgress(8 + ratio * 48);
      if (video.currentTime >= to - 0.04) {
        video.pause();
        stopRecorder();
      }
    };
    const abortRecording = () => {
      video.pause();
      if (recorder.state === "inactive") finish(new DOMException("AI processing cancelled.", "AbortError"));
      else stopRecorder();
    };

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      if (signal.aborted) finish(new DOMException("AI processing cancelled.", "AbortError"));
      else finish();
    }, { once: true });
    recorder.addEventListener("error", () => finish(new Error("The browser could not capture the video audio.")), { once: true });
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("ended", stopRecorder, { once: true });
    signal.addEventListener("abort", abortRecording, { once: true });
    if (signal.aborted) { abortRecording(); return; }

    recorder.start(300);
    video.currentTime = from;
    void waitForSeek(video, from).then(() => {
      if (!signal.aborted) return video.play();
      return undefined;
    }).catch((error: unknown) => {
      stopRecorder();
      finish(error instanceof Error ? error : new Error("Could not start audio capture."));
    });
  });
}

export default function ReelsEditorWorkspace() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);
  const replaceClipFileRef = useRef<HTMLInputElement>(null);
  const audioFilesRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const animationFrameRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const videoAudioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const videoMonitorGainRef = useRef<GainNode | null>(null);
  const trackSourcesRef = useRef<Array<{ source: AudioBufferSourceNode; gain: GainNode; nodes: AudioNode[] }>>([]);
  const audioTracksRef = useRef<AudioTrack[]>([]);
  const exportMaxEdgeRef = useRef(720);
  const cancelExportRef = useRef<(() => void) | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const draggingCaptionRef = useRef(false);

  const [fileName, setFileName] = useState("");
  const [activeTab, setActiveTab] = useState<"clips" | "trim" | "adjust" | "caption" | "speed" | "kit" | "motion" | "fx" | "audio" | "ai">("clips");
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [timelineClips, setTimelineClips] = useState<ReelsTimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState("");
  const [timelineRendering, setTimelineRendering] = useState(false);
  const [timelinePct, setTimelinePct] = useState(0);
  const [safeZone, setSafeZone] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [caption, setCaption] = useState("");
  const [captionSegments, setCaptionSegments] = useState<CaptionSegment[]>([]);
  const [captionPos, setCaptionPos] = useState({ x: 50, y: 86 });
  const [ratio, setRatio] = useState<ReelsRatio>("9:16");
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [cropZoom, setCropZoom] = useState(100);
  const [cropKeyframes, setCropKeyframes] = useState<ReelsCropKeyframe[]>([]);
  const [fontSize, setFontSize] = useState(28);
  const [captionColor, setCaptionColor] = useState("#ffffff");
  const [captionFont, setCaptionFont] = useState<CaptionFont>("sans");
  const [captionBackground, setCaptionBackground] = useState(true);
  const [bold, setBold] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [voiceEnhanced, setVoiceEnhanced] = useState(false);
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [audioLoading, setAudioLoading] = useState(false);
  const [effectPreset, setEffectPreset] = useState<ReelsEffectPreset>("none");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [blur, setBlur] = useState(0);
  const [transition, setTransition] = useState<ReelsTransition>("fade");
  const [transitionDuration, setTransitionDuration] = useState(0.6);
  const [motionScale, setMotionScale] = useState(100);
  const [motionX, setMotionX] = useState(0);
  const [motionY, setMotionY] = useState(0);
  const [motionRotation, setMotionRotation] = useState(0);
  const [motionOpacity, setMotionOpacity] = useState(100);
  const [motionKeyframes, setMotionKeyframes] = useState<MotionKeyframe[]>([]);
  const [vignette, setVignette] = useState(0);
  const [fade, setFade] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [readyExport, setReadyExport] = useState<ExportFile | null>(null);
  const [notice, setNotice] = useState("");
  const [aiPlan, setAiPlan] = useState("");
  const [aiRecommendedKit, setAiRecommendedKit] = useState<"clean" | "editorial" | "punchy">("clean");
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStage, setAiStage] = useState("");
  const [aiProgress, setAiProgress] = useState(0);
  const [aiConsentAction, setAiConsentAction] = useState<"captions" | "translate" | "edit" | null>(null);
  const [aiConsentChecked, setAiConsentChecked] = useState(false);
  const [aiLanguage, setAiLanguage] = useState("Swahili");
  const [portraitCutoutBusy, setPortraitCutoutBusy] = useState(false);
  const [videoCutoutBusy, setVideoCutoutBusy] = useState(false);
  const [subjectTrackingBusy, setSubjectTrackingBusy] = useState(false);
  const [subjectTrackingProgress, setSubjectTrackingProgress] = useState(0);
  const subjectTrackingWorkerRef = useRef<Worker | null>(null);
  const subjectTrackingRejectRef = useRef<((error: Error) => void) | null>(null);
  const [videoCutoutBackground, setVideoCutoutBackground] = useState<string>("");
  const [videoCutoutBackgroundName, setVideoCutoutBackgroundName] = useState("");
  const videoCutoutBackgroundRef = useRef<HTMLImageElement | null>(null);
  const videoCutoutBackgroundVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoCutoutWorkerRef = useRef<Worker | null>(null);
  const videoCutoutFrameRejectRef = useRef<((error: Error) => void) | null>(null);
  const videoCutoutBackgroundUrlRef = useRef<string | null>(null);
  const videoCutoutBackgroundInputRef = useRef<HTMLInputElement | null>(null);
  const [videoCutoutProgress, setVideoCutoutProgress] = useState(0);
  const [videoCutoutQuality, setVideoCutoutQuality] = useState<"draft" | "standard" | "high">(() => {
    if (typeof navigator === "undefined") return "draft";
    const device = navigator as Navigator & { deviceMemory?: number };
    return (device.deviceMemory ?? 4) <= 4 || (navigator.hardwareConcurrency ?? 4) <= 4 ? "draft" : "standard";
  });
  const videoCutoutAbortRef = useRef<AbortController | null>(null);
  const [greenScreenEnabled, setGreenScreenEnabled] = useState(false);
  const [greenScreenKeyColor, setGreenScreenKeyColor] = useState("#00ff00");
  const [greenScreenThreshold, setGreenScreenThreshold] = useState(48);
  const [greenScreenSoftness, setGreenScreenSoftness] = useState(36);
  const cutoutRunRef = useRef(0);

  const aspect = getReelsRatioValue(
    ratio,
    videoRef.current?.videoWidth ?? 9,
    videoRef.current?.videoHeight ?? 16,
  );
  const filter = effectPreset === "none" && brightness === 100 && contrast === 100 && saturation === 100 && blur === 0
    ? "none"
    : getReelsVideoFilter(effectPreset, { brightness, contrast, saturation, blur });
  const previewOpacity = getReelsPreviewOpacity(playhead, start, end, transition, transitionDuration, playing);
  const previewMotion = getMotionAt(playhead, motionKeyframes, { scale: motionScale, x: motionX, y: motionY, rotation: motionRotation, opacity: motionOpacity });
  const previewCrop = getReelsCropAt(playhead, cropKeyframes, { x: cropX, y: cropY, zoom: cropZoom });
  const activeCaptionSegment = captionSegments.find((segment) => playhead >= segment.start && playhead < segment.end);
  const displayedCaption = activeCaptionSegment?.text ?? (captionSegments.length ? "" : caption);
  const updateDisplayedCaption = (value: string) => {
    if (captionSegments.length) setCaptionSegments((segments) => segments.map((segment) => playhead >= segment.start && playhead < segment.end ? { ...segment, text: value } : segment));
    else setCaption(value);
    setReadyExport(null);
  };

  const setMessage = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 3200);
  }, []);

  const getAudioContext = useCallback(() => {
    if (audioContextRef.current) return audioContextRef.current;
    const browserWindow = window as WebkitWindow;
    const Context = window.AudioContext || browserWindow.webkitAudioContext;
    if (!Context) return null;
    audioContextRef.current = new Context();
    return audioContextRef.current;
  }, []);

  const stopTrackAudio = useCallback(() => {
    const active = trackSourcesRef.current;
    trackSourcesRef.current = [];
    active.forEach(({ source, nodes }) => {
      try {
        source.onended = null;
        source.stop();
      } catch {
        // A source that has already ended does not need another stop call.
      }
      for (const node of nodes) {
        try { node.disconnect(); } catch { /* A released audio node is harmless. */ }
      }
    });
  }, []);

  const startTrackAudio = useCallback(
    async (timelineStart: number, timelineEnd: number, destination?: AudioNode) => {
      stopTrackAudio();
      if (!audioTracksRef.current.length) return;
      const context = getAudioContext();
      if (!context) throw new Error("This browser cannot mix imported audio tracks.");
      await context.resume();

      audioTracksRef.current.forEach((track) => {
        const schedule = getReelsAudioSchedule(track, timelineStart, timelineEnd);
        if (!schedule || schedule.gain <= 0) return;
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = track.buffer;
        const nodes: AudioNode[] = [source, gain];
        if (voiceEnhanced) {
          const highPass = context.createBiquadFilter();
          highPass.type = "highpass";
          highPass.frequency.value = 85;
          const compressor = context.createDynamicsCompressor();
          compressor.threshold.value = -26;
          compressor.knee.value = 20;
          compressor.ratio.value = 3;
          compressor.attack.value = 0.004;
          compressor.release.value = 0.22;
          source.connect(highPass);
          highPass.connect(compressor);
          compressor.connect(gain);
          nodes.splice(1, 0, highPass, compressor);
        } else {
          source.connect(gain);
        }
        gain.connect(destination ?? context.destination);

        source.playbackRate.value = speed;
        const when = context.currentTime + schedule.startDelay / speed;
        gain.gain.setValueAtTime(schedule.initialGain, when);
        if (schedule.fadeInDuration > 0) {
          gain.gain.linearRampToValueAtTime(schedule.gain, when + schedule.fadeInDuration / speed);
        }
        if (schedule.fadeOutDuration > 0) {
          const fadeOutAt = when + schedule.fadeOutStart / speed;
          if (schedule.fadeOutStart > 0) gain.gain.setValueAtTime(schedule.gain, fadeOutAt);
          gain.gain.linearRampToValueAtTime(0, fadeOutAt + schedule.fadeOutDuration / speed);
        }

        source.onended = () => {
          nodes.forEach((node) => {
            try { node.disconnect(); } catch { /* Nodes may already be released. */ }
          });
          trackSourcesRef.current = trackSourcesRef.current.filter((item) => item.source !== source);
        };
        trackSourcesRef.current.push({ source, gain, nodes });
        source.start(when, schedule.bufferOffset, schedule.duration);
      });
    },
    [getAudioContext, speed, stopTrackAudio, voiceEnhanced],
  );

  const loadVideo = (file?: File) => {
    if (!file || !file.type.startsWith("video/")) return;
    const video = videoRef.current;
    if (!video) return;
    stopTrackAudio();
    video.pause();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setFileName(file.name);
    setStart(0);
    setEnd(0);
    setPlayhead(0);
    setDuration(0);
    setCropX(50);
    setCropY(50);
    setCropZoom(100);
    setCropKeyframes([]);
    audioTracksRef.current = [];
    setAudioTracks([]);
    setReadyExport(null);
    video.src = url;
    video.load();
  };

  const applyTimeline = async (nextClips: ReelsTimelineClip[], preferredId?: string) => {
    if (exporting || timelineRendering) return;
    setTimelineClips(nextClips);
    setSelectedClipId((current) => preferredId && nextClips.some((clip) => clip.id === preferredId) ? preferredId : nextClips.some((clip) => clip.id === current) ? current : (nextClips[0]?.id ?? ""));
    setTimelineRendering(true);
    setTimelinePct(0);
    try {
      if (!nextClips.length) {
        const video = videoRef.current;
        if (video) {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
        setFileName("");
        stopTrackAudio();
        audioTracksRef.current = [];
        setAudioTracks([]);
        setDuration(0);
        setStart(0);
        setEnd(0);
        setPlayhead(0);
        setPlaying(false);
        setReadyExport(null);
        setMessage("Timeline is empty. Add a clip to continue.");
        return;
      }
      if (nextClips.length > 1) {
        // Show the first selected clip immediately while the combined preview is prepared.
        // This avoids leaving the stage blank for the full real-time merge duration.
        loadVideo(nextClips[0].file);
        setFileName(nextClips[0].name + " · preparing timeline");
      }
      const source = nextClips.length === 1
        ? nextClips[0].file
        : await renderReelsTimeline(nextClips, setTimelinePct);
      if (nextClips.length > 1) loadVideo(source);
      else loadVideo(source);
      setFileName(nextClips.length === 1 ? nextClips[0].name : nextClips.length + " clips · merged timeline");
      setActiveTab("clips");
      setMessage(nextClips.length === 1 ? "Clip loaded into the timeline." : nextClips.length + " clips merged into one editable video.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not rebuild the multi-clip timeline. Your existing edit remains available.");
    } finally {
      setTimelineRendering(false);
    }
  };

  const importTimelineFiles = async (files: FileList | null, replaceSelected = false) => {
    if (!files?.length || timelineRendering || exporting) return;
    const selected = Array.from(files).filter((file) => file.type.startsWith("video/"));
    if (!selected.length) {
      setMessage("Choose video files to add to the timeline.");
      return;
    }
    try {
      for (const file of selected) {
        if (file.size > 750 * 1024 * 1024) {
          throw new Error(file.name + " exceeds the 750 MB per-clip import limit.");
        }
      }
      // Read metadata concurrently instead of waiting for each file in sequence.
      const additions = await Promise.all(selected.map(async (file) => {
        const clipDuration = await readClipDuration(file);
        return { id: makeId(), name: file.name, file, start: 0, end: clipDuration, duration: clipDuration };
      }));
      const currentIndex = timelineClips.findIndex((clip) => clip.id === selectedClipId);
      const next = [...timelineClips];
      if (replaceSelected && currentIndex >= 0 && additions.length === 1) next.splice(currentIndex, 1, additions[0]);
      else next.push(...additions);
      await applyTimeline(next);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read the selected video files.");
    }
  };

  const deleteSelectedContent = () => {
    if (timelineClips.length) {
      const index = timelineClips.findIndex((clip) => clip.id === selectedClipId);
      const removeIndex = index >= 0 ? index : timelineClips.length - 1;
      void applyTimeline(timelineClips.filter((_, clipIndex) => clipIndex !== removeIndex));
      return;
    }
    const video = videoRef.current;
    if (!video || !objectUrlRef.current) return;
    video.pause();
    stopTrackAudio();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    setFileName("");
    setTimelineClips([]);
    setSelectedClipId("");
    setDuration(0);
    setStart(0);
    setEnd(0);
    setPlayhead(0);
    setPlaying(false);
    setCaption("");
    setCaptionSegments([]);
    setAudioTracks([]);
    audioTracksRef.current = [];
    setReadyExport(null);
    setExportPct(0);
    setMessage("Selected video removed from this edit.");
  };

  const splitSelectedClip = () => {
    const index = timelineClips.findIndex((clip) => clip.id === selectedClipId);
    if (index < 0) return;
    const clip = timelineClips[index];
    const before = timelineClips.slice(0, index).reduce((sum, item) => sum + item.end - item.start, 0);
    const localTime = playhead - before;
    const splitAt = clip.start + localTime;
    if (splitAt < clip.start + 0.15 || splitAt > clip.end - 0.15) {
      setMessage("Move the playhead inside the selected clip before splitting.");
      return;
    }
    const left = { ...clip, id: makeId(), name: clip.name + " · A", end: splitAt };
    const right = { ...clip, id: makeId(), name: clip.name + " · B", start: splitAt };
    const next = [...timelineClips];
    next.splice(index, 1, left, right);
    void applyTimeline(next, right.id);
  };

  const selectTimelineClip = (id: string) => {
    setSelectedClipId(id);
    const index = timelineClips.findIndex((clip) => clip.id === id);
    if (index < 0) return;
    const offset = timelineClips.slice(0, index).reduce((sum, clip) => sum + clip.end - clip.start, 0);
    seek(offset);
  };

  const moveSelectedClip = (direction: -1 | 1) => {
    const index = timelineClips.findIndex((clip) => clip.id === selectedClipId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= timelineClips.length) return;
    const next = [...timelineClips];
    const [clip] = next.splice(index, 1);
    next.splice(nextIndex, 0, clip);
    void applyTimeline(next, clip.id);
  };

  const updateSelectedClipRange = (patch: Partial<Pick<ReelsTimelineClip, "start" | "end">>) => {
    const next = timelineClips.map((clip) => {
      if (clip.id !== selectedClipId) return clip;
      const startValue = patch.start ?? clip.start;
      const endValue = patch.end ?? clip.end;
      return { ...clip, start: Math.max(0, Math.min(startValue, endValue - 0.15)), end: Math.min(clip.duration, Math.max(endValue, startValue + 0.15)) };
    });
    setTimelineClips(next);
    setReadyExport(null);
  };

  const commitSelectedClipRange = () => {
    if (timelineClips.length) void applyTimeline(timelineClips);
  };

  const onMetadata = () => {
    const video = videoRef.current;
    const metadataDuration = video?.duration ?? 0;
    if (!Number.isFinite(metadataDuration) || metadataDuration <= 0) {
      setMessage("This video has no readable duration.");
      return;
    }
    setDuration(metadataDuration);
    setEnd(metadataDuration);
    setPlayhead(0);
  };

  const onTime = () => {
    const video = videoRef.current;
    if (!video) return;
    const finalFrameTime = getReelsFinalFrameTime(start, end, 30);
    if (playing && video.currentTime >= finalFrameTime) {
      video.pause();
      video.currentTime = finalFrameTime;
      setPlayhead(end);
      return;
    }
    setPlayhead(Math.min(end, video.currentTime));
  };

  const seek = (time: number) => {
    const video = videoRef.current;
    if (!video) return;
    const finalFrameTime = Math.max(start, end - 1 / 30);
    const target = Math.max(start, Math.min(finalFrameTime, time));
    video.currentTime = target;
    setPlayhead(target);
    setReadyExport(null);
    if (!video.paused) {
      void startTrackAudio(target, end).catch((error: unknown) =>
        setMessage(error instanceof Error ? error.message : "Could not restart audio layers."),
      );
    }
  };

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video || !duration || exporting) return;
    if (video.paused) {
      if (video.currentTime < start || video.currentTime >= end || playhead >= end - 1 / 30) {
        video.currentTime = start;
        setPlayhead(start);
      }
      try {
        if (audioTracks.length) await startTrackAudio(video.currentTime, end);
        video.playbackRate = speed;
        await video.play();
      } catch (error) {
        stopTrackAudio();
        setMessage(error instanceof Error ? error.message : "Playback could not start. Tap play again.");
      }
    } else {
      video.pause();
    }
  };

  const drawFrameAt = useCallback(
    (time: number, maxEdge = 720) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || !video.videoWidth || !video.videoHeight) return;
      const dimensions = getReelsExportDimensions(aspect, maxEdge);
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext("2d");
      if (!context) return;

      const width = canvas.width;
      const height = canvas.height;
      const opacity = getReelsFrameOpacity(time, start, end, transition, transitionDuration);
      if (greenScreenEnabled) {
        context.clearRect(0, 0, width, height);
      } else {
        context.fillStyle = transition === "flash" ? "#ffffff" : "#000000";
        context.fillRect(0, 0, width, height);
      }

      const sourceAspect = video.videoWidth / video.videoHeight;
      const crop = getReelsCropAt(time, cropKeyframes, { x: cropX, y: cropY, zoom: cropZoom });
      let sw = video.videoWidth;
      let sh = video.videoHeight;
      if (sourceAspect > aspect) {
        sw = sh * aspect;
      } else {
        sh = sw / aspect;
      }
      const cropScale = Math.max(1, crop.zoom / 100);
      sw = Math.max(1, sw / cropScale);
      sh = Math.max(1, sh / cropScale);
      const sx = (video.videoWidth - sw) * (crop.x / 100);
      const sy = (video.videoHeight - sh) * (crop.y / 100);

      context.save();
      context.globalAlpha = opacity * (getMotionAt(time, motionKeyframes, { scale: motionScale, x: motionX, y: motionY, rotation: motionRotation, opacity: motionOpacity }).opacity / 100);
      context.filter = filter;
      const motion = getMotionAt(time, motionKeyframes, { scale: motionScale, x: motionX, y: motionY, rotation: motionRotation, opacity: motionOpacity });
      context.translate(width / 2 + (motion.x * width) / 100, height / 2 + (motion.y * height) / 100);
      context.rotate((motion.rotation * Math.PI) / 180);
      context.scale(motion.scale / 100, motion.scale / 100);
      context.drawImage(video, sx, sy, sw, sh, -width / 2, -height / 2, width, height);
      context.restore();
      if (greenScreenEnabled) {
        const frame = context.getImageData(0, 0, width, height);
        const pixels = frame.data;
        const softness = Math.max(1, greenScreenSoftness);
        // Parse the selected colour once per frame, not once per pixel.
        const keyRed = Number.parseInt(greenScreenKeyColor.slice(1, 3), 16);
        const keyGreen = Number.parseInt(greenScreenKeyColor.slice(3, 5), 16);
        const keyBlue = Number.parseInt(greenScreenKeyColor.slice(5, 7), 16);
        const tolerance = Math.max(0, greenScreenThreshold);
        const inverseSoftness = 1 / softness;
        const keyMean = (keyRed + keyGreen + keyBlue) / 3;
        const keyChromaRed = keyRed - keyMean;
        const keyChromaGreen = keyGreen - keyMean;
        const keyChromaBlue = keyBlue - keyMean;
        for (let pixel = 0; pixel < pixels.length; pixel += 4) {
          const sourceAlpha = pixels[pixel + 3];
          if (sourceAlpha === 0) continue;
          const red = pixels[pixel];
          const green = pixels[pixel + 1];
          const blue = pixels[pixel + 2];
          const redDelta = red - keyRed;
          const greenDelta = green - keyGreen;
          const blueDelta = blue - keyBlue;
          const colorDistance = Math.hypot(redDelta, greenDelta, blueDelta);
          const alpha = Math.max(0, Math.min(1, (colorDistance - tolerance) * inverseSoftness));
          pixels[pixel + 3] = Math.round(sourceAlpha * alpha);

          // Reduce key-colour spill only on semi-transparent edge pixels.
          // This keeps the subject's opaque colours intact while making keyed edges
          // look less green/blue against a replacement background.
          if (alpha > 0 && alpha < 1) {
            const spill = (1 - alpha) * 0.65;
            pixels[pixel] = Math.max(0, Math.min(255, Math.round(red - keyChromaRed * spill)));
            pixels[pixel + 1] = Math.max(0, Math.min(255, Math.round(green - keyChromaGreen * spill)));
            pixels[pixel + 2] = Math.max(0, Math.min(255, Math.round(blue - keyChromaBlue * spill)));
          }
        }
        context.putImageData(frame, 0, 0);
      }
      if (!greenScreenEnabled && vignette > 0) {
        const gradient = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.18, width / 2, height / 2, Math.max(width, height) * 0.72);
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(1, "rgba(0,0,0," + (vignette / 100 * 0.82) + ")");
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
      }
      if (!greenScreenEnabled && fade > 0) {
        context.fillStyle = "rgba(255,255,255," + (fade / 100 * 0.35) + ")";
        context.fillRect(0, 0, width, height);
      }

      const activeCaption = captionSegments.find((segment) => time >= segment.start && time < segment.end)?.text ?? (captionSegments.length ? "" : caption);
      if (!activeCaption.trim()) return;
      const scaledFont = fontSize * (width / 360);
      const maxTextWidth = width * 0.86;
      context.save();
      context.globalAlpha = opacity;
      context.font = (bold ? "700 " : "500 ") + scaledFont + "px " + captionFontFamilies[captionFont];
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = captionColor;
      context.strokeStyle = "rgba(0,0,0,.78)";
      context.lineWidth = Math.max(2, scaledFont * 0.12);
      context.lineJoin = "round";
      context.shadowColor = "rgba(0,0,0,.72)";
      context.shadowBlur = scaledFont * 0.24;
      const words = activeCaption.replace(/\s+/g, " ").trim().split(" ");
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const candidate = line ? line + " " + word : word;
        if (line && context.measureText(candidate).width > maxTextWidth) { lines.push(line); line = word; }
        else line = candidate;
      }
      if (line) lines.push(line);
      const visibleLines = lines.slice(0, 2);
      const lineHeight = scaledFont * 1.18;
      const centerY = (height * captionPos.y) / 100;
      const blockHeight = visibleLines.length * lineHeight;
      const textWidth = Math.min(maxTextWidth, Math.max(...visibleLines.map((item) => context.measureText(item).width), 0));
      if (captionBackground) {
        context.shadowBlur = 0;
        context.fillStyle = "rgba(0,0,0,.58)";
        context.fillRect((width * captionPos.x) / 100 - textWidth / 2 - scaledFont * 0.42, centerY - blockHeight / 2 - scaledFont * 0.2, textWidth + scaledFont * 0.84, blockHeight + scaledFont * 0.4);
        context.fillStyle = captionColor;
      }
      visibleLines.forEach((textLine, index) => {
        const y = centerY - blockHeight / 2 + lineHeight * (index + 0.5);
        context.strokeText(textLine, (width * captionPos.x) / 100, y, maxTextWidth);
        context.fillText(textLine, (width * captionPos.x) / 100, y, maxTextWidth);
      });
      context.restore();
    },
    [
      aspect,
      bold,
      brightness,
      caption,
      captionSegments,
      captionColor,
      captionFont,
      captionBackground,
      captionPos,
      contrast,
      end,
      filter,
      fontSize,
      saturation,
      start,
      transition,
      transitionDuration,
      motionKeyframes,
      motionScale,
      motionX,
      motionY,
      motionRotation,
      motionOpacity,
      cropX,
      cropY,
      cropZoom,
      cropKeyframes,
      vignette,
      fade,
      greenScreenEnabled,
      greenScreenKeyColor,
      greenScreenThreshold,
      greenScreenSoftness,
    ],
  );

  useEffect(() => {
    drawFrameAt(playhead, exporting ? exportMaxEdgeRef.current : 720);
  }, [drawFrameAt, exporting, playhead]);

  useEffect(() => {
    if (videoRef.current && !videoAudioSourceRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
    } else if (videoRef.current && videoAudioSourceRef.current) {
      videoRef.current.volume = 1;
      videoRef.current.muted = false;
    }
    if (videoMonitorGainRef.current) {
      videoMonitorGainRef.current.gain.value = muted ? 0 : volume;
    }
  }, [muted, volume]);

  useEffect(
    () => () => {
      stopTrackAudio();
      cancelAnimationFrame(animationFrameRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      recorderRef.current?.state === "recording" && recorderRef.current.stop();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      audioContextRef.current?.close().catch(() => undefined);
    },
    [stopTrackAudio],
  );

  const addAudioFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const remaining = Math.max(0, 4 - audioTracks.length);
    if (!remaining) {
      setMessage("A Reel can have up to four audio layers.");
      return;
    }
    const selected = Array.from(files).slice(0, remaining);
    setAudioLoading(true);
    setReadyExport(null);
    try {
      const context = getAudioContext();
      if (!context) throw new Error("Audio layers need Web Audio support in this browser.");
      await context.resume();
      const addedTracks: AudioTrack[] = [];
      for (const file of selected) {
        if (!file.type.startsWith("audio/")) continue;
        if (file.size > 100 * 1024 * 1024) {
          setMessage(file.name + " is larger than the 100 MB audio-layer limit.");
          continue;
        }
        const buffer = await context.decodeAudioData(await file.arrayBuffer());
        addedTracks.push({
          id: makeId(),
          name: file.name,
          buffer,
          offset: 0,
          trimStart: 0,
          trimEnd: buffer.duration,
          gain: 1,
          fadeIn: 0,
          fadeOut: 0,
          muted: false,
        });
      }
      const nextTracks = [...audioTracksRef.current, ...addedTracks].slice(0, 4);
      audioTracksRef.current = nextTracks;
      setAudioTracks(nextTracks);
      setMessage(selected.length === 1 ? "Audio layer added." : selected.length + " audio files added.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not decode the selected audio.");
    } finally {
      setAudioLoading(false);
    }
  };

  const removeAudioTrack = (id: string) => {
    const nextTracks = audioTracksRef.current.filter((track) => track.id !== id);
    audioTracksRef.current = nextTracks;
    setAudioTracks(nextTracks);
    stopTrackAudio();
    setReadyExport(null);
  };

  const updateAudioTrack = (id: string, patch: Partial<ReelsAudioTiming>) => {
    const nextTracks = audioTracksRef.current.map((track) => (track.id === id ? { ...track, ...patch } : track));
    audioTracksRef.current = nextTracks;
    setAudioTracks(nextTracks);
    setReadyExport(null);
    if (!videoRef.current?.paused) {
      const video = videoRef.current;
      if (video) void startTrackAudio(video.currentTime, end).catch(() => undefined);
    }
  };

  const moveCaption = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingCaptionRef.current || !stageRef.current) return;
    const bounds = stageRef.current.getBoundingClientRect();
    setCaptionPos({
      x: Math.max(6, Math.min(94, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(8, Math.min(92, ((event.clientY - bounds.top) / bounds.height) * 100)),
    });
    setReadyExport(null);
  };

  const onStartChange = (value: number) => {
    const next = Math.max(0, Math.min(value, Math.max(0, end - 0.2)));
    setStart(next);
    if (playhead < next) seek(next);
    setReadyExport(null);
  };

  const onEndChange = (value: number) => {
    const next = Math.max(start + 0.2, Math.min(value, duration));
    setEnd(next);
    if (playhead > next) seek(next);
    setReadyExport(null);
  };

  const restoreVideoAfterExport = async (video: HTMLVideoElement, previousTime: number) => {
    video.pause();
    const restoredTime = Math.max(0, Math.min(getReelsFinalFrameTime(0, duration, 30), previousTime));
    try {
      video.currentTime = restoredTime;
      await waitForSeek(video, restoredTime);
    } catch {
      // The preview remains usable if a browser declines a seek after recording.
    }
    video.playbackRate = speed;
    setPlayhead(restoredTime);
  };

  const beginExport = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !duration || exporting) return;
    if (end - start < 0.2) {
      setMessage("Choose a trim range of at least 0.2 seconds.");
      return;
    }
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setMessage("This browser cannot record the edited canvas. Try the latest Chrome or Safari.");
      return;
    }
    const mimeType = getReelsMimeType((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setMessage("This browser has no compatible MP4 or WebM encoder.");
      return;
    }

    const mobile = window.matchMedia("(max-width: 700px)").matches;
    const maxEdge = mobile ? 540 : 720;
    exportMaxEdgeRef.current = maxEdge;
    const frameRate = 24;
    const previousTime = video.currentTime;
    let canvasStream: MediaStream | null = null;
    let fallbackVideoStream: MediaStream | null = null;
    let audioDestination: MediaStreamAudioDestinationNode | null = null;
    let exportVideoGain: GainNode | null = null;
    let exportRecorder: MediaRecorder | null = null;
    let outputStream: MediaStream | null = null;
    let aborted = false;
    let completed = false;
    const chunks: Blob[] = [];
    setExporting(true);
    setExportPct(0);
    setReadyExport(null);
    stopTrackAudio();

    const cleanup = () => {
      cancelAnimationFrame(animationFrameRef.current);
      stopTrackAudio();
      canvasStream?.getTracks().forEach((track) => track.stop());
      exportMaxEdgeRef.current = 720;
      fallbackVideoStream?.getTracks().forEach((track) => track.stop());
      outputStream?.getTracks().forEach((track) => track.stop());
      if (exportVideoGain) {
        try {
          exportVideoGain.disconnect();
        } catch {
          // It may already be disconnected.
        }
      }
    };

    cancelExportRef.current = () => {
      aborted = true;
      video.pause();
      if (exportRecorder?.state === "recording") {
        exportRecorder.stop();
      } else {
        cleanup();
        cancelExportRef.current = null;
        recorderRef.current = null;
        void restoreVideoAfterExport(video, previousTime);
        setExporting(false);
      }
    };

    try {
      drawFrameAt(start, maxEdge);
      canvasStream = canvas.captureStream(frameRate);
      if (!canvasStream.getVideoTracks().length) {
        throw new Error("The browser did not provide a canvas video track.");
      }

      let audioTracksForExport: MediaStreamTrack[] = [];
      const context = getAudioContext();
      if (context) {
        await context.resume();
        audioDestination = context.createMediaStreamDestination();
        if (!videoAudioSourceRef.current) {
          videoAudioSourceRef.current = context.createMediaElementSource(video);
          video.volume = 1;
          video.muted = false;
          const monitorGain = context.createGain();
          monitorGain.gain.value = muted ? 0 : volume;
          videoAudioSourceRef.current.connect(monitorGain);
          monitorGain.connect(context.destination);
          videoMonitorGainRef.current = monitorGain;
        }
        exportVideoGain = context.createGain();
        exportVideoGain.gain.value = muted ? 0 : volume;
        videoAudioSourceRef.current.connect(exportVideoGain);
        exportVideoGain.connect(audioDestination);
        audioTracksForExport = audioDestination.stream.getAudioTracks();
      } else if (audioTracks.length) {
        throw new Error("This browser cannot mix your imported audio layers.");
      }

      if (!audioTracksForExport.length) {
        const sourceVideo = video as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };
        const capture = sourceVideo.captureStream?.() ?? sourceVideo.mozCaptureStream?.();
        if (capture) {
          fallbackVideoStream = capture;
          audioTracksForExport = capture.getAudioTracks();
        }
      }

      outputStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioTracksForExport,
      ]);
      exportRecorder = new MediaRecorder(outputStream, {
        mimeType,
        videoBitsPerSecond: mobile ? 2_500_000 : 4_500_000,
        audioBitsPerSecond: 160_000,
      });
      recorderRef.current = exportRecorder;

      const extension: "mp4" | "webm" = mimeType.includes("mp4") ? "mp4" : "webm";
      const fileName = "nexora-reel-" + Date.now() + "." + extension;
      exportRecorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      exportRecorder.onerror = () => {
        if (completed) return;
        aborted = true;
        cleanup();
        cancelExportRef.current = null;
        recorderRef.current = null;
        setExporting(false);
        setMessage("The browser stopped recording unexpectedly. Your edits are preserved.");
        void restoreVideoAfterExport(video, previousTime);
      };
      exportRecorder.onstop = () => {
        cleanup();
        cancelExportRef.current = null;
        recorderRef.current = null;
        setExporting(false);
        if (aborted) {
          void restoreVideoAfterExport(video, previousTime);
          return;
        }
        const blob = new Blob(chunks, { type: mimeType });
        if (!blob.size) {
          void restoreVideoAfterExport(video, previousTime);
          setMessage("No video data was produced. Your edit is still here.");
          return;
        }
        completed = true;
        setReadyExport({ blob, mimeType, extension, fileName });
        setExportPct(100);
        const downloadUrl = URL.createObjectURL(blob);
        const downloadLink = document.createElement("a");
        downloadLink.href = downloadUrl;
        downloadLink.download = fileName;
        downloadLink.rel = "noopener";
        downloadLink.style.display = "none";
        document.body.appendChild(downloadLink);
        downloadLink.click();
        downloadLink.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
        setMessage("Export complete — your Reel was automatically sent to device downloads. You can save it again if needed.");
        void restoreVideoAfterExport(video, previousTime);
      };

      video.pause();
      video.playbackRate = speed;
      video.currentTime = start;
      await waitForSeek(video, start);
      if (aborted) {
        cleanup();
        void restoreVideoAfterExport(video, previousTime);
        setExporting(false);
        cancelExportRef.current = null;
        recorderRef.current = null;
        return;
      }
      drawFrameAt(start, maxEdge);
      if (audioDestination) await startTrackAudio(start, end, audioDestination);
      if (aborted) {
        cleanup();
        void restoreVideoAfterExport(video, previousTime);
        setExporting(false);
        cancelExportRef.current = null;
        return;
      }
      exportRecorder.start(1000);
      await video.play();
      const finalFrameTime = getReelsFinalFrameTime(start, end, frameRate);
      let finishing = false;
      const tick = () => {
        if (finishing) return;
        drawFrameAt(Math.min(video.currentTime, finalFrameTime), maxEdge);
        const progress = Math.max(0, Math.min(100, ((video.currentTime - start) / (end - start)) * 100));
        setExportPct(progress);
        if (video.currentTime >= finalFrameTime || video.ended) {
          finishing = true;
          cancelAnimationFrame(animationFrameRef.current);
          video.pause();
          video.currentTime = finalFrameTime;
          void waitForSeek(video, finalFrameTime).finally(() => {
            if (aborted) return;
            drawFrameAt(finalFrameTime, maxEdge);
            setExportPct(100);
            if (exportRecorder?.state === "recording") exportRecorder.stop();
          });
          return;
        }
        animationFrameRef.current = requestAnimationFrame(tick);
      };
      animationFrameRef.current = requestAnimationFrame(tick);
    } catch (error) {
      if (aborted) {
        if (exportRecorder?.state === "recording") {
          exportRecorder.stop();
        } else {
          cleanup();
          void restoreVideoAfterExport(video, previousTime);
          setExporting(false);
          cancelExportRef.current = null;
          recorderRef.current = null;
        }
        return;
      }
      aborted = true;
      if (exportRecorder?.state === "recording") {
        exportRecorder.stop();
      } else {
        cleanup();
        void restoreVideoAfterExport(video, previousTime);
        setExporting(false);
        cancelExportRef.current = null;
        recorderRef.current = null;
      }
      setMessage(error instanceof Error ? error.message : "Could not start the export. Your edit is preserved.");
    }
  };

  const cancelExport = () => cancelExportRef.current?.();

  const saveDraft = () => {
    try {
      localStorage.setItem("nexora_reels_editor_draft", JSON.stringify({
        version: 3, fileName, start, end, ratio, speed, caption, captionSegments, captionPos, fontSize, captionColor, captionFont, captionBackground, bold,
        muted, volume, effectPreset, brightness, contrast, saturation, blur, transition, transitionDuration,
        motionScale, motionX, motionY, motionRotation, motionOpacity, motionKeyframes,
        cropX, cropY, cropZoom, cropKeyframes, vignette, fade,
        greenScreenEnabled, greenScreenKeyColor, greenScreenThreshold, greenScreenSoftness,
        savedAt: new Date().toISOString(),
      }));
      setMessage("Edit settings saved on this device. Re-import the source video to resume.");
    } catch {
      setMessage("Could not save this draft on the device.");
    }
  };


  const requestCloudAi = (action: "captions" | "translate" | "edit") => {
    if (aiBusy) return;
    if ((action === "captions" || action === "edit") && !duration) { setMessage("Import a video before running this AI tool."); return; }
    if (action === "translate" && !caption.trim()) { setMessage("Add or generate a caption before translating it."); return; }
    setAiConsentAction(action);
    setAiConsentChecked(false);
  };

  const runAutoCaptions = async (signal: AbortSignal) => {
    const video = videoRef.current;
    if (!video || !duration) throw new Error("Import a video before generating captions.");
    const originalTime = video.currentTime;
    const originalRate = video.playbackRate;
    const wasPlaying = !video.paused;
    video.pause();
    try {
      setAiStage("Extracting audio locally…");
      setAiProgress(5);
      const audio = await captureVideoAudio(video, start, end || duration, signal, setAiProgress);
      if (signal.aborted) throw new DOMException("AI processing cancelled.", "AbortError");
      setAiStage("Transcribing audio securely with Groq…");
      setAiProgress(68);
      const form = new FormData();
      form.append("file", new File([audio], "nexora-audio.webm", { type: audio.type || "audio/webm" }));
      form.append("includeSummary", "false");
      const result = await aiTranscribe({ data: form, signal });
      if (signal.aborted) throw new DOMException("AI processing cancelled.", "AbortError");
      if (result.error) throw new Error(result.error);
      if (!result.transcript.trim()) throw new Error("No speech was detected in this video.");
      const providerSegments = Array.isArray(result.segments) ? result.segments.filter((segment) => typeof segment.start === "number" && typeof segment.end === "number" && typeof segment.text === "string" && segment.text.trim()).map((segment) => ({ start: Math.max(0, segment.start), end: Math.max(segment.start + 0.18, segment.end), text: segment.text.trim() })) : [];
      const transcriptWords = result.transcript.trim().split(/\\s+/);
      const fallbackGroups: string[] = [];
      let fallbackLine = "";
      for (const word of transcriptWords) {
        const candidate = fallbackLine ? fallbackLine + " " + word : word;
        if (fallbackLine && (candidate.length > 42 || fallbackLine.split(" ").length >= 7)) { fallbackGroups.push(fallbackLine); fallbackLine = word; }
        else fallbackLine = candidate;
      }
      if (fallbackLine) fallbackGroups.push(fallbackLine);
      const clipSpan = Math.max(0.25, (end || duration) - start);
      const fallbackSegments = fallbackGroups.map((text, index) => {
        const wordsBefore = fallbackGroups.slice(0, index).reduce((total, group) => total + group.split(" ").length, 0);
        const wordsInGroup = text.split(" ").length;
        return { start: clipSpan * wordsBefore / transcriptWords.length, end: clipSpan * (wordsBefore + wordsInGroup) / transcriptWords.length, text };
      });
      const sourceSegments = providerSegments.length ? providerSegments : fallbackSegments;
      const timedSegments = sourceSegments.flatMap((segment) => {
        const words = segment.text.split(/\\s+/);
        const groups: string[] = [];
        let current = "";
        for (const word of words) {
          const candidate = current ? current + " " + word : word;
          if (current && (candidate.length > 42 || current.split(" ").length >= 7)) { groups.push(current); current = word; }
          else current = candidate;
        }
        if (current) groups.push(current);
        const totalWords = Math.max(1, words.length);
        let elapsedWords = 0;
        const span = Math.max(0.18, segment.end - segment.start);
        return groups.map((text) => {
          const count = text.split(" ").length;
          const timed = { start: start + segment.start + span * elapsedWords / totalWords, end: start + segment.start + span * (elapsedWords + count) / totalWords, text };
          elapsedWords += count;
          return timed;
        });
      });
      setCaption(result.transcript);
      setCaptionSegments(timedSegments);
      setCaptionPos((position) => ({ ...position, x: 50, y: 86 }));
      setReadyExport(null);
      setAiPlan("AUTO CAPTIONS · " + timedSegments.length + " timed phrases\nCaptions appear one phrase at a time near the bottom of the video. Edit their shared style in Caption.");
      setAiProgress(100);
      setMessage("Auto captions generated. Review and edit the caption before publishing.");
    } finally {
      video.pause();
      video.playbackRate = originalRate;
      video.currentTime = originalTime;
      await waitForSeek(video, originalTime);
      if (wasPlaying && !signal.aborted) void video.play().catch(() => undefined);
    }
  };

  const runAiEditPlan = async (signal: AbortSignal) => {
    const metadata = {
      clips: timelineClips.map((clip) => ({ name: clip.name.slice(0, 100), durationSeconds: Number((clip.end - clip.start).toFixed(2)) })),
      totalDurationSeconds: Number(duration.toFixed(2)),
      aspectRatio: ratio,
      audioLayerCount: audioTracks.length,
      hasCaption: Boolean(caption.trim()),
    };
    setAiStage("Building an edit plan from project metadata…");
    setAiProgress(28);
    const result = await aiTask({ data: { task: "edit", text: JSON.stringify(metadata) }, signal });
    if (signal.aborted) throw new DOMException("AI processing cancelled.", "AbortError");
    if (result.error) throw new Error(result.error);
    const jsonText = result.text.match(/\{[\s\S]*\}/)?.[0];
    if (!jsonText) throw new Error("The AI editor returned an invalid plan.");
    const plan = JSON.parse(jsonText) as { effect?: string; brightness?: number; contrast?: number; saturation?: number; scale?: number; rotation?: number; motion?: string; caption?: string; rationale?: string };
    const effectMap: Record<string, ReelsEffectPreset> = { none: "none", mono: "mono", sepia: "warm", blur: "cinematic", vivid: "vivid" };
    if (plan.effect && effectMap[plan.effect]) {
      setEffectPreset(effectMap[plan.effect]);
      setAiRecommendedKit(plan.effect === "vivid" ? "punchy" : plan.effect === "cinematic" || plan.effect === "sepia" ? "editorial" : "clean");
    }
    if (typeof plan.brightness === "number") setBrightness(Math.round(Math.max(0.7, Math.min(1.3, plan.brightness)) * 100));
    if (typeof plan.contrast === "number") setContrast(Math.round(Math.max(0.7, Math.min(1.4, plan.contrast)) * 100));
    if (typeof plan.saturation === "number") setSaturation(Math.round(Math.max(0.6, Math.min(1.5, plan.saturation)) * 100));
    if (typeof plan.scale === "number") setMotionScale(Math.round(Math.max(0.9, Math.min(1.35, plan.scale)) * 100));
    if (typeof plan.rotation === "number") setMotionRotation(Math.round(Math.max(-8, Math.min(8, plan.rotation))));
    if (plan.motion === "zoom-in" || plan.motion === "zoom-out" || plan.motion === "rotate") {
      const baseScale = typeof plan.scale === "number" ? Math.max(90, Math.min(135, plan.scale * 100)) : 100;
      const finalScale = plan.motion === "zoom-out" ? Math.min(135, baseScale + 8) : plan.motion === "zoom-in" ? Math.max(90, baseScale - 8) : baseScale;
      setMotionKeyframes([
        { time: start, scale: plan.motion === "zoom-out" ? finalScale : 100, x: 0, y: 0, rotation: 0, opacity: 100 },
        { time: Math.max(start + 0.1, end || duration), scale: plan.motion === "zoom-out" ? 100 : finalScale, x: 0, y: -2, rotation: plan.motion === "rotate" ? Math.max(-8, Math.min(8, plan.rotation ?? 2)) : 0, opacity: 100 },
      ]);
    }
    if (typeof plan.caption === "string" && plan.caption.trim()) { setCaption(plan.caption.trim().slice(0, 180)); setCaptionSegments([]); }
    setAiPlan("AI EDIT PLAN · " + (plan.rationale || "Recommended settings applied from project metadata.") + "\nNo media frames or audio were sent for this edit plan.");
    setReadyExport(null);
    setAiProgress(100);
    setMessage("AI edit plan applied. Review the look and motion before export.");
  };

  const runTranslation = async (signal: AbortSignal) => {
    if (!caption.trim()) throw new Error("Add or generate a caption before translating it.");
    setAiStage("Translating caption into " + aiLanguage + "…");
    setAiProgress(25);
    const result = await aiTask({ data: { task: "translate", text: caption, language: aiLanguage }, signal });
    if (signal.aborted) throw new DOMException("AI processing cancelled.", "AbortError");
    if (result.error) throw new Error(result.error);
    if (!result.text.trim()) throw new Error("The translation service returned no text.");
    setCaption(result.text);
    setCaptionSegments([]);
    setReadyExport(null);
    setAiPlan("DUAL-LANGUAGE · " + aiLanguage + "\nTranslation completed by Groq. Review the result before publishing.");
    setAiProgress(100);
    setMessage("Caption translated into " + aiLanguage + ".");
  };

  const confirmCloudAiConsent = async () => {
    const action = aiConsentAction;
    if (!action || !aiConsentChecked || aiBusy) return;
    setAiConsentAction(null);
    setAiConsentChecked(false);
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiBusy(true);
    setAiProgress(2);
    setAiStage(action === "captions" ? "Preparing audio…" : action === "translate" ? "Preparing translation…" : "Preparing edit metadata…");
    try {
      if (action === "captions") await runAutoCaptions(controller.signal);
      else if (action === "translate") await runTranslation(controller.signal);
      else await runAiEditPlan(controller.signal);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        setAiStage("Cancelled");
        setMessage("AI processing cancelled. Your original media remains on this device.");
      } else {
        const message = error instanceof Error ? error.message : "AI processing failed. Please try again.";
        setAiStage("Failed");
        setMessage(message);
      }
    } finally {
      aiAbortRef.current = null;
      setAiBusy(false);
    }
  };

  const cancelCloudAi = () => {
    aiAbortRef.current?.abort();
    setAiStage("Cancelling…");
  };

  const applyPortraitCutout = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || portraitCutoutBusy) {
      setMessage("Import a video and pause on the frame you want to cut out.");
      return;
    }
    if (!video.paused) {
      setMessage("Pause playback on the exact frame before creating a portrait cutout.");
      return;
    }
    const runId = ++cutoutRunRef.current;
    setPortraitCutoutBusy(true);
    setAiStage("Loading on-device portrait model…");
    try {
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      const input = document.createElement("canvas");
      input.width = Math.max(1, Math.round(video.videoWidth * scale));
      input.height = Math.max(1, Math.round(video.videoHeight * scale));
      const inputContext = input.getContext("2d");
      if (!inputContext) throw new Error("This browser could not prepare the frame for portrait cutout.");
      inputContext.drawImage(video, 0, 0, input.width, input.height);
      setAiStage("Running portrait cutout locally…");
      const output = await createPortraitCutout(input);
      if (runId !== cutoutRunRef.current) return;
      const url = URL.createObjectURL(output);
      const link = document.createElement("a");
      link.href = url;
      link.download = (fileName.split(".").slice(0, -1).join(".") || "nexora-frame") + "-portrait-cutout.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      setAiStage("Portrait cutout ready");
      setMessage("Transparent PNG created on this device. Only the model files were downloaded; your frame was not uploaded.");
    } catch (error) {
      if (runId === cutoutRunRef.current) {
        setAiStage("Cutout failed");
        setMessage(error instanceof Error ? error.message : "Portrait cutout failed on this device.");
      }
    } finally {
      if (runId === cutoutRunRef.current) setPortraitCutoutBusy(false);
    }
  };

  const runVideoCutout = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || videoCutoutBusy || exporting) return;
    const from = Math.max(start, 0);
    const to = Math.min(end || duration, duration);
    const clipDuration = Math.max(0, to - from);
    if (clipDuration < 0.5) { setMessage("Select at least half a second of video to segment."); return; }
    if (clipDuration > 15) { setMessage("On-device AI cutout is currently limited to 15 seconds per pass to protect phone memory and battery. Trim the clip and process it in sections."); return; }
    if (typeof Worker === "undefined") { setMessage("This browser does not support background workers. Video cutout is disabled to protect the editor from freezing."); return; }
    if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
      setMessage("This browser cannot record a processed canvas. Try a current Chrome browser; your source clip is unchanged.");
      return;
    }
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) { setMessage("This browser has no supported WebM recording codec. Your source clip is unchanged."); return; }
    const profiles = {
      draft: { edge: 360, fps: 4 },
      standard: { edge: 540, fps: 8 },
      high: { edge: 720, fps: 12 },
    } as const;
    const device = navigator as Navigator & { deviceMemory?: number };
    const constrainedDevice = (device.deviceMemory ?? 4) <= 4 || (navigator.hardwareConcurrency ?? 4) <= 4;
    const effectiveQuality = constrainedDevice && videoCutoutQuality === "high" ? "standard" : videoCutoutQuality;
    const profile = profiles[effectiveQuality];
    if (effectiveQuality !== videoCutoutQuality) setMessage("High quality was reduced to Standard because this device reports limited memory or CPU capacity.");
    const scale = Math.min(1, profile.edge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(2, Math.round(video.videoWidth * scale / 2) * 2);
    const height = Math.max(2, Math.round(video.videoHeight * scale / 2) * 2);
    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = width;
    outputCanvas.height = height;
    const outputContext = outputCanvas.getContext("2d", { willReadFrequently: true });
    const inputCanvas = document.createElement("canvas");
    inputCanvas.width = width;
    inputCanvas.height = height;
    const inputContext = inputCanvas.getContext("2d");
    if (!outputContext || !inputContext) { setMessage("This device could not allocate the video-processing canvas."); return; }
    const canvasStream = outputCanvas.captureStream(profile.fps);
    let audioDestination: MediaStreamAudioDestinationNode | null = null;
    let audioSourceGain: GainNode | null = null;
    let outputStream: MediaStream;
    try {
      const audioContext = getAudioContext();
      const audioTracksForExport: MediaStreamTrack[] = [];
      if (audioContext) {
        await audioContext.resume();
        audioDestination = audioContext.createMediaStreamDestination();
        if (!videoAudioSourceRef.current) {
          videoAudioSourceRef.current = audioContext.createMediaElementSource(video);
          const monitorGain = audioContext.createGain();
          monitorGain.gain.value = muted ? 0 : volume;
          videoAudioSourceRef.current.connect(monitorGain);
          monitorGain.connect(audioContext.destination);
          videoMonitorGainRef.current = monitorGain;
        }
        audioSourceGain = audioContext.createGain();
        audioSourceGain.gain.value = muted ? 0 : volume;
        videoAudioSourceRef.current.connect(audioSourceGain);
        audioSourceGain.connect(audioDestination);
        await startTrackAudio(from, to, audioDestination);
        audioTracksForExport.push(...audioDestination.stream.getAudioTracks());
      } else if (audioTracks.length) {
        throw new Error("This browser cannot mix imported audio layers into the AI cutout export.");
      }
      outputStream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracksForExport]);
    } catch (error) {
      canvasStream.getTracks().forEach((track) => track.stop());
      if (audioSourceGain) audioSourceGain.disconnect();
      throw error;
    }
    let recorder: MediaRecorder;
    try { recorder = new MediaRecorder(outputStream, { mimeType, audioBitsPerSecond: 160000 }); }
    catch { canvasStream.getTracks().forEach((track) => track.stop()); outputStream.getTracks().forEach((track) => track.stop()); audioSourceGain?.disconnect(); stopTrackAudio(); setMessage("The selected recording codec is unavailable on this device."); return; }
    const controller = new AbortController();
    videoCutoutAbortRef.current = controller;
    setVideoCutoutBusy(true);
    setVideoCutoutProgress(0);
    setAiStage("Preparing on-device video segmentation…");
    const chunks: Blob[] = [];
    const previousAlpha = new Uint8ClampedArray(width * height);
    let hasPreviousAlpha = false;
    const originalTime = video.currentTime;
    const wasPlaying = !video.paused;
    video.pause();
    const abortError = () => new DOMException("Video cutout cancelled.", "AbortError");
    let pendingFrame: { resolve: (blob: Blob) => void; reject: (error: Error) => void } | null = null;
    const cutoutWorker = new Worker(new URL("../../../lib/chrono-video-cutout.worker.ts", import.meta.url), { type: "module" });
    videoCutoutWorkerRef.current = cutoutWorker;
    cutoutWorker.onmessage = (event: MessageEvent<{ type: "progress" | "result" | "error"; id?: number; value?: number; label?: string; blob?: Blob; message?: string }>) => {
      if (event.data.type === "progress") {
        setAiStage(event.data.label || "Preparing segmentation model…");
        return;
      }
      if (event.data.type === "result" && pendingFrame) {
        const current = pendingFrame;
        pendingFrame = null;
        videoCutoutFrameRejectRef.current = null;
        if (event.data.blob) current.resolve(event.data.blob);
        else current.reject(new Error("The segmentation worker returned an empty frame."));
      }
      if (event.data.type === "error" && pendingFrame) {
        const current = pendingFrame;
        pendingFrame = null;
        videoCutoutFrameRejectRef.current = null;
        current.reject(new Error(event.data.message || "Video segmentation failed."));
      }
    };
    cutoutWorker.onerror = () => {
      const current = pendingFrame;
      pendingFrame = null;
      videoCutoutFrameRejectRef.current = null;
      current?.reject(new Error("The segmentation worker stopped unexpectedly. Your original clip is unchanged."));
    };
    const segmentFrame = (bitmap: ImageBitmap) => new Promise<Blob>((resolve, reject) => {
      if (controller.signal.aborted) { bitmap.close(); reject(abortError()); return; }
      pendingFrame = { resolve, reject };
      videoCutoutFrameRejectRef.current = reject;
      cutoutWorker.postMessage({ type: "frame", bitmap }, [bitmap]);
    });
    const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const stopTracks = () => { canvasStream.getTracks().forEach((track) => track.stop()); outputStream.getTracks().forEach((track) => track.stop()); audioSourceGain?.disconnect(); stopTrackAudio(); };
    try {
      await new Promise<void>((resolve, reject) => {
        recorder.addEventListener("dataavailable", (event) => { if (event.data.size) chunks.push(event.data); });
        recorder.addEventListener("stop", () => resolve(), { once: true });
        recorder.addEventListener("error", () => reject(new Error("The browser stopped recording the processed video.")), { once: true });
        recorder.start(500);
        void (async () => {
          try {
            const totalFrames = Math.max(1, Math.ceil(clipDuration * profile.fps));
            for (let frame = 0; frame < totalFrames; frame += 1) {
              if (controller.signal.aborted) throw abortError();
              const time = Math.min(to, from + frame / profile.fps);
              video.currentTime = time;
              await waitForSeek(video, time);
              if (controller.signal.aborted) throw abortError();
              inputContext.drawImage(video, 0, 0, width, height);
              setAiStage(frame === 0 ? "Loading model and segmenting locally…" : "Segmenting frame " + (frame + 1) + " of " + totalFrames);
              const frameBitmap = await createImageBitmap(inputCanvas);
              const cutoutBlob = await segmentFrame(frameBitmap);
              if (controller.signal.aborted) throw abortError();
              const bitmap = await createImageBitmap(cutoutBlob);
              // Smooth the model's alpha channel before drawing any opaque background.
              inputContext.clearRect(0, 0, width, height);
              inputContext.drawImage(bitmap, 0, 0, width, height);
              bitmap.close();
              const pixels = inputContext.getImageData(0, 0, width, height);
              const data = pixels.data;
              for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
                const current = data[i + 3];
                data[i + 3] = hasPreviousAlpha ? Math.round(current * 0.72 + previousAlpha[p] * 0.28) : current;
                previousAlpha[p] = data[i + 3];
              }
              hasPreviousAlpha = true;
              inputContext.putImageData(pixels, 0, 0);
              // Browser-safe opaque composition: selected image or dark matte.
              outputContext.clearRect(0, 0, width, height);
              const backgroundVideo = videoCutoutBackgroundVideoRef.current;
              if (backgroundVideo && backgroundVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && backgroundVideo.videoWidth) {
                const backgroundTime = backgroundVideo.duration > 0 ? ((time - from) % backgroundVideo.duration) : 0;
                backgroundVideo.currentTime = backgroundTime;
                await waitForSeek(backgroundVideo, backgroundTime);
                const coverScale = Math.max(width / backgroundVideo.videoWidth, height / backgroundVideo.videoHeight);
                const drawWidth = backgroundVideo.videoWidth * coverScale;
                const drawHeight = backgroundVideo.videoHeight * coverScale;
                outputContext.drawImage(backgroundVideo, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
              } else {
                const backgroundImage = videoCutoutBackgroundRef.current;
                if (backgroundImage?.complete && backgroundImage.naturalWidth) {
                  const coverScale = Math.max(width / backgroundImage.naturalWidth, height / backgroundImage.naturalHeight);
                  const drawWidth = backgroundImage.naturalWidth * coverScale;
                  const drawHeight = backgroundImage.naturalHeight * coverScale;
                  outputContext.drawImage(backgroundImage, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
                } else {
                outputContext.fillStyle = "#080a12";
                outputContext.fillRect(0, 0, width, height);
                }
              }
              outputContext.drawImage(inputCanvas, 0, 0, width, height);
              setVideoCutoutProgress(Math.round(((frame + 1) / totalFrames) * 100));
              await wait(1000 / profile.fps);
            }
            recorder.stop();
          } catch (error) {
            if (recorder.state !== "inactive") recorder.stop();
            reject(error);
          }
        })();
      });
      if (controller.signal.aborted) throw abortError();
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
      if (!blob.size) throw new Error("The processed video was empty; the original clip is unchanged.");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = (fileName.replace(/\\.[^.]+$/, "") || "nexora-video") + "-ai-cutout.webm";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setAiStage("Video cutout export ready");
      setMessage("On-device cutout exported as WebM with source audio and imported audio layers when supported. The original clip was not changed.");
    } catch (error) {
      setAiStage(controller.signal.aborted ? "Video cutout cancelled" : "Video cutout failed");
      setMessage(error instanceof Error ? error.message : "Video cutout could not finish. Your original clip is unchanged.");
    } finally {
      pendingFrame?.reject(abortError());
      pendingFrame = null;
      cutoutWorker.terminate();
      if (videoCutoutWorkerRef.current === cutoutWorker) videoCutoutWorkerRef.current = null;
      videoCutoutFrameRejectRef.current = null;
      stopTracks();
      video.currentTime = originalTime;
      if (wasPlaying && !controller.signal.aborted) void video.play().catch(() => undefined);
      if (videoCutoutAbortRef.current === controller) videoCutoutAbortRef.current = null;
      setVideoCutoutBusy(false);
    }
  };

  const cancelVideoCutout = () => {
    videoCutoutAbortRef.current?.abort();
    videoCutoutWorkerRef.current?.terminate();
    videoCutoutWorkerRef.current = null;
    videoCutoutFrameRejectRef.current?.(new DOMException("Video cutout cancelled.", "AbortError"));
    videoCutoutFrameRejectRef.current = null;
    setAiStage("Cancelling…");
  };

  const cancelPortraitCutout = () => {
    cutoutRunRef.current += 1;
    setPortraitCutoutBusy(false);
    setAiStage("Cutout cancelled");
    setMessage("Cutout result discarded. Current model inference may finish in the background, but no output will be saved.");
  };

  const cancelSubjectTracking = () => {
    subjectTrackingWorkerRef.current?.terminate();
    subjectTrackingWorkerRef.current = null;
    subjectTrackingRejectRef.current?.(new DOMException("AI subject tracking cancelled.", "AbortError"));
    subjectTrackingRejectRef.current = null;
    setSubjectTrackingBusy(false);
    setAiStage("Subject tracking cancelled");
    setMessage("AI subject tracking cancelled. Your source video and existing crop path are unchanged.");
  };

  const runSubjectTracking = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || subjectTrackingBusy || exporting) {
      setMessage("Import a video before running AI subject tracking.");
      return;
    }
    const from = Math.max(0, start);
    const to = Math.min(end || duration, duration);
    const span = to - from;
    if (span < 0.5) {
      setMessage("Select at least half a second of video for subject tracking.");
      return;
    }
    const sampleCount = Math.min(24, Math.max(2, Math.ceil(span / 1.25) + 1));
    const sampleTimes = Array.from({ length: sampleCount }, (_, index) => from + span * index / (sampleCount - 1));
    const originalTime = video.currentTime;
    const wasPlaying = !video.paused;
    const originalRate = video.playbackRate;
    const sampleCanvas = document.createElement("canvas");
    const sampleScale = Math.min(1, 256 / Math.max(video.videoWidth, video.videoHeight));
    sampleCanvas.width = Math.max(1, Math.round(video.videoWidth * sampleScale));
    sampleCanvas.height = Math.max(1, Math.round(video.videoHeight * sampleScale));
    const sampleContext = sampleCanvas.getContext("2d");
    if (!sampleContext) {
      setMessage("This device could not prepare video frames for subject tracking.");
      return;
    }

    const worker = new Worker(new URL("../../../lib/reels-subject-tracking.worker.ts", import.meta.url), { type: "module" });
    subjectTrackingWorkerRef.current = worker;
    setSubjectTrackingBusy(true);
    setSubjectTrackingProgress(0);
    setAiStage("Preparing on-device subject detector…");
    video.pause();
    const requestFrame = (bitmap: ImageBitmap, id: number) => new Promise<Array<{ box: { xmin: number; ymin: number; xmax: number; ymax: number }; label: string; score: number }>>((resolve, reject) => {
      subjectTrackingRejectRef.current = reject;
      worker.onmessage = (event: MessageEvent<{ type: "progress" | "result" | "error"; id?: number; value?: number; label?: string; detections?: Array<{ box: { xmin: number; ymin: number; xmax: number; ymax: number }; label: string; score: number }>; message?: string }>) => {
        if (event.data.type === "progress") {
          setAiStage(event.data.label || "Loading local subject model…");
          setSubjectTrackingProgress(Math.min(18, Math.round((event.data.value ?? 0) * 0.18)));
          return;
        }
        if (event.data.id !== id) return;
        subjectTrackingRejectRef.current = null;
        worker.onmessage = null;
        if (event.data.type === "error") reject(new Error(event.data.message || "Subject detection failed."));
        else resolve(event.data.detections ?? []);
      };
      worker.onerror = () => {
        subjectTrackingRejectRef.current = null;
        reject(new Error("The on-device subject model could not run in this browser."));
      };
      worker.postMessage({ type: "frame", id, bitmap }, [bitmap]);
    });

    try {
      const keyframes: Array<{ time: number; x: number; y: number; zoom: number }> = [];
      let previousCenter: { x: number; y: number } | undefined;
      let previousLabel: string | undefined;
      for (let index = 0; index < sampleTimes.length; index += 1) {
        if (subjectTrackingWorkerRef.current !== worker) throw new DOMException("AI subject tracking cancelled.", "AbortError");
        const time = sampleTimes[index];
        video.currentTime = time;
        await waitForSeek(video, time);
        if (subjectTrackingWorkerRef.current !== worker) throw new DOMException("AI subject tracking cancelled.", "AbortError");
        sampleContext.clearRect(0, 0, sampleCanvas.width, sampleCanvas.height);
        sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
        const bitmap = await createImageBitmap(sampleCanvas);
        if (subjectTrackingWorkerRef.current !== worker) { bitmap.close(); throw new DOMException("AI subject tracking cancelled.", "AbortError"); }
        setAiStage("Tracking subject · frame " + (index + 1) + " of " + sampleTimes.length);
        const detections = await requestFrame(bitmap, index);
        const subject = chooseReelsSubjectDetection(detections, previousCenter, previousLabel);
        if (subject) {
          const crop = getReelsSubjectCrop(
            subject,
            sampleCanvas.width,
            sampleCanvas.height,
            video.videoWidth,
            video.videoHeight,
            aspect,
            time,
          );
          keyframes.push(crop);
          previousCenter = {
            x: (subject.box.xmin + subject.box.xmax) / (2 * sampleCanvas.width),
            y: (subject.box.ymin + subject.box.ymax) / (2 * sampleCanvas.height),
          };
          previousLabel = subject.label;
        }
        setSubjectTrackingProgress(18 + Math.round(((index + 1) / sampleTimes.length) * 82));
      }
      if (!keyframes.length) throw new Error("No clear subject was detected. Try a brighter clip with the person or object fully visible.");
      if (keyframes.length === 1) {
        keyframes[0] = { ...keyframes[0], time: from };
        keyframes.push({ ...keyframes[0], time: to });
      } else {
        if (keyframes[0].time > from + 0.04) keyframes.unshift({ ...keyframes[0], time: from });
        if (keyframes[keyframes.length - 1].time < to - 0.04) keyframes.push({ ...keyframes[keyframes.length - 1], time: to });
      }
      const compact = keyframes.filter((frame, index) => index === 0 || index === keyframes.length - 1 || Math.abs(frame.time - keyframes[index - 1].time) > 0.04);
      setCropKeyframes(compact);
      setReadyExport(null);
      setSubjectTrackingProgress(100);
      setAiStage("Subject tracking complete");
      setMessage("AI tracked the subject across " + (compact.length - 2 > 0 ? compact.length - 2 : compact.length) + " sampled moments. Smooth crop keyframes are ready for preview and export.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setAiStage("Subject tracking cancelled");
      } else {
        const message = error instanceof Error ? error.message : "AI subject tracking failed.";
        setAiStage("Subject tracking failed");
        setMessage(message + " Your previous crop path was preserved.");
      }
    } finally {
      subjectTrackingRejectRef.current = null;
      if (subjectTrackingWorkerRef.current === worker) subjectTrackingWorkerRef.current = null;
      worker.terminate();
      video.pause();
      video.playbackRate = originalRate;
      const restoreTime = Math.max(0, Math.min(getReelsFinalFrameTime(0, duration, 30), originalTime));
      video.currentTime = restoreTime;
      await waitForSeek(video, restoreTime);
      if (wasPlaying) void video.play().catch(() => undefined);
      setSubjectTrackingBusy(false);
    }
  };

  const applyPhotoMotion = () => {
    if (!duration) { setMessage("Import a video or photo-based clip first."); return; }
    const motionEnd = Math.max(start + 0.1, end || duration);
    setMotionKeyframes([
      { time: start, scale: 100, x: 0, y: 0, rotation: 0, opacity: 100 },
      { time: motionEnd, scale: 114, x: 0, y: -3, rotation: 0, opacity: 100 },
    ]);
    setMotionScale(100); setMotionX(0); setMotionY(0); setMotionRotation(0); setMotionOpacity(100);
    setReadyExport(null);
    setMessage("Applied a local Ken Burns motion path. No media was uploaded.");
  };

  const toggleVoiceEnhance = () => {
    setVoiceEnhanced((value) => !value);
    setReadyExport(null);
    setMessage(voiceEnhanced ? "Local voice cleanup disabled." : "Local voice cleanup enabled: high-pass EQ and dynamics compression on audio layers.");
  };

  const runSmartDirector = () => {
    if (!duration) {
      setAiPlan("Import a video first. Smart Director analyzes the active clip duration and project format locally.");
      return;
    }
    const clipCount = Math.max(1, timelineClips.length);
    const recommendedKit: "clean" | "editorial" | "punchy" =
      duration < 12 ? "punchy" : duration > 45 ? "editorial" : "clean";
    setAiRecommendedKit(recommendedKit);
    const pacing = duration < 12
      ? "Keep cuts energetic and the opening hook immediate."
      : duration > 45
        ? "Use a calmer cinematic pace and give each scene room to breathe."
        : "Use a clean, balanced rhythm with a strong opening moment.";
    const formatAdvice = ratio === "9:16"
      ? "Keep the subject centered in the vertical safe area."
      : "Check edge framing before publishing in this aspect ratio.";
    setAiPlan("LOCAL SMART DIRECTOR · " + clipCount + (clipCount === 1 ? " clip" : " clips") +
      " · " + formatTime(duration) + "\n" + pacing + "\n" + formatAdvice +
      "\nSuggested look: " + recommendedKit + ". This is an on-device editing heuristic, not generative AI.");
    setMessage("Smart Director analyzed the current edit locally. No media was uploaded.");
  };

  const applyKit = (kit: "clean" | "editorial" | "punchy") => {
    const presets = {
      clean: { effectPreset: "none" as ReelsEffectPreset, brightness: 100, contrast: 105, saturation: 105, blur: 0 },
      editorial: { effectPreset: "cinematic" as ReelsEffectPreset, brightness: 106, contrast: 114, saturation: 88, blur: 0 },
      punchy: { effectPreset: "vivid" as ReelsEffectPreset, brightness: 104, contrast: 124, saturation: 130, blur: 0 },
    };
    const preset = presets[kit];
    setEffectPreset(preset.effectPreset); setBrightness(preset.brightness); setContrast(preset.contrast);
    setSaturation(preset.saturation); setBlur(preset.blur); setReadyExport(null); setMessage("Applied " + kit + " look.");
  };

  const saveExport = async () => {
    if (!readyExport) return;
    const file = new File([readyExport.blob], readyExport.fileName, { type: readyExport.mimeType });
    const browserWindow = window as WebkitWindow;
    if (browserWindow.showSaveFilePicker) {
      try {
        const handle = await browserWindow.showSaveFilePicker({
          suggestedName: file.name,
          types: [
            {
              description: "NEXORA Reel",
              accept: { [readyExport.mimeType]: ["." + readyExport.extension] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(file);
        await writable.close();
        setMessage("Video saved to your selected location.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Continue to the download fallback on browsers that reject the save picker.
      }
    }

    const shareNavigator = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
      share?: (data: { files: File[]; title?: string }) => Promise<void>;
    };
    if (shareNavigator.share && shareNavigator.canShare?.({ files: [file] })) {
      try {
        await shareNavigator.share({ files: [file], title: "Save your NEXORA Reel" });
        setMessage("Reel shared. Choose Save Video or Files in your device share sheet.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    const url = URL.createObjectURL(readyExport.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = readyExport.fileName;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMessage("Download started. On iPhone, use the share or save option if Safari opens the video.");
  };

  const ratioLabel = (value: ReelsRatio) => (value === "source" ? "Original" : value);
  const currentStageRatio =
    ratio === "source" && videoRef.current?.videoWidth && videoRef.current?.videoHeight
      ? videoRef.current.videoWidth + " / " + videoRef.current.videoHeight
      : ratio.replace(":", " / ");

  return (
    <main className="flex h-[calc(100dvh-108px-env(safe-area-inset-bottom,0px))] min-h-0 w-full flex-col overflow-hidden overscroll-none bg-[#080a12] pb-11 text-white md:h-[calc(100dvh-44px)] md:pb-0">
      <header className="flex h-10 shrink-0 items-center justify-between gap-1.5 border-b border-white/10 bg-[#121216] px-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button onClick={() => navigate({ to: "/chrono" })} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" aria-label="Back to photo editor"><ArrowLeft size={18} /></button>
          <b className="whitespace-nowrap text-[11px] font-extrabold sm:text-[13px]">Edits Lite</b>
          <span className="shrink-0 rounded-full border border-[#ff2e93]/35 bg-[#ff2e93]/15 px-1 py-0.5 text-[8px] font-black text-[#ff70b3]">{ratioLabel(ratio)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={() => videoFileRef.current?.click()} disabled={timelineRendering || exporting} className="flex h-7 items-center gap-1 rounded-full border border-[#ff2e93]/30 bg-[#ff2e93]/10 px-1.5 text-[9px] font-bold text-pink-100 disabled:opacity-40"><Upload size={11} /><span className="hidden sm:inline">Add clips</span><span className="sm:hidden">Add</span></button>
          <button onClick={deleteSelectedContent} disabled={!duration || exporting} aria-label="Delete selected video" title="Delete selected video" className="grid h-8 w-8 place-items-center rounded-full border border-rose-400/25 bg-rose-400/10 text-rose-200 disabled:opacity-30"><Trash2 size={13} /></button>
          <button onClick={saveDraft} disabled={!duration || exporting} className="flex h-7 items-center gap-1 rounded-full border border-white/10 bg-white/5 px-1.5 text-[9px] font-bold text-white/80 disabled:opacity-30"><Save size={11} /><span>Save</span></button>
          <button onClick={() => exporting ? cancelExport() : readyExport ? void saveExport() : void beginExport()} disabled={!duration && !readyExport && !exporting} className="flex h-7 items-center gap-1 rounded-full bg-gradient-to-r from-teal-300 to-cyan-300 px-1.5 text-[9px] font-black text-slate-950 disabled:opacity-35">
            {exporting ? <X size={12} /> : readyExport ? <Check size={12} /> : <Download size={12} />}
            <span className="hidden sm:inline">{exporting ? Math.round(exportPct) + "%" : readyExport ? "Save file" : "Export"}</span><span className="sm:hidden">{exporting ? Math.round(exportPct) + "%" : readyExport ? "Save" : "Export"}</span>
          </button>
        </div>
        <input ref={videoFileRef} hidden type="file" accept="video/*" multiple onChange={(event) => { void importTimelineFiles(event.target.files); event.currentTarget.value = ""; }} />
        <input ref={replaceClipFileRef} hidden type="file" accept="video/*" onChange={(event) => { void importTimelineFiles(event.target.files, true); event.currentTarget.value = ""; }} />
      </header>

      <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 overflow-hidden p-1.5">
        <div
          ref={stageRef}
          className="relative flex min-h-0 max-h-full w-auto max-w-full flex-1 items-center justify-center overflow-hidden rounded-[14px] border border-white/10 bg-black shadow-[0_14px_36px_rgba(0,0,0,.65)] transition-[width,height,transform] duration-200 ease-out"
          style={{ aspectRatio: currentStageRatio, maxWidth: "min(100%, 52dvh)" }}
          onPointerMove={moveCaption}
          onPointerUp={() => { draggingCaptionRef.current = false; }}
          onPointerCancel={() => { draggingCaptionRef.current = false; }}
        >
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            className={greenScreenEnabled ? "hidden" : "h-full w-full object-cover"}
            style={{ filter, opacity: previewOpacity * (previewMotion.opacity / 100), objectPosition: `${previewCrop.x}% ${previewCrop.y}%`, transform: previewMotion.scale === 100 && previewMotion.x === 0 && previewMotion.y === 0 && previewMotion.rotation === 0 && previewCrop.zoom === 100 ? "none" : `translate(${previewMotion.x}%, ${previewMotion.y}%) scale(${previewMotion.scale * previewCrop.zoom / 10000}) rotate(${previewMotion.rotation}deg)`, transformOrigin: "center center", backgroundColor: transition === "flash" ? "#fff" : "#000" }}
            onLoadedMetadata={onMetadata}
            onTimeUpdate={onTime}
            onPlay={() => setPlaying(true)}
            onPause={() => { setPlaying(false); stopTrackAudio(); }}
            onClick={() => void togglePlay()}
          />
          <canvas ref={canvasRef} className={greenScreenEnabled ? "pointer-events-none absolute inset-0 z-[2] h-full w-full object-contain" : "hidden"} aria-hidden="true" />
          {activeTab === "trim" && <div className="pointer-events-none absolute inset-3 z-[4] rounded-[8px] border border-cyan-200/50 shadow-[inset_0_0_0_1px_rgba(0,0,0,.35)]"><div className="absolute inset-x-0 top-1/3 border-t border-dashed border-white/25" /><div className="absolute inset-x-0 top-2/3 border-t border-dashed border-white/25" /><div className="absolute inset-y-0 left-1/3 border-l border-dashed border-white/25" /><div className="absolute inset-y-0 left-2/3 border-l border-dashed border-white/25" /><span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[8px] font-bold tracking-wider text-cyan-100">CROP GUIDE</span></div>}
          {!greenScreenEnabled && (vignette > 0 || fade > 0) && <div className="pointer-events-none absolute inset-0 z-[5]" style={{ background: `radial-gradient(ellipse at center, transparent 35%, rgba(0,0,0,${vignette / 100 * 0.82}) 100%), rgba(255,255,255,${fade / 100 * 0.35})` }} />}
          {safeZone && <div className="pointer-events-none absolute inset-[10%] z-10 border border-dashed border-white/40"><span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[9px] font-bold tracking-[.18em] text-white/60">SAFE ZONE</span></div>}
          {displayedCaption && !greenScreenEnabled && (
            <div
              onPointerDown={(event) => {
                event.preventDefault();
                draggingCaptionRef.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={moveCaption}
              onPointerUp={() => { draggingCaptionRef.current = false; }}
              className="absolute z-[8] max-w-[88%] cursor-move select-none overflow-hidden rounded-md px-2 py-1 text-center leading-tight shadow-[0_2px_10px_rgba(0,0,0,.8)]"
              style={{ left: captionPos.x + "%", top: captionPos.y + "%", transform: "translate(-50%,-50%)", fontSize: fontSize + "px", fontFamily: captionFontFamilies[captionFont], fontWeight: bold ? 800 : 500, color: captionColor, backgroundColor: captionBackground ? "rgba(0,0,0,.58)" : "transparent", textShadow: "0 2px 8px #000", opacity: previewOpacity, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", touchAction: "none" }}
            >
              {displayedCaption}
            </div>
          )}
          {!duration && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center">
              <div>
                <Film className="mx-auto mb-2 text-white/30" size={34} />
                <b className="text-sm">Import a video to start</b>
                <p className="mt-1 text-xs text-white/45">Trim, layer audio, add transitions and export a Reel.</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex h-8 w-full shrink-0 items-center gap-1 px-1">
          <button onClick={() => void togglePlay()} disabled={!duration || exporting} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#ff2e93] text-white disabled:opacity-30" aria-label={playing ? "Pause video" : "Play video"}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <span className="shrink-0 text-[10px] tabular-nums text-white/65">{formatTime(playhead)} / {formatTime(duration)}</span>
          <button onClick={() => setMuted((value) => !value)} disabled={!duration} className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 disabled:opacity-30" aria-label={muted ? "Unmute video" : "Mute video"}>
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button onClick={() => setSafeZone((value) => !value)} disabled={!duration} className={"h-7 shrink-0 rounded-md border px-2 text-[9px] font-bold " + (safeZone ? "border-[#ff2e93]/50 bg-[#ff2e93]/15 text-pink-200" : "border-white/10 text-white/60")}>Safe</button>
          <input aria-label="Scrub video" type="range" min={start} max={Math.max(start + 0.01, end)} step=".03" value={Math.max(start, Math.min(end, playhead))} disabled={!duration || exporting} onChange={(event) => seek(Number(event.target.value))} className="min-w-0 flex-1 accent-[#ff2e93]" />
        </div>
      </section>

      <section className={"flex " + (panelExpanded ? (activeTab === "trim" ? "h-[clamp(132px,24dvh,190px)]" : activeTab === "clips" ? "h-[clamp(150px,26dvh,208px)]" : "h-[clamp(154px,27dvh,216px)]") : "h-0") + " min-h-0 shrink-0 flex-col overflow-hidden border-t border-white/10 bg-[#101522] px-1 py-1 transition-[height] duration-200 ease-out"}>
        {panelExpanded && <div className="flex h-6 shrink-0 items-center justify-end border-b border-white/[0.06] px-0.5">
          <button type="button" onClick={() => setPanelExpanded(false)} aria-label={"Close " + activeTab + " editing panel"} title="Close editing panel" className="grid h-6 w-6 place-items-center rounded-md border border-white/10 bg-white/[0.04] text-white/65 transition-colors hover:bg-rose-400/15 hover:text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
            <X size={13} />
          </button>
        </div>}
        <div hidden={activeTab !== "clips"} tabIndex={0} aria-label="Clips controls" className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto overscroll-contain [touch-action:pan-x_pan-y] [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-cyan-300/40">
          <div className="flex min-w-[560px] shrink-0 items-center justify-between gap-2">
            <div className="text-[10px] font-bold tracking-wide text-cyan-100">CLIP TIMELINE · {timelineClips.length} ITEMS</div>
            <div className="flex items-center gap-1">
              <button onClick={() => moveSelectedClip(-1)} disabled={!selectedClipId || timelineClips.findIndex((clip) => clip.id === selectedClipId) <= 0 || timelineRendering || exporting} aria-label="Move clip earlier" className="rounded-md border border-white/10 bg-white/5 px-1.5 py-1 text-[9px] text-white/75 disabled:opacity-30">←</button>
              <button onClick={() => moveSelectedClip(1)} disabled={!selectedClipId || timelineClips.findIndex((clip) => clip.id === selectedClipId) < 0 || timelineClips.findIndex((clip) => clip.id === selectedClipId) >= timelineClips.length - 1 || timelineRendering || exporting} aria-label="Move clip later" className="rounded-md border border-white/10 bg-white/5 px-1.5 py-1 text-[9px] text-white/75 disabled:opacity-30">→</button>
              <button onClick={splitSelectedClip} disabled={!selectedClipId || timelineRendering || exporting} className="rounded-md border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-[9px] font-bold text-cyan-100 disabled:opacity-35">Split</button>
              <button onClick={deleteSelectedContent} disabled={!selectedClipId || timelineRendering || exporting} className="rounded-md border border-rose-300/20 bg-rose-300/10 px-2 py-1 text-[9px] font-bold text-rose-200 disabled:opacity-35">Delete</button>
              <button onClick={() => videoFileRef.current?.click()} disabled={timelineRendering || exporting} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-bold text-white/75 disabled:opacity-35">Add clips</button>
              <button onClick={() => replaceClipFileRef.current?.click()} disabled={!selectedClipId || timelineRendering || exporting} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-bold text-white/75 disabled:opacity-35">Replace selected</button>
            </div>
          </div>
          <div className="flex min-h-0 min-w-[560px] gap-1.5 overflow-x-auto overflow-y-hidden">
            {timelineClips.length ? timelineClips.map((clip, index) => (
              <button key={clip.id} onClick={() => selectTimelineClip(clip.id)} aria-pressed={selectedClipId === clip.id} className={"flex h-8 min-w-[96px] max-w-[140px] shrink-0 flex-col justify-center rounded-md border px-2 text-left " + (selectedClipId === clip.id ? "border-cyan-300/60 bg-cyan-300/10 text-cyan-100" : "border-white/10 bg-black/20 text-white/65")}>
                <span className="truncate text-[9px] font-bold">{index + 1}. {clip.name}</span>
                <span className="text-[8px] tabular-nums opacity-60">{formatTime(clip.end - clip.start)}</span>
              </button>
            )) : <button onClick={() => videoFileRef.current?.click()} className="h-10 shrink-0 rounded-md border border-dashed border-white/15 px-3 text-[9px] text-white/55">+ Add videos</button>}
          </div>
          {selectedClipId ? <div className="grid min-h-0 min-w-[560px] grid-cols-[38px_minmax(0,1fr)_42px] grid-rows-2 items-center gap-x-2 text-[9px] text-white/55">
            <span>IN EDGE</span>
            <input aria-label="Selected clip in edge" type="range" min="0" max={Math.max(0, (timelineClips.find((clip) => clip.id === selectedClipId)?.end ?? 0) - 0.15)} step=".05" value={timelineClips.find((clip) => clip.id === selectedClipId)?.start ?? 0} disabled={timelineRendering || exporting} onChange={(event) => updateSelectedClipRange({ start: Number(event.target.value) })} onPointerUp={commitSelectedClipRange} onKeyUp={commitSelectedClipRange} className="w-full accent-cyan-300" />
            <span className="text-right">OUT EDGE</span>
            <span className="col-start-2 text-[8px] text-white/35">Drag the clip edges to trim its source range. Changes rebuild the combined timeline.</span>
            <input aria-label="Selected clip out edge" type="range" min={(timelineClips.find((clip) => clip.id === selectedClipId)?.start ?? 0) + 0.15} max={Math.max(0.15, timelineClips.find((clip) => clip.id === selectedClipId)?.duration ?? 0)} step=".05" value={timelineClips.find((clip) => clip.id === selectedClipId)?.end ?? 0} disabled={timelineRendering || exporting} onChange={(event) => updateSelectedClipRange({ end: Number(event.target.value) })} onPointerUp={commitSelectedClipRange} onKeyUp={commitSelectedClipRange} className="w-full accent-cyan-300" />
          </div> : null}
          {timelineRendering && <div className="h-1.5 min-w-[560px] overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-300 transition-all" style={{ width: timelinePct + "%" }} /></div>}
        </div>
        <div hidden={activeTab !== "trim"} tabIndex={0} aria-label="Trim controls" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin]">
          <div className="flex h-6 shrink-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ratios.map((value) => <button key={value} onClick={() => { setRatio(value); setReadyExport(null); }} className={"h-6 shrink-0 rounded-full border px-2.5 text-[10px] font-bold " + (ratio === value ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-white/10 bg-white/5 text-white/60")} aria-pressed={ratio === value}>{value === "source" ? "Orig" : value}</button>)}
          </div>
          <div className="shrink-0 rounded-lg border border-cyan-300/20 bg-cyan-300/[0.06] p-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[9px] font-black tracking-[0.16em] text-cyan-100">DYNAMIC CROP PATH</span>
              <span className="text-[8px] tabular-nums text-white/45">{cropKeyframes.length} keyframes</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="grid gap-0.5 text-[8px] text-white/55">Horizontal · {Math.round(previewCrop.x)}%
                <input aria-label="Crop horizontal position" type="range" min="0" max="100" value={previewCrop.x} onChange={(event) => { const value = Number(event.target.value); if (cropKeyframes.length) setCropKeyframes((items) => [...items.filter((item) => Math.abs(item.time - playhead) > 0.04), { time: playhead, x: value, y: previewCrop.y, zoom: previewCrop.zoom }].sort((a, b) => a.time - b.time)); else setCropX(value); setReadyExport(null); }} className="w-full accent-cyan-300" />
              </label>
              <label className="grid gap-0.5 text-[8px] text-white/55">Vertical · {Math.round(previewCrop.y)}%
                <input aria-label="Crop vertical position" type="range" min="0" max="100" value={previewCrop.y} onChange={(event) => { const value = Number(event.target.value); if (cropKeyframes.length) setCropKeyframes((items) => [...items.filter((item) => Math.abs(item.time - playhead) > 0.04), { time: playhead, x: previewCrop.x, y: value, zoom: previewCrop.zoom }].sort((a, b) => a.time - b.time)); else setCropY(value); setReadyExport(null); }} className="w-full accent-cyan-300" />
              </label>
              <label className="grid gap-0.5 text-[8px] text-white/55">Zoom · {Math.round(previewCrop.zoom)}%
                <input aria-label="Crop zoom" type="range" min="100" max="250" value={previewCrop.zoom} onChange={(event) => { const value = Number(event.target.value); if (cropKeyframes.length) setCropKeyframes((items) => [...items.filter((item) => Math.abs(item.time - playhead) > 0.04), { time: playhead, x: previewCrop.x, y: previewCrop.y, zoom: value }].sort((a, b) => a.time - b.time)); else setCropZoom(value); setReadyExport(null); }} className="w-full accent-cyan-300" />
              </label>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <button onClick={() => { setCropX(50); setCropY(50); setCropZoom(100); setCropKeyframes([]); setReadyExport(null); }} className="rounded-md border border-white/10 px-2 py-1 text-[8px] font-bold text-white/70">Center / reset</button>
              <button onClick={() => { setRatio("source"); setCropX(50); setCropY(50); setCropZoom(100); setCropKeyframes([]); setReadyExport(null); }} className="rounded-md border border-cyan-300/20 bg-cyan-300/[0.06] px-2 py-1 text-[8px] font-bold text-cyan-100">Auto fit source</button>
              <button onClick={() => { setCropKeyframes((items) => [...items.filter((item) => Math.abs(item.time - playhead) > 0.04), { time: playhead, x: previewCrop.x, y: previewCrop.y, zoom: previewCrop.zoom }].sort((a, b) => a.time - b.time)); setReadyExport(null); setMessage("Crop motion keyframe added at " + formatTime(playhead) + "."); }} disabled={!duration} className="rounded-md bg-cyan-300 px-2 py-1 text-[8px] font-black text-slate-950 disabled:opacity-40">＋ Animate crop</button>
              <button onClick={() => void runSubjectTracking()} disabled={!duration || subjectTrackingBusy || exporting} className="rounded-md border border-fuchsia-300/30 bg-fuchsia-300/10 px-2 py-1 text-[8px] font-black text-fuchsia-100 disabled:opacity-40">{subjectTrackingBusy ? "AI tracking…" : "✦ AI Track subject"}</button>
              {subjectTrackingBusy && <button onClick={cancelSubjectTracking} className="rounded-md border border-rose-300/30 px-2 py-1 text-[8px] font-bold text-rose-200">Cancel</button>}
              <button onClick={() => { setCropKeyframes([]); setReadyExport(null); }} disabled={!cropKeyframes.length} className="rounded-md border border-white/10 px-2 py-1 text-[8px] text-white/65 disabled:opacity-40">Clear path</button>
            </div>
            {subjectTrackingBusy && <div className="mt-1"><div className="flex justify-between text-[8px] text-fuchsia-100/80"><span>{aiStage}</span><span>{subjectTrackingProgress}%</span></div><div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-fuchsia-300 transition-[width]" style={{ width: subjectTrackingProgress + "%" }} /></div></div>}
            <p className="mt-1 text-[8px] leading-tight text-white/40">Set a frame at different moments to create smooth moving crops. The same crop path is rendered in export.</p>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[42px_minmax(0,1fr)_48px] grid-rows-2 items-center gap-x-2 gap-y-0 text-[9px] font-bold text-white/55">
            <span>START</span>
            <input aria-label="Trim start" type="range" min="0" max={Math.max(0, duration)} step=".05" value={start} disabled={!duration || exporting} onChange={(event) => onStartChange(Number(event.target.value))} className="w-full accent-cyan-300" />
            <span className="text-right tabular-nums">{formatTime(start)}</span>
            <span>END</span>
            <input aria-label="Trim end" type="range" min="0" max={duration || 1} step=".05" value={end} disabled={!duration || exporting} onChange={(event) => onEndChange(Number(event.target.value))} className="w-full accent-cyan-300" />
            <button onClick={() => seek(start)} disabled={!duration || exporting} className="rounded-md bg-white/5 px-1.5 py-1 text-[9px] text-white/75 disabled:opacity-30">Reset</button>
          </div>
        </div>
        <div hidden={activeTab !== "adjust"} tabIndex={0} aria-label="Adjustment controls" className="flex w-full min-w-0 min-h-0 flex-1 snap-x snap-mandatory flex-nowrap items-stretch gap-2 overflow-x-auto overflow-y-auto overscroll-x-contain overscroll-y-contain [scrollbar-width:thin] [-webkit-overflow-scrolling:touch]">
        <div className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col gap-1 rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 text-[10px] font-bold tracking-wide text-cyan-100">
              <AudioLines size={14} /> AUDIO LAYERS · {audioTracks.length}/4
            </div>
            <button
              onClick={() => audioFilesRef.current?.click()}
              disabled={!duration || audioLoading || exporting || audioTracks.length >= 4}
              className="flex shrink-0 items-center gap-1 rounded-md border border-cyan-300/20 bg-cyan-300/10 px-2 py-1.5 text-[10px] font-bold text-cyan-100 disabled:opacity-40"
            >
              {audioLoading ? <span className="animate-pulse">Loading…</span> : <><Plus size={12} /> Add audio</>}
            </button>
            <input
              ref={audioFilesRef}
              hidden
              type="file"
              accept="audio/*"
              multiple
              onChange={(event) => {
                void addAudioFiles(event.target.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
          {audioTracks.length === 0 ? (
            <div className="text-[10px] text-white/40">Add up to four music, voice or sound-effect layers.</div>
          ) : (
            <div className="flex min-h-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain">
              {audioTracks.map((track, index) => (
                <div key={track.id} className="w-[min(74vw,280px)] shrink-0 rounded-md border border-white/10 bg-white/[0.035] p-1.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_76px_66px_auto_auto] items-center gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-semibold text-white/80">
                        {index + 1}. {track.name}
                      </div>
                      <div className="text-[9px] text-white/35">
                        {formatTime(track.offset)} · {formatTime(track.trimEnd - track.trimStart)}
                      </div>
                    </div>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Offset
                      <input
                        aria-label={track.name + " offset"}
                        type="range"
                        min="0"
                        max={Math.max(0, duration)}
                        step=".1"
                        value={track.offset}
                        onChange={(event) => updateAudioTrack(track.id, { offset: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Gain
                      <input
                        aria-label={track.name + " volume"}
                        type="range"
                        min="0"
                        max="2"
                        step=".01"
                        value={track.gain}
                        onChange={(event) => updateAudioTrack(track.id, { gain: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <button
                      onClick={() => updateAudioTrack(track.id, { muted: !track.muted })}
                      className={"rounded p-1 " + (track.muted ? "text-amber-300" : "text-white/60")}
                      aria-label={track.muted ? "Unmute " + track.name : "Mute " + track.name}
                    >
                      {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    </button>
                    <button
                      onClick={() => {
                        const nextTracks = audioTracksRef.current.filter((item) => item.id !== track.id);
                        audioTracksRef.current = nextTracks;
                        setAudioTracks(nextTracks);
                        setReadyExport(null);
                        if (videoRef.current && !videoRef.current.paused) {
                          void startTrackAudio(videoRef.current.currentTime, end).catch(() => undefined);
                        }
                      }}
                      className="rounded p-1 text-rose-300"
                      aria-label={"Remove " + track.name}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none text-[9px] text-cyan-100/60">Trim and fades</summary>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip in · {formatTime(track.trimStart)}
                        <input
                          aria-label={track.name + " trim in"}
                          type="range"
                          min="0"
                          max={Math.max(0, track.trimEnd - 0.05)}
                          step=".05"
                          value={track.trimStart}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimStart: Math.min(Number(event.target.value), track.trimEnd - 0.05),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip out · {formatTime(track.trimEnd)}
                        <input
                          aria-label={track.name + " trim out"}
                          type="range"
                          min={Math.min(track.trimStart + 0.05, track.buffer.duration)}
                          max={track.buffer.duration}
                          step=".05"
                          value={track.trimEnd}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimEnd: Math.max(track.trimStart + 0.05, Number(event.target.value)),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade in · {track.fadeIn.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade in"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeIn}
                          onChange={(event) => updateAudioTrack(track.id, { fadeIn: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade out · {track.fadeOut.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade out"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeOut}
                          onChange={(event) => updateAudioTrack(track.id, { fadeOut: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>

        <details className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[10px] font-bold text-cyan-100">
            <SlidersHorizontal size={14} /> EFFECTS & TRANSITIONS
          </summary>
          <div className="mt-2 space-y-2">
            <div className="flex gap-1 overflow-x-auto">
              {effectPresets.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => { setEffectPreset(preset.id); setReadyExport(null); }}
                  className={
                    "shrink-0 rounded-md px-2 py-1.5 text-[9px] font-bold " +
                    (effectPreset === preset.id ? "bg-violet-400 text-slate-950" : "bg-white/5 text-white/60")
                  }
                  aria-pressed={effectPreset === preset.id}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              <label className="grid gap-1 text-[9px] text-white/50">
                Brightness · {brightness}%
                <input type="range" min="50" max="150" value={brightness} onChange={(event) => { setBrightness(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Contrast · {contrast}%
                <input type="range" min="50" max="150" value={contrast} onChange={(event) => { setContrast(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Saturation · {saturation}%
                <input type="range" min="0" max="200" value={saturation} onChange={(event) => { setSaturation(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Soft blur · {blur.toFixed(1)}px
                <input type="range" min="0" max="8" step=".5" value={blur} onChange={(event) => { setBlur(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
            </div>
            <div className="grid grid-cols-[100px_1fr_48px] items-center gap-2">
              <label htmlFor="reels-transition" className="text-[9px] font-bold text-white/55">Transition</label>
              <select
                id="reels-transition"
                value={transition}
                onChange={(event) => { setTransition(event.target.value as ReelsTransition); setReadyExport(null); }}
                className="min-w-0 rounded-md border border-white/10 bg-[#080a12] px-2 py-1.5 text-[10px] text-white"
              >
                {transitions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
              <span className="text-right text-[9px] tabular-nums text-white/45">{transitionDuration.toFixed(1)}s</span>
            </div>
            <input
              aria-label="Transition duration"
              type="range"
              min=".1"
              max="2.5"
              step=".1"
              value={transitionDuration}
              onChange={(event) => { setTransitionDuration(Number(event.target.value)); setReadyExport(null); }}
              className="w-full accent-violet-300"
              disabled={transition === "none"}
            />
          </div>
        </details>
        <div className="flex w-[min(70vw,260px)] shrink-0 snap-start items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
          <Volume2 size={14} className="shrink-0 text-white/55" />
          <span className="shrink-0 text-[9px] text-white/55">Preview volume</span>
          <input aria-label="Video volume" type="range" min="0" max="1" step=".01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} className="min-w-0 flex-1 accent-cyan-300" />
        </div>

        </div>
        <div hidden={activeTab !== "caption"} tabIndex={0} aria-label="Caption controls" className="flex w-full min-w-0 min-h-0 flex-1 snap-x snap-mandatory flex-nowrap items-stretch gap-2 overflow-x-auto overflow-y-auto overscroll-x-contain overscroll-y-contain [scrollbar-width:thin] [-webkit-overflow-scrolling:touch]">
        <div className="flex w-[min(66vw,250px)] shrink-0 snap-start flex-col justify-center gap-1 rounded-lg border border-white/10 bg-black/20 p-1.5">
          <input
            value={displayedCaption}
            onChange={(event) => updateDisplayedCaption(event.target.value)}
            placeholder="Add caption overlay…"
            className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-[10px] outline-none focus:border-cyan-300/50"
          />
          <input
            aria-label="Caption color"
            type="color"
            value={captionColor}
            onChange={(event) => { setCaptionColor(event.target.value); setReadyExport(null); }}
            className="h-7 w-8 rounded border-0 bg-transparent"
          />
          <button
            onClick={() => { setBold((value) => !value); setReadyExport(null); }}
            className={"h-7 rounded-md border px-2 text-[10px] font-black " + (bold ? "border-cyan-300/40 text-cyan-200" : "border-white/10 text-white/60")}
            aria-label="Toggle bold caption"
          >
            B
          </button>
        </div>
        <div className="flex w-[min(60vw,220px)] shrink-0 snap-start items-center gap-1.5 rounded-lg border border-white/10 bg-black/20 p-1.5">
          <span className="w-16 text-[10px] text-white/50">Text size</span>
          <input
            type="range"
            min="14"
            max="48"
            value={fontSize}
            onChange={(event) => { setFontSize(Number(event.target.value)); setReadyExport(null); }}
            className="flex-1 accent-cyan-300"
          />
          <span className="w-7 text-right text-[10px]">{fontSize}</span>
        </div>
        <div className="flex w-[min(72vw,280px)] shrink-0 snap-start flex-col justify-center gap-1 rounded-lg border border-white/10 bg-black/20 p-2">
          <label className="flex items-center justify-between gap-2 text-[9px] text-white/60">Typeface<select aria-label="Caption typeface" value={captionFont} onChange={(event) => { setCaptionFont(event.target.value as CaptionFont); setReadyExport(null); }} className="min-w-0 flex-1 rounded border border-white/10 bg-[#080a12] px-2 py-1 text-[10px] text-white"><option value="sans">Modern Sans</option><option value="rounded">Rounded</option><option value="serif">Editorial Serif</option><option value="condensed">Impact</option><option value="mono">Mono</option></select></label>
          <div className="flex flex-wrap items-center gap-1"><button onClick={() => { setCaptionBackground((value) => !value); setReadyExport(null); }} aria-pressed={captionBackground} className={"rounded-md border px-2 py-1 text-[9px] font-bold " + (captionBackground ? "border-cyan-300/40 bg-cyan-300/10 text-cyan-100" : "border-white/10 text-white/60")}>Caption plate</button><button onClick={() => { setCaptionPos({ x: 50, y: 86 }); setReadyExport(null); }} className="rounded-md border border-white/10 px-2 py-1 text-[9px] text-white/70">Bottom center</button></div>
          <span className="text-[8px] leading-tight text-white/40">Drag the caption in the preview for fine positioning. Timed captions show one phrase at a time.</span>
        </div>

        </div>
        <div hidden={activeTab !== "speed"} tabIndex={0} aria-label="Speed controls" className="mt-0 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-start overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-1.5">
          <div className="mb-0.5 text-[10px] leading-none font-bold tracking-wider text-white/65">PLAYBACK SPEED</div>
          <div className="flex flex-wrap gap-1">{[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <button key={value} onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value; setReadyExport(null); }} className={"rounded-md border px-2 py-1.5 text-[11px] leading-none font-bold " + (speed === value ? "border-[#ff2e93] bg-[#ff2e93] text-white" : "border-white/10 bg-white/5 text-white/65")}>{value}x</button>)}</div>
          <p className="mt-0.5 text-[8px] leading-tight text-white/50">Speed follows through to preview, audio and export.</p>
        </div>
        <div hidden={activeTab !== "kit"} tabIndex={0} aria-label="Kit controls" className="mt-1 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-start overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-1 text-[10px] leading-none font-bold tracking-wider text-white/65">QUICK LOOKS</div>
          <div className="flex flex-wrap gap-1">{(["clean", "editorial", "punchy"] as const).map((kit) => <button key={kit} onClick={() => applyKit(kit)} className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px] leading-none font-bold uppercase tracking-wide text-white/80">{kit}</button>)}</div>
        </div>
        <div hidden={activeTab !== "motion"} tabIndex={0} aria-label="Motion controls" className="flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold text-cyan-100"><span>MOTION & KEYFRAMES</span><span className="text-white/45">{motionKeyframes.length} keys</span></div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
            {([["Scale", motionScale, setMotionScale, 50, 200, "%"], ["X position", motionX, setMotionX, -40, 40, "%"], ["Y position", motionY, setMotionY, -40, 40, "%"], ["Rotation", motionRotation, setMotionRotation, -180, 180, "°"], ["Opacity", motionOpacity, setMotionOpacity, 0, 100, "%"]] as const).map(([label, value, setter, min, max, unit]) => <label key={label} className="grid gap-0.5 text-[9px] leading-tight text-white/65">{label} · {value}{unit}<input aria-label={label} type="range" min={min} max={max} value={value} onChange={(event) => { setter(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-cyan-300" /></label>)}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1"><button onClick={() => { setMotionKeyframes((items) => [...items.filter((item) => Math.abs(item.time - playhead) > 0.04), { time: playhead, scale: motionScale, x: motionX, y: motionY, rotation: motionRotation, opacity: motionOpacity }].sort((a,b) => a.time-b.time)); setReadyExport(null); setMessage("Motion keyframe added at " + formatTime(playhead) + "."); }} disabled={!duration} className="rounded-md bg-cyan-300 px-2 py-1 text-[9px] font-bold text-slate-950 disabled:opacity-40">＋ Keyframe</button><button onClick={() => { setMotionKeyframes([]); setReadyExport(null); }} disabled={!motionKeyframes.length} className="rounded-md border border-white/10 px-2 py-1 text-[9px] text-white/70 disabled:opacity-40">Clear keys</button></div>
          <p className="text-[8px] leading-tight text-white/45">Values interpolate between timecoded keyframes in preview and export.</p>
        </div>
        <div hidden={activeTab !== "fx"} tabIndex={0} aria-label="FX controls" className="flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="text-[9px] leading-none font-bold text-cyan-100">FINISHING FX</div>
          <label className="grid gap-0 text-[9px] leading-tight text-white/65">Vignette · {vignette}%<input aria-label="Vignette" type="range" min="0" max="100" value={vignette} onChange={(event) => { setVignette(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" /></label>
          <label className="grid gap-0 text-[9px] leading-tight text-white/65">Fade / lifted whites · {fade}%<input aria-label="Fade" type="range" min="0" max="100" value={fade} onChange={(event) => { setFade(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" /></label>
          <p className="text-[8px] leading-tight text-white/45">Applied to live preview and rendered export.</p>
        </div>
        <div hidden={activeTab !== "audio"} tabIndex={0} aria-label="Audio controls" className="flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="flex items-center justify-between leading-none"><span className="text-[9px] leading-none font-bold text-cyan-100">AUDIO LAYERS · {audioTracks.length}/4</span><button onClick={() => audioFilesRef.current?.click()} disabled={!duration || audioLoading || exporting || audioTracks.length >= 4} className="rounded-md border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-[9px] font-bold text-cyan-100 disabled:opacity-40">{audioLoading ? "Loading…" : "+ Add"}</button></div>
          <div className="flex min-h-0 gap-1 overflow-x-auto overflow-y-hidden">{audioTracks.map((track) => <div key={track.id} className="flex w-[min(58vw,210px)] shrink-0 items-center gap-1 rounded-md bg-white/5 p-1"><span className="min-w-0 flex-1 truncate text-[8px] leading-tight">{track.name}</span><input aria-label={track.name + " gain"} type="range" min="0" max="2" step=".05" value={track.gain} onChange={(event) => updateAudioTrack(track.id, { gain: Number(event.target.value) })} className="w-16 accent-cyan-300" /><button onClick={() => removeAudioTrack(track.id)} aria-label={"Remove " + track.name} className="text-rose-300"><Trash2 size={13}/></button></div>)}</div>
          {!audioTracks.length && <p className="text-[7px] leading-[1.1] text-white/35">Add music, voice or sound effects. Trim and fade in Adjust.</p>}
        </div>
        <div hidden={activeTab !== "ai"} tabIndex={0} aria-label="AI tools and controls" className="relative flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-y-auto overscroll-y-contain [touch-action:pan-y] [scrollbar-width:thin] rounded-lg border border-white/10 bg-black/20 p-2 [&>*]:shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] leading-none font-bold text-cyan-100">✦ NEXORA AI DIRECTOR</div>
            <span className="shrink-0 rounded-full border border-cyan-300/20 px-1.5 py-0.5 text-[7px] leading-none text-cyan-100/80">HYBRID MODE</span>
          </div>
          <div className="flex flex-wrap gap-1">
            <button onClick={runSmartDirector} disabled={!duration || aiBusy} className="rounded-md bg-cyan-300 px-2 py-1 text-[8px] font-bold text-slate-950 disabled:opacity-40">Local analyze</button>
            <button onClick={() => requestCloudAi("edit")} disabled={!duration || aiBusy} className="rounded-md border border-cyan-300/30 bg-cyan-300/10 px-2 py-1 text-[8px] font-bold text-cyan-100 disabled:opacity-40">AI edit plan</button>
            <button onClick={() => applyKit(aiRecommendedKit)} disabled={!aiPlan || !duration || aiBusy} className="rounded-md border border-cyan-300/30 px-2 py-1 text-[8px] font-bold text-cyan-100 disabled:opacity-40">Apply look · {aiRecommendedKit}</button>
            <select aria-label="Translation language" value={aiLanguage} onChange={(event) => setAiLanguage(event.target.value)} disabled={aiBusy} className="min-w-0 rounded-md border border-white/10 bg-[#080a12] px-1.5 py-1 text-[8px] text-white/80">
              {["Swahili", "English", "French", "Arabic", "Spanish", "German", "Portuguese", "Hindi"].map((language) => <option key={language} value={language}>{language}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button onClick={() => void applyPortraitCutout()} disabled={aiBusy || portraitCutoutBusy || videoCutoutBusy || !duration} className="rounded-md border border-violet-300/30 bg-violet-300/10 px-1 py-1 text-center disabled:opacity-40"><div className="text-[8px] font-semibold leading-tight text-violet-100">{portraitCutoutBusy ? "Cutting out…" : "Portrait cutout"}</div><div className="text-[6px] leading-tight text-violet-100/70">Still · PNG</div></button>
            <button onClick={() => void runVideoCutout()} disabled={aiBusy || portraitCutoutBusy || videoCutoutBusy || !duration} className="rounded-md border border-violet-300/30 bg-violet-300/10 px-1 py-1 text-center disabled:opacity-40"><div className="text-[8px] font-semibold leading-tight text-violet-100">{videoCutoutBusy ? "Processing…" : "Video cutout"}</div><div className="text-[6px] leading-tight text-violet-100/70">Local · WebM</div></button>
            <button onClick={() => requestCloudAi("captions")} disabled={!duration || aiBusy} className="rounded-md border border-cyan-300/30 bg-cyan-300/10 px-1 py-1 text-center disabled:opacity-40"><div className="text-[8px] font-semibold leading-tight text-cyan-100">Auto captions</div><div className="text-[6px] leading-tight text-cyan-100/70">Groq · cloud</div></button>
            <button onClick={toggleVoiceEnhance} disabled={aiBusy} className={"rounded-md border px-1 py-1 text-center disabled:opacity-40 " + (voiceEnhanced ? "border-emerald-300/40 bg-emerald-300/10" : "border-white/10 bg-white/[0.03]")}><div className="text-[8px] font-semibold leading-tight text-white/75">Voice enhance</div><div className="text-[6px] leading-tight text-emerald-200/80">{voiceEnhanced ? "Added layers · ON" : "Added layers"}</div></button>
            <button onClick={() => { setGreenScreenEnabled((value) => !value); setReadyExport(null); setMessage(greenScreenEnabled ? "Green screen key disabled." : "Local green-screen key enabled. Adjust tolerance and softness below."); }} disabled={aiBusy} aria-pressed={greenScreenEnabled} className={"rounded-md border px-1 py-1 text-center disabled:opacity-40 " + (greenScreenEnabled ? "border-emerald-300/40 bg-emerald-300/10" : "border-white/10 bg-white/[0.03]")}><div className="text-[8px] font-semibold leading-tight text-white/75">Green screen</div><div className="text-[6px] leading-tight text-emerald-200/80">{greenScreenEnabled ? "Local key · ON" : "Chroma key · local"}</div></button>
            <button onClick={applyPhotoMotion} disabled={!duration || aiBusy} className="rounded-md border border-violet-300/30 bg-violet-300/10 px-1 py-1 text-center disabled:opacity-40"><div className="text-[8px] font-semibold leading-tight text-violet-100">Photo motion</div><div className="text-[6px] leading-tight text-violet-100/70">Ken Burns · local</div></button>
            <button onClick={() => requestCloudAi("translate")} disabled={!caption.trim() || aiBusy} className="rounded-md border border-cyan-300/30 bg-cyan-300/10 px-1 py-1 text-center disabled:opacity-40"><div className="text-[8px] font-semibold leading-tight text-cyan-100">Dual-language</div><div className="text-[6px] leading-tight text-cyan-100/70">Groq · cloud</div></button>
          </div>
          {greenScreenEnabled && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-md border border-emerald-300/20 bg-emerald-300/[0.05] p-2">
              <label className="col-span-2 flex items-center justify-between gap-2 text-[8px] text-emerald-100/80">Key colour
                <span className="flex items-center gap-2"><span className="text-white/45">{greenScreenKeyColor.toUpperCase()}</span><input aria-label="Green screen key colour" type="color" value={greenScreenKeyColor} onChange={(event) => { setGreenScreenKeyColor(event.target.value); setReadyExport(null); }} className="h-7 w-10 cursor-pointer rounded border border-white/15 bg-transparent p-0.5" /></span>
              </label>
              <label className="grid gap-1 text-[8px] text-emerald-100/80">Colour tolerance · {greenScreenThreshold}
                <input type="range" min="10" max="120" value={greenScreenThreshold} onChange={(event) => { setGreenScreenThreshold(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-emerald-300" />
              </label>
              <label className="grid gap-1 text-[8px] text-emerald-100/80">Edge softness · {greenScreenSoftness}
                <input type="range" min="1" max="100" value={greenScreenSoftness} onChange={(event) => { setGreenScreenSoftness(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-emerald-300" />
              </label>
              <p className="col-span-2 text-[7px] leading-tight text-white/45">Choose the backdrop colour with the picker. Lower tolerance preserves more similar shades; higher softness creates a gentler edge. Keying runs locally.</p>
            </div>
          )}
          {(portraitCutoutBusy || videoCutoutBusy) && <div className="flex items-center justify-between rounded-md border border-violet-300/20 bg-violet-300/[0.06] px-2 py-1 text-[8px] text-violet-100"><span className="min-w-0 truncate">{videoCutoutBusy ? "Video segmentation · " + videoCutoutProgress + "% · on this device" : "First run downloads the portrait model; inference stays on this device."}</span><button onClick={videoCutoutBusy ? cancelVideoCutout : cancelPortraitCutout} className="shrink-0 rounded border border-white/20 px-2 py-1">{videoCutoutBusy ? "Cancel" : "Discard"}</button></div>}
          <div className="flex items-center gap-2 rounded-md border border-violet-300/15 bg-violet-300/[0.04] px-2 py-1"><button onClick={() => videoCutoutBackgroundInputRef.current?.click()} disabled={videoCutoutBusy} className="rounded border border-violet-300/25 px-2 py-1 text-[8px] text-violet-100">Choose image / video</button><span className="min-w-0 flex-1 truncate text-[8px] text-white/55">{videoCutoutBackgroundName || "Default dark matte"}</span>{(videoCutoutBackground || videoCutoutBackgroundVideoRef.current) && <button onClick={() => { if (videoCutoutBackgroundUrlRef.current) URL.revokeObjectURL(videoCutoutBackgroundUrlRef.current); videoCutoutBackgroundUrlRef.current = null; videoCutoutBackgroundVideoRef.current?.pause(); videoCutoutBackgroundVideoRef.current = null; setVideoCutoutBackground(""); setVideoCutoutBackgroundName(""); videoCutoutBackgroundRef.current = null; }} disabled={videoCutoutBusy} className="text-[8px] text-rose-200">Clear</button>}<input ref={videoCutoutBackgroundInputRef} hidden type="file" accept="image/*,video/*" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (videoCutoutBackgroundUrlRef.current) URL.revokeObjectURL(videoCutoutBackgroundUrlRef.current); videoCutoutBackgroundRef.current = null; videoCutoutBackgroundVideoRef.current?.pause(); videoCutoutBackgroundVideoRef.current = null; const url = URL.createObjectURL(file); if (file.type.startsWith("video/")) { const backgroundVideo = document.createElement("video"); backgroundVideo.muted = true; backgroundVideo.loop = true; backgroundVideo.playsInline = true; backgroundVideo.preload = "auto"; backgroundVideo.onloadeddata = () => { videoCutoutBackgroundUrlRef.current = url; videoCutoutBackgroundVideoRef.current = backgroundVideo; setVideoCutoutBackground(url); setVideoCutoutBackgroundName(file.name + " · moving"); }; backgroundVideo.onerror = () => { URL.revokeObjectURL(url); setMessage("That background video could not be loaded."); }; backgroundVideo.src = url; backgroundVideo.load(); } else { const image = new Image(); image.onload = () => { videoCutoutBackgroundUrlRef.current = url; videoCutoutBackgroundRef.current = image; setVideoCutoutBackground(url); setVideoCutoutBackgroundName(file.name + " · still"); }; image.onerror = () => { URL.revokeObjectURL(url); setMessage("That background image could not be loaded."); }; image.src = url; } event.currentTarget.value = ""; }} /></div>
          <div className="flex items-center gap-2 rounded-md border border-violet-300/15 bg-violet-300/[0.04] px-2 py-1"><span className="text-[8px] text-violet-100/75">Video quality</span><select aria-label="Video cutout quality" value={videoCutoutQuality} onChange={(event) => setVideoCutoutQuality(event.target.value as "draft" | "standard" | "high")} disabled={videoCutoutBusy} className="min-w-0 flex-1 rounded border border-white/10 bg-[#080a12] px-1.5 py-1 text-[8px] text-white/80"><option value="draft">Draft · 360p · 4 fps</option><option value="standard">Standard · 540p · 8 fps</option><option value="high">High · 720p · 12 fps</option></select></div>
          {aiBusy ? <div className="flex items-center gap-2 rounded-md border border-cyan-300/20 bg-cyan-300/[0.06] px-2 py-1"><div className="min-w-0 flex-1"><div className="flex justify-between gap-2 text-[7px] text-cyan-100"><span className="truncate">{aiStage}</span><span className="tabular-nums">{Math.round(aiProgress)}%</span></div><div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-300 transition-[width]" style={{ width: aiProgress + "%" }} /></div></div><button onClick={cancelCloudAi} className="rounded-md border border-rose-300/30 px-2 py-1 text-[8px] font-bold text-rose-200">Cancel</button></div> : null}
          {aiPlan ? <pre className="max-h-8 overflow-auto whitespace-pre-wrap rounded-md bg-white/[0.04] p-1 text-[7px] leading-tight text-white/65">{aiPlan}</pre> : <p className="text-[7px] leading-tight text-white/40">AI captions, translation and edit plans use Groq only after consent. Portrait and video cutout run locally. Video cutout processes up to 15 seconds per pass, can replace the background with a still image or looping video. Segmentation runs in a dedicated worker. Audio export remains browser-dependent. The source remains unchanged.</p>}
          {aiConsentAction && <div className="absolute inset-0 z-30 grid place-items-center rounded-lg bg-[#05070d]/95 p-2 backdrop-blur-xl">
            <div role="dialog" aria-modal="true" aria-labelledby="nexora-ai-consent-title" className="w-full rounded-lg border border-cyan-300/25 bg-[#101522] p-2 shadow-2xl">
              <div id="nexora-ai-consent-title" className="text-[10px] font-bold text-cyan-100">Allow cloud AI processing?</div>
              <p className="mt-1 text-[8px] leading-tight text-white/65">{aiConsentAction === "captions" ? "NEXORA will extract only the video's audio on this device and send that audio to Groq to generate a transcript. The video frames are not uploaded." : aiConsentAction === "translate" ? "NEXORA will send the caption text shown in this editor to Groq for translation into " + aiLanguage + ". No media file is uploaded for translation." : "NEXORA will send only clip names, durations, aspect ratio and audio-layer count to Groq for an edit recommendation. No media frames or audio are uploaded."} This request is sent only after you approve it.</p>
              <label className="mt-2 flex items-start gap-1.5 text-[8px] leading-tight text-white/80"><input type="checkbox" checked={aiConsentChecked} onChange={(event) => setAiConsentChecked(event.target.checked)} className="mt-0.5 accent-cyan-300" /> I consent to send {aiConsentAction === "captions" ? "the extracted audio" : aiConsentAction === "translate" ? "this caption text" : "project metadata only"} to Groq for this request.</label>
              <div className="mt-2 flex justify-end gap-1.5"><button onClick={() => { setAiConsentAction(null); setAiConsentChecked(false); }} className="rounded-md border border-white/15 px-2 py-1 text-[8px] text-white/70">Not now</button><button onClick={() => void confirmCloudAiConsent()} disabled={!aiConsentChecked} className="rounded-md bg-cyan-300 px-2 py-1 text-[8px] font-bold text-slate-950 disabled:opacity-40">Continue</button></div>
            </div>
          </div>}
        </div>
        <div className="sr-only" aria-live="polite">{exporting ? "Rendering " + Math.round(exportPct) + "%" : notice || (readyExport ? "Export ready: " + readyExport.fileName : "")}</div>
      </section>
      <nav aria-label="Reels editing tools" className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] z-50 flex h-[44px] items-stretch gap-0.5 overflow-x-auto overflow-y-hidden border-t border-white/10 bg-[#0b0b0f]/95 px-0.5 backdrop-blur-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:bottom-0">
        {([
          ["clips", "🎞️", "Clips"], ["trim", "✂️", "Trim"], ["adjust", "🎛️", "Adjust"], ["caption", "🔤", "Caption"], ["speed", "⚡", "Speed"], ["motion", "◇", "Motion"], ["fx", "✧", "FX"], ["audio", "♫", "Audio"], ["kit", "📦", "Kit"], ["ai", "✦", "AI"],
        ] as const).map(([id, icon, label]) => <button key={id} onClick={() => { setActiveTab(id); setPanelExpanded(true); }} aria-pressed={activeTab === id} className={"flex min-w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold " + (activeTab === id ? "text-[#ff2e93]" : "text-white/45")}><span className="text-sm leading-none">{icon}</span>{label}</button>)}
      </nav>
    </main>
  );
}