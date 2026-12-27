import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  AudioLines,
  Check,
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Layers,
  LoaderCircle,
  Music2,
  Mic,
  Square,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  Settings2,
  Upload,
  Video,
  Volume2,
  X,
  Undo2,
  Redo2,
  Copy,
  Shapes,
  Captions,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import {
  createChronoProject,
  chooseChronoProjectForResume,
  type ChronoClip,
  type ChronoProject,
  type ChronoTrack,
  type ChronoTrackType,
  type ChronoEffectKind,
} from "@/lib/chrono-project";
import {
  createChronoHistory,
  pushChronoHistory,
  undoChronoHistory,
  redoChronoHistory,
  type ChronoHistory,
} from "@/lib/chrono-history";
import {
  getChronoAudioGain,
  getChronoClipRenderState,
  getChronoAudioEqValues,
  getChronoMaskClipPath,
  getChronoMaskImage,
  getChronoOverlayShapeClipPath,
  getChronoChromaKeyAlpha,
  getChronoClipFilter,
  getChronoPreviewEffectLayers,
} from "@/lib/chrono-render";
import {
  decodeChronoAudio,
  transcribeChronoAudio,
  splitChronoTranscript,
} from "@/lib/chrono-transcription";
import {
  loadChronoAsset,
  loadLocalChronoProject,
  loadCloudChronoProjects,
  listLocalChronoProjects,
  deleteChronoProject,
  saveChronoAsset,
  saveLocalChronoProject,
  syncChronoProject,
} from "@/lib/chrono-project-store";
import {
  exportChronoImage,
  exportChronoTimeline,
  saveChronoExportToDevice,
} from "@/lib/chrono-export";
import { readChronoHandoff, saveChronoReturn, type ChronoHandoff } from "./ChronoCreatorBridge";
import { removeChronoClips, splitChronoClipAt } from "@/lib/chrono-editing";
import { clampChronoFrame, chronoFrameToSeconds, chronoSecondsToFrame, getChronoTimelineEndFrame, getChronoClipKeyframeMarkers, getChronoKeyframeTimelineFrame } from "@/lib/chrono-timeline";
import { applyChronoCanvasMask } from "@/lib/chrono-mask";

const DEFAULT_TRACKS: ChronoTrack[] = [
  { id: "track-video", type: "video", name: "VIDEO 1", order: 0, muted: false, clips: [] },
  { id: "track-overlay", type: "overlay", name: "OVERLAYS", order: 1, muted: false, clips: [] },
  { id: "track-audio", type: "audio", name: "AUDIO 1", order: 2, muted: false, clips: [] },
];
const chronoPreviewAudioGraphs = new WeakMap<
  HTMLAudioElement,
  {
    context: AudioContext;
    nodes: { low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode };
  }
>();
const uid = () => crypto.randomUUID();
const formatTime = (value: number) => {
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
};

async function buildAudioWaveform(file: File): Promise<number[]> {
  if (file.size > 40 * 1024 * 1024 || typeof AudioContext === "undefined") return [];
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const channel = decoded.getChannelData(0);
    const buckets = 56;
    const peaks = Array.from({ length: buckets }, (_, index) => {
      const start = Math.floor((index / buckets) * channel.length);
      const end = Math.max(start + 1, Math.floor(((index + 1) / buckets) * channel.length));
      let peak = 0;
      for (let sample = start; sample < end; sample += 1)
        peak = Math.max(peak, Math.abs(channel[sample]));
      return Math.round(Math.min(1, peak) * 100) / 100;
    });
    return peaks;
  } catch {
    return [];
  } finally {
    await context.close().catch(() => undefined);
  }
}

function persistedProject(project: ChronoProject): ChronoProject {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({
        ...clip,
        src: clip.assetId && clip.src.startsWith("blob:") ? "asset://" + clip.assetId : clip.src,
      })),
    })),
  };
}

async function hydrateProject(project: ChronoProject): Promise<ChronoProject> {
  const tracks = await Promise.all(
    project.tracks.map(async (track) => ({
      ...track,
      clips: await Promise.all(
        track.clips.map(async (clip) => {
          if (!clip.assetId || !clip.src.startsWith("asset://")) return clip;
          const blob = await loadChronoAsset(project.ownerId, clip.assetId);
          return blob ? { ...clip, src: URL.createObjectURL(blob) } : clip;
        }),
      ),
    })),
  );
  return { ...project, tracks };
}

function supportsChrono4k(): boolean {
  if (typeof document === "undefined") return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;
  if (memory < 8) return false;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 3840;
    canvas.height = 2160;
    return canvas.width === 3840 && canvas.height === 2160 && Boolean(canvas.getContext("2d"));
  } catch {
    return false;
  }
}

export default function ChronoVideoWorkspace() {
  const [dockTab, setDockTab] = useState<
    "media" | "clip" | "transform" | "color" | "mask" | "fx" | "save"
  >("media");
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [overlaySheetOpen, setOverlaySheetOpen] = useState(false);
  const { user, ready } = useSession();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const replaceSelectedClipRef = useRef(false);
  const timelineTrackRef = useRef<HTMLDivElement | null>(null);
  const trimDragRef = useRef<{ clipId: string; edge: "start" | "end"; startX: number; start: number; end: number; duration: number; clipStart: number; speed: number } | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const [voiceoverRecording, setVoiceoverRecording] = useState(false);
  const audioPlayers = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioPlayerGraphs = useRef<Map<string, { context: AudioContext; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode; gain: GainNode }>>(new Map());
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewImageRef = useRef<HTMLImageElement | null>(null);
  const chromaPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [previewSourceRevision, setPreviewSourceRevision] = useState(0);
  const previewAudioContextRef = useRef<AudioContext | null>(null);
  const previewEqNodesRef = useRef<{
    low: BiquadFilterNode;
    mid: BiquadFilterNode;
    high: BiquadFilterNode;
  } | null>(null);
  const historyRef = useRef<ChronoHistory>(createChronoHistory());
  const [project, setProject] = useState<ChronoProject | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [selectedKeyframe, setSelectedKeyframe] = useState<{
    clipId: string; kind: "motion" | "effect"; time: number;
    property?: "opacity" | "scale" | "rotation" | "x" | "y"; layerId?: string;
  } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const playheadRef = useRef(playhead);
  playheadRef.current = playhead;
  const [playing, setPlaying] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [splitCompare, setSplitCompare] = useState(false);
  const [compareTime, setCompareTime] = useState(0);
  const compareVideoRef = useRef<HTMLVideoElement | null>(null);
  const [showSafeGuides, setShowSafeGuides] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Ready");
  const [syncStatus, setSyncStatus] = useState("SAVED");
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptionProgress, setTranscriptionProgress] = useState(0);
  const [exportQuality, setExportQuality] = useState<"standard" | "high" | "maximum">("high");
  const [handoff, setHandoff] = useState<ChronoHandoff | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<ChronoProject[]>([]);
  const [mediaItems, setMediaItems] = useState<
    Array<{ id: string; name: string; type: string; src: string }>
  >([]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const start = async () => {
      const handoffData = readChronoHandoff();
      setHandoff(handoffData);
      const projectId = new URLSearchParams(window.location.search).get("project");
      const activeStorageKey = "nexora-chrono-active:" + user.id;
      const activeProjectId = projectId ?? window.localStorage.getItem(activeStorageKey);
      const [localProjects, cloudProjects] = await Promise.all([
        listLocalChronoProjects(user.id).catch(() => []),
        loadCloudChronoProjects(user.id).catch(() => []),
      ]);
      let next = chooseChronoProjectForResume(user.id, localProjects, cloudProjects, activeProjectId);
      if (next) {
        window.localStorage.setItem(activeStorageKey, next.id);
        await saveLocalChronoProject(next).catch(() => undefined);
      }
      if (next) {
        next = await hydrateProject(next);
        setSelectedClipId(next.tracks.flatMap((track) => track.clips)[0]?.id ?? null);
        setSelectedClipIds(next.tracks.flatMap((track) => track.clips).slice(0, 1).map((clip) => clip.id));
        setMediaItems(
          next.tracks
            .flatMap((track) => track.clips)
            .map((clip) => ({
              id: clip.id,
              name: clip.name ?? clip.type,
              type: clip.type,
              src: clip.src,
            })),
        );
      }
      if (!next) {
        next = createChronoProject({
          id: uid(),
          ownerId: user.id,
          title: handoffData ? "Creator Studio edit" : "Untitled project",
          tracks: handoffData
            ? [
                {
                  ...DEFAULT_TRACKS[0],
                  clips: [
                    {
                      ...handoffData.clip,
                      type: handoffData.clip.type as ChronoClip["type"],
                      start: 0,
                    },
                  ],
                },
                ...DEFAULT_TRACKS.slice(1),
              ]
            : DEFAULT_TRACKS,
        });
        if (handoffData) {
          setMediaItems([
            {
              id: handoffData.clip.id,
              name: "Creator Studio media",
              type: handoffData.clip.type,
              src: handoffData.clip.src,
            },
          ]);
          setSelectedClipId(handoffData.clip.id);
          setSelectedClipIds([handoffData.clip.id]);
        }
      }
      // A Creator Studio handoff must be imported even when this account already
      // has a saved cloud project. Previously the existing project won and the
      // handed-off media was silently ignored.
      if (handoffData && next) {
        const alreadyImported = next.tracks.some((track) =>
          track.clips.some((clip) => clip.id === handoffData.clip.id),
        );
        if (!alreadyImported) {
          const target = next.tracks.find((track) => track.type === "video") ?? next.tracks[0];
          if (target) {
            const startAt = target.clips.reduce(
              (end, clip) => Math.max(end, clip.start + clip.duration),
              0,
            );
            const importedClip: ChronoClip = {
              ...handoffData.clip,
              type: handoffData.clip.type as ChronoClip["type"],
              start: startAt,
            };
            next = {
              ...next,
              tracks: next.tracks.map((track) =>
                track.id === target.id
                  ? { ...track, clips: [...track.clips, importedClip] }
                  : track,
              ),
              duration: Math.max(next.duration, startAt + importedClip.duration),
              updatedAt: Date.now(),
            };
          }
        }
        const imported = next.tracks.flatMap((track) => track.clips)
          .find((clip) => clip.id === handoffData.clip.id);
        if (imported) {
          setSelectedClipId(imported.id); setSelectedClipIds([imported.id]);
          setMediaItems((current) => current.some((item) => item.id === imported.id)
            ? current
            : [...current, {
                id: imported.id,
                name: "Creator Studio media",
                type: imported.type,
                src: imported.src,
              }]);
        }
      }
      if (handoffData?.clip.assetId && handoffData.clip.src.startsWith("asset://")) {
        const blob = await loadChronoAsset(user.id, handoffData.clip.assetId);
        if (blob) {
          const src = URL.createObjectURL(blob);
          next = {
            ...next,
            tracks: next.tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === handoffData.clip.id ? { ...clip, src } : clip,
              ),
            })),
          };
          setMediaItems([
            {
              id: handoffData.clip.id,
              name: "Creator Studio media",
              type: handoffData.clip.type,
              src,
            },
          ]);
        }
      }
      if (active) {
        window.localStorage.setItem("nexora-chrono-active:" + user.id, next.id);
        historyRef.current = createChronoHistory();
        setProject(next);
      }
    };
    void start().catch((error) =>
      setNotice(error instanceof Error ? error.message : "Could not open Chrono."),
    );
    return () => {
      active = false;
    };
  }, [user]);

  const frameRate = project?.frameRate ?? 30;
  const timelineEndFrame = project ? getChronoTimelineEndFrame(project.tracks, frameRate) : 0;
  useEffect(() => {
    if (!playing) return;
    const startFrame = chronoSecondsToFrame(playheadRef.current, frameRate);
    const endFrame = timelineEndFrame;
    if (startFrame >= endFrame) {
      setPlayhead(chronoFrameToSeconds(endFrame, frameRate));
      setPlaying(false);
      return;
    }
    const startedAt = performance.now();
    let animationFrame = 0;
    const tick = (now: number) => {
      const elapsedFrames = Math.floor(((now - startedAt) / 1000) * frameRate);
      const nextFrame = clampChronoFrame(startFrame + elapsedFrames, endFrame);
      setPlayhead(chronoFrameToSeconds(nextFrame, frameRate));
      if (nextFrame >= endFrame) {
        setPlaying(false);
        return;
      }
      animationFrame = window.requestAnimationFrame(tick);
    };
    animationFrame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [playing, timelineEndFrame, frameRate]);

  useEffect(() => {
    if (!project) return;
    const liveIds = new Set<string>();
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (clip.type !== "audio" || !clip.src) continue;
        liveIds.add(clip.id);
        let player = audioPlayers.current.get(clip.id);
        if (!player) {
          player = new Audio(clip.src);
          player.preload = "auto";
          audioPlayers.current.set(clip.id, player);
          if (typeof window.AudioContext === "function") {
            try {
              const context = new AudioContext();
              const source = context.createMediaElementSource(player);
              const low = context.createBiquadFilter();
              low.type = "lowshelf";
              low.frequency.value = 180;
              const mid = context.createBiquadFilter();
              mid.type = "peaking";
              mid.frequency.value = 1000;
              mid.Q.value = 0.8;
              const high = context.createBiquadFilter();
              high.type = "highshelf";
              high.frequency.value = 5000;
              const gain = context.createGain();
              source.connect(low);
              low.connect(mid);
              mid.connect(high);
              high.connect(gain);
              gain.connect(context.destination);
              audioPlayerGraphs.current.set(clip.id, { context, low, mid, high, gain });
            } catch {
              // Keep native audio playback available when Web Audio is unavailable.
            }
          }
        }
        const active =
          playing &&
          playhead >= clip.start &&
          playhead < clip.start + clip.duration &&
          !track.muted;
        player.volume = getChronoAudioGain(clip, playhead - clip.start, track.muted);
        const graph = audioPlayerGraphs.current.get(clip.id);
        if (graph) {
          const eq = getChronoAudioEqValues(clip.audioEq);
          graph.low.gain.value = eq.low;
          graph.mid.gain.value = eq.mid;
          graph.high.gain.value = eq.high;
          graph.gain.gain.value = getChronoAudioGain(clip, playhead - clip.start, track.muted);
          if (active && graph.context.state === "suspended") {
            void graph.context.resume().catch(() => undefined);
          }
        }
        if (active) {
          const target = clip.trim.start + (playhead - clip.start) * (clip.speed ?? 1);
          if (Number.isFinite(player.currentTime) && Math.abs(player.currentTime - target) > 0.45) {
            try {
              player.currentTime = target;
            } catch {
              /* metadata may still be loading */
            }
          }
          if (player.paused) void player.play().catch(() => undefined);
        } else if (!player.paused) {
          player.pause();
        }
      }
    }
    for (const [id, player] of audioPlayers.current) {
      if (!liveIds.has(id)) {
        player.pause();
        player.removeAttribute("src");
        audioPlayers.current.delete(id);
        const graph = audioPlayerGraphs.current.get(id);
        if (graph) {
          void graph.context.close().catch(() => undefined);
          audioPlayerGraphs.current.delete(id);
        }
      }
    }
  }, [project, playhead, playing]);

  useEffect(
    () => () => {
      for (const player of audioPlayers.current.values()) player.pause();
      audioPlayers.current.clear();
      for (const graph of audioPlayerGraphs.current.values()) {
        void graph.context.close().catch(() => undefined);
      }
      audioPlayerGraphs.current.clear();
    },
    [],
  );

  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video || selectedClip?.type !== "video") return;
    const offset = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start));
    const target = selectedClip.trim.start + offset * (selectedClip.speed ?? 1);
    if (Number.isFinite(video.duration) && Math.abs(video.currentTime - target) > 0.2) {
      try {
        video.currentTime = target;
      } catch {
        /* metadata may still be loading */
      }
    }
    video.playbackRate = selectedClip.speed ?? 1;
    if (playing && playhead >= selectedClip.start && playhead < selectedClip.start + selectedClip.duration) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
    const compareVideo = compareVideoRef.current;
    if (compareVideo && splitCompare && selectedClip.type === "video") {
      if (Number.isFinite(compareVideo.duration) && Math.abs(compareVideo.currentTime - target) > 0.2) {
        try { compareVideo.currentTime = target; } catch { /* metadata may still be loading */ }
      }
      compareVideo.playbackRate = selectedClip.speed ?? 1;
      if (playing) void compareVideo.play().catch(() => undefined);
      else compareVideo.pause();
    }
  }, [playing, playhead, splitCompare, project, selectedClipId]);

  useEffect(() => {
    if (!playing || !project) return;
    const active = project.tracks
      .flatMap((track) => track.clips)
      .find((clip) => playhead >= clip.start && playhead < clip.start + clip.duration && (clip.type === "video" || clip.type === "image" || clip.type === "text" || clip.type === "overlay"));
    if (active && active.id !== selectedClipId) { setSelectedClipId(active.id); if (!selectionMode) setSelectedClipIds([active.id]); }
  }, [playing, playhead, project, selectedClipId, selectionMode]);

  useEffect(() => {
    if (!project || !user) return;
    const stable = persistedProject(project);
    const timer = window.setTimeout(() => {
      void syncChronoProject(stable)
        .then((result) => {
          setSyncStatus(result.status === "synced" ? "SYNCED" : result.status.toUpperCase());
        })
        .catch(() => setSyncStatus("OFFLINE"));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [project, user]);

  useEffect(() => {
    if (!project || !user) return;
    const syncWhenOnline = () => {
      void syncChronoProject(persistedProject(project))
        .then((result) => {
          setSyncStatus(result.status === "synced" ? "SYNCED" : result.status.toUpperCase());
        })
        .catch(() => setSyncStatus("OFFLINE"));
    };
    window.addEventListener("online", syncWhenOnline);
    return () => window.removeEventListener("online", syncWhenOnline);
  }, [project, user]);

  const selectedClip = useMemo(
    () =>
      project?.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selectedClipId) ??
      null,
    [project, selectedClipId],
  );

  useEffect(() => {
    const clip = selectedClip;
    const canvas = chromaPreviewCanvasRef.current;
    if (!canvas || compareOriginal || !clip || (clip.type !== "image" && clip.type !== "video")) return;
    const hasChromaKey = Boolean(clip.chromaKey?.enabled);
    if (!hasChromaKey && layers.length === 0) {
      const empty = canvas.getContext("2d");
      empty?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const source = clip.type === "video" ? previewVideoRef.current : previewImageRef.current;
    if (!source) return;
    const sourceWidth = clip.type === "video"
      ? (source as HTMLVideoElement).videoWidth
      : (source as HTMLImageElement).naturalWidth;
    const sourceHeight = clip.type === "video"
      ? (source as HTMLVideoElement).videoHeight
      : (source as HTMLImageElement).naturalHeight;
    if (!sourceWidth || !sourceHeight) return;

    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(1.5, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(bounds.width * pixelRatio));
    const height = Math.max(1, Math.round(bounds.height * pixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext("2d", { willReadFrequently: hasChromaKey });
    if (!context) return;
    const baseCanvas = document.createElement("canvas");
    const baseContext = baseCanvas.getContext("2d", { willReadFrequently: hasChromaKey });
    const layerCanvas = document.createElement("canvas");
    const layerContext = layerCanvas.getContext("2d");
    const maskCanvas = document.createElement("canvas");
    const maskContext = maskCanvas.getContext("2d");
    if (!baseContext || !layerContext || !maskContext) return;
    baseCanvas.width = layerCanvas.width = maskCanvas.width = width;
    baseCanvas.height = layerCanvas.height = maskCanvas.height = height;

    let frame = 0;
    let active = true;
    let lastFrameTime = 0;
    const video = clip.type === "video" ? source as HTMLVideoElement : null;
    const draw = (timestamp = 0) => {
      if (!active) return;
      if (video && timestamp - lastFrameTime < 1000 / 24) {
        if (!video.paused && !video.ended) frame = requestAnimationFrame(draw);
        return;
      }
      lastFrameTime = timestamp;
      if (!video || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        context.clearRect(0, 0, width, height);
        context.filter = "none";
        context.globalCompositeOperation = "source-over";
        baseContext.clearRect(0, 0, width, height);
        baseContext.filter = "none";
        baseContext.globalCompositeOperation = "source-over";
        const scale = Math.min(width / sourceWidth, height / sourceHeight);
        const drawWidth = sourceWidth * scale;
        const drawHeight = sourceHeight * scale;
        const left = (width - drawWidth) / 2;
        const top = (height - drawHeight) / 2;
        try {
          baseContext.drawImage(source, left, top, drawWidth, drawHeight);
          if (hasChromaKey) {
            const pixels = baseContext.getImageData(0, 0, width, height);
            const key = clip.chromaKey!;
            for (let index = 0; index < pixels.data.length; index += 4) {
              pixels.data[index + 3] = Math.round(
                pixels.data[index + 3] * getChronoChromaKeyAlpha(
                  pixels.data[index], pixels.data[index + 1], pixels.data[index + 2],
                  key.color, key.tolerance, key.softness,
                ),
              );
            }
            baseContext.putImageData(pixels, 0, 0);
            context.drawImage(baseCanvas, 0, 0);
          }

          const activeLayers = getChronoPreviewEffectLayers(clip, Math.max(0, playheadRef.current - clip.start));
          for (const layer of activeLayers) {
            layerContext.clearRect(0, 0, width, height);
            layerContext.filter = "none";
            layerContext.globalCompositeOperation = "source-over";
            layerContext.drawImage(baseCanvas, 0, 0);

            applyChronoCanvasMask(layerContext, maskCanvas, maskContext, layer.mask, width, height);

            context.save();
            context.filter = layer.filter;
            context.globalAlpha = layer.opacity;
            context.globalCompositeOperation = layer.blendMode;
            context.drawImage(layerCanvas, 0, 0);
            context.restore();
          }
        } catch {
          active = false;
          context.clearRect(0, 0, width, height);
        }
      }
      if (video && !video.paused && !video.ended && active) frame = requestAnimationFrame(draw);
    };
    const handlePlay = () => {
      if (!frame && active) frame = requestAnimationFrame(draw);
    };
    const handlePause = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      lastFrameTime = 0;
      draw(performance.now());
    };
    video?.addEventListener("play", handlePlay);
    video?.addEventListener("pause", handlePause);
    draw();

    return () => {
      active = false;
      if (frame) cancelAnimationFrame(frame);
      video?.removeEventListener("play", handlePlay);
      video?.removeEventListener("pause", handlePause);
      context.clearRect(0, 0, width, height);
      baseCanvas.width = baseCanvas.height = 1;
      layerCanvas.width = layerCanvas.height = 1;
      maskCanvas.width = maskCanvas.height = 1;
    };
  }, [
    selectedClip,
    selectedClip?.src,
    selectedClip?.type,
    selectedClip?.chromaKey?.enabled,
    selectedClip?.chromaKey?.color,
    selectedClip?.chromaKey?.tolerance,
    selectedClip?.chromaKey?.softness,
    selectedClip?.effectLayers,
    selectedClip?.mask,
    compareOriginal,
    previewSourceRevision,
    selectedClip?.type === "image" ? playhead : 0,
  ]);

  const selectedRenderState = selectedClip
    ? getChronoClipRenderState(selectedClip, Math.max(0, playhead - selectedClip.start))
    : null;
  const selectedPreviewBaseFilter = selectedClip
    ? getChronoClipFilter({ ...selectedClip, effectLayers: [] }, Math.max(0, playhead - selectedClip.start))
    : "none";

  const overlayEffectPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayEffectPreviewScratchRef = useRef<{
    baseCanvas: HTMLCanvasElement;
    layerCanvas: HTMLCanvasElement;
    maskCanvas: HTMLCanvasElement;
  } | null>(null);

  useEffect(() => {
    const clip = selectedClip;
    const canvas = overlayEffectPreviewCanvasRef.current;
    if (!canvas || compareOriginal || !clip || !(clip.type === "text" || (clip.type === "overlay" && clip.shape))) return;
    const hasChromaKey = Boolean(clip.chromaKey?.enabled);
    const layers = getChronoPreviewEffectLayers(clip, Math.max(0, playhead - clip.start));
    if (!hasChromaKey && layers.length === 0) {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const bounds = canvas.getBoundingClientRect();
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext("2d", { willReadFrequently: hasChromaKey });
    if (!context) return;
    const scratch = overlayEffectPreviewScratchRef.current ?? {
      baseCanvas: document.createElement("canvas"),
      layerCanvas: document.createElement("canvas"),
      maskCanvas: document.createElement("canvas"),
    };
    overlayEffectPreviewScratchRef.current = scratch;
    const { baseCanvas, layerCanvas, maskCanvas } = scratch;
    const baseContext = baseCanvas.getContext("2d", { willReadFrequently: hasChromaKey });
    const layerContext = layerCanvas.getContext("2d");
    const maskContext = maskCanvas.getContext("2d");
    if (!baseContext || !layerContext || !maskContext) return;
    for (const target of [baseCanvas, layerCanvas, maskCanvas]) {
      if (target.width !== width) target.width = width;
      if (target.height !== height) target.height = height;
    }

    const applyMask = (target: CanvasRenderingContext2D, mask?: NonNullable<ChronoClip["mask"]>) => {
      applyChronoCanvasMask(target, maskCanvas, maskContext, mask, width, height);
    };

    baseContext.clearRect(0, 0, width, height);
    baseContext.filter = "none";
    baseContext.globalCompositeOperation = "source-over";
    if (clip.type === "text" && clip.text) {
      const style = clip.textStyle;
      const fontSize = Math.max(1, Math.round((style?.fontSize ?? 28) * (height / 420)));
      const lines = clip.text.split(/\\r?\\n/).slice(0, 8);
      const lineHeight = fontSize * 1.2;
      const paddingX = fontSize * 0.45;
      const paddingY = fontSize * 0.25;
      const maxWidth = Math.max(1, Math.round(width * 0.86));
      baseContext.font = "bold " + fontSize + "px system-ui, sans-serif";
      baseContext.textAlign = style?.align ?? "center";
      baseContext.textBaseline = "middle";
      const measuredWidth = Math.min(maxWidth, Math.max(...lines.map((line) => baseContext.measureText(line).width), 0));
      const boxWidth = Math.min(maxWidth, measuredWidth + paddingX * 2);
      const boxX = baseContext.textAlign === "left" ? 0 : baseContext.textAlign === "right" ? width - boxWidth : (width - boxWidth) / 2;
      const boxHeight = lines.length * lineHeight + paddingY * 2;
      if (style?.background && style.background !== "transparent") {
        baseContext.fillStyle = style.background;
        baseContext.fillRect(boxX, (height - boxHeight) / 2, boxWidth, boxHeight);
      }
      baseContext.fillStyle = style?.color ?? clip.color ?? "#ffffff";
      baseContext.shadowColor = "rgba(0,0,0,.8)";
      baseContext.shadowBlur = 12 * ratio;
      const textX = baseContext.textAlign === "left" ? paddingX : baseContext.textAlign === "right" ? width - paddingX : width / 2;
      lines.forEach((line, index) => baseContext.fillText(line, textX, height / 2 - boxHeight / 2 + paddingY + lineHeight / 2 + index * lineHeight, maxWidth - paddingX * 2));
      baseContext.shadowBlur = 0;
    } else if (clip.type === "overlay" && clip.shape) {
      const size = Math.max(1, Math.round(Math.min(width, height) * 0.24));
      const left = (width - size) / 2;
      const top = (height - size) / 2;
      baseContext.fillStyle = clip.color ?? "#22d3ee";
      if (clip.shape === "circle") {
        baseContext.beginPath();
        baseContext.arc(width / 2, height / 2, size / 2, 0, Math.PI * 2);
        baseContext.fill();
      } else if (clip.shape === "star") {
        baseContext.beginPath();
        for (let point = 0; point < 10; point += 1) {
          const radius = point % 2 === 0 ? size / 2 : size / 4;
          const angle = (Math.PI / 5) * point - Math.PI / 2;
          const x = width / 2 + Math.cos(angle) * radius;
          const y = height / 2 + Math.sin(angle) * radius;
          if (point === 0) baseContext.moveTo(x, y);
          else baseContext.lineTo(x, y);
        }
        baseContext.closePath();
        baseContext.fill();
      } else {
        baseContext.fillRect(left, top, size, size);
      }
    }

    if (hasChromaKey && clip.chromaKey) {
      const pixels = baseContext.getImageData(0, 0, width, height);
      const key = clip.chromaKey;
      for (let index = 0; index < pixels.data.length; index += 4) {
        pixels.data[index + 3] = Math.round(
          pixels.data[index + 3] * getChronoChromaKeyAlpha(
            pixels.data[index], pixels.data[index + 1], pixels.data[index + 2],
            key.color, key.tolerance, key.softness,
          ),
        );
      }
      baseContext.putImageData(pixels, 0, 0);
    }
    applyMask(baseContext, clip.mask);
    context.clearRect(0, 0, width, height);
    context.filter = getChronoClipFilter({ ...clip, effectLayers: [] }, Math.max(0, playhead - clip.start));
    context.globalCompositeOperation = "source-over";
    context.drawImage(baseCanvas, 0, 0);
    context.filter = "none";
    for (const layer of layers) {
      layerContext.clearRect(0, 0, width, height);
      layerContext.filter = "none";
      layerContext.globalCompositeOperation = "source-over";
      layerContext.drawImage(baseCanvas, 0, 0);
      applyMask(layerContext, layer.mask);
      context.filter = layer.filter;
      context.drawImage(layerCanvas, 0, 0);
      context.filter = "none";
    }
    // Keep the offscreen canvases alive between playhead updates. The compositor
    // runs on every animation frame for keyframed effects, so reallocating these
    // surfaces here would create avoidable garbage and GPU/CPU canvas churn.
  }, [selectedClip, selectedClip?.effectLayers, selectedClip?.mask, compareOriginal, playhead]);


  useEffect(() => {
    if (selectedClip && (selectedClip.type === "image" || selectedClip.type === "video")) {
      setDockTab("clip");
      setOverlaySheetOpen(false);
    } else if (selectedClip?.type === "audio") {
      setOverlaySheetOpen(false);
    }
  }, [selectedClip?.id, selectedClip?.type]);

  const updateProject = useCallback((updater: (current: ChronoProject) => ChronoProject) => {
    setProject((current) => {
      if (!current) return current;
      historyRef.current = pushChronoHistory(historyRef.current, current);
      return { ...updater(current), updatedAt: Date.now() };
    });
  }, []);

  const undoProject = useCallback(() => {
    setProject((current) => {
      if (!current) return current;
      const result = undoChronoHistory(historyRef.current, current);
      if (!result) return current;
      historyRef.current = result.history;
      return { ...result.project, updatedAt: Date.now() };
    });
  }, []);

  const redoProject = useCallback(() => {
    setProject((current) => {
      if (!current) return current;
      const result = redoChronoHistory(historyRef.current, current);
      if (!result) return current;
      historyRef.current = result.history;
      return { ...result.project, updatedAt: Date.now() };
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable='true']")
      )
        return;
      event.preventDefault();
      if (event.shiftKey) redoProject();
      else undoProject();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undoProject, redoProject]);

  useEffect(() => {
    const element = previewAudioRef.current;
    if (!element || selectedClip?.type !== "audio" || !window.AudioContext) return;
    let graph = chronoPreviewAudioGraphs.get(element);
    if (!graph) {
      const context = new AudioContext();
      const source = context.createMediaElementSource(element);
      const low = context.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 180;
      const mid = context.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1000;
      mid.Q.value = 0.8;
      const high = context.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 5000;
      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(context.destination);
      graph = { context, nodes: { low, mid, high } };
      chronoPreviewAudioGraphs.set(element, graph);
    }
    previewAudioContextRef.current = graph.context;
    previewEqNodesRef.current = graph.nodes;
    return () => {
      previewEqNodesRef.current = null;
      previewAudioContextRef.current = null;
    };
  }, [selectedClip?.id, selectedClip?.type]);

  useEffect(() => {
    const nodes = previewEqNodesRef.current;
    if (!nodes || selectedClip?.type !== "audio") return;
    const eq = getChronoAudioEqValues(selectedClip.audioEq);
    nodes.low.gain.value = eq.low;
    nodes.mid.gain.value = eq.mid;
    nodes.high.gain.value = eq.high;
  }, [selectedClip?.audioEq, selectedClip?.id, selectedClip?.type]);

  const updateClip = useCallback(
    (clipId: string, patch: Partial<ChronoClip>) => {
      updateProject((current) => ({
        ...current,
        tracks: current.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip)),
        })),
      }));
    },
    [updateProject],
  );

  const addEffectLayer = (kind: ChronoEffectKind) => {
    if (!selectedClip) return;
    updateClip(selectedClip.id, {
      effectLayers: [...(selectedClip.effectLayers ?? []), {
        id: uid(), kind, enabled: true, intensity: 0.5,
      }],
    });
  };

  const updateEffectLayer = (layerId: string, patch: Partial<NonNullable<ChronoClip["effectLayers"]>[number]>) => {
    if (!selectedClip) return;
    updateClip(selectedClip.id, {
      effectLayers: (selectedClip.effectLayers ?? []).map((layer) => layer.id === layerId ? { ...layer, ...patch } : layer),
    });
  };

  const moveEffectLayer = (layerId: string, direction: -1 | 1) => {
    if (!selectedClip) return;
    const layers = [...(selectedClip.effectLayers ?? [])];
    const index = layers.findIndex((layer) => layer.id === layerId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= layers.length) return;
    [layers[index], layers[next]] = [layers[next], layers[index]];
    updateClip(selectedClip.id, { effectLayers: layers });
  };

  const setEffectKeyframe = (layerId: string) => {
    const layer = selectedClip?.effectLayers?.find((item) => item.id === layerId);
    if (!selectedClip || !layer) return;
    const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start));
    const keyframes = [...(layer.keyframes ?? []).filter((frame) => Math.abs(frame.time - time) > 0.001), { time, intensity: layer.intensity }]
      .sort((a, b) => a.time - b.time);
    updateEffectLayer(layerId, { keyframes });
  };

  const importFiles = async (files: FileList | File[], audioOnly = false) => {
    if (!project || !user || busy) return;
    const imported = Array.from(files).filter((file) => audioOnly ? file.type.startsWith("audio/") : file.type.startsWith("image/") || file.type.startsWith("video/"));
    if (!imported.length) { setNotice("Choose supported photo, video or audio files."); return; }
    setBusy(true);
    try {
      const prepared = await Promise.all(imported.map(async (file) => {
        const id = uid(); const assetId = uid(); const src = URL.createObjectURL(file);
        const type: ChronoClip["type"] = file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : "video";
        const metadataPromise = type === "image" ? Promise.resolve(5) : new Promise<number>((resolve) => {
          const media = document.createElement(type === "audio" ? "audio" : "video"); media.preload = "metadata";
          media.onloadedmetadata = () => resolve(Number.isFinite(media.duration) ? media.duration : 5);
          media.onerror = () => resolve(5); media.src = src;
        });
        const [duration] = await Promise.all([metadataPromise, saveChronoAsset(user.id, assetId, file)]);
        const waveform = type === "audio" ? await buildAudioWaveform(file) : undefined;
        const clip: ChronoClip = { id, assetId, waveform, type, src, name: file.name, start: 0, duration: Math.max(1, duration), trim: { start: 0, end: Math.max(1, duration) }, aspectRatio: "9:16", filter: "original", volume: 1, opacity: 1, speed: 1 };
        return { clip, item: { id, name: file.name, type, src } };
      }));
      const clips = prepared.map((item) => item.clip);
      const items = prepared.map((item) => item.item);
      if (replaceSelectedClipRef.current && selectedClip && clips[0]) {
        const incoming = clips[0];
        const replaced: ChronoClip = {
          ...incoming, id: selectedClip.id, start: selectedClip.start,
          duration: incoming.duration, trim: { start: 0, end: incoming.duration },
          speed: selectedClip.speed ?? 1, filter: selectedClip.filter,
          adjustments: selectedClip.adjustments, transform: selectedClip.transform,
          mask: selectedClip.mask, chromaKey: selectedClip.chromaKey,
        };
        updateProject((current) => ({
          ...current,
          tracks: current.tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => clip.id === selectedClip.id ? replaced : clip),
          })),
          duration: Math.max(current.duration, selectedClip.start + incoming.duration),
        }));
        setMediaItems((current) => [...current.filter((item) => item.id !== selectedClip.id), { ...items[0], id: selectedClip.id }]);
        setSelectedClipId(selectedClip.id); setSelectedClipIds([selectedClip.id]);
        replaceSelectedClipRef.current = false;
        setNotice("Selected clip replaced · edits retained where compatible");
        return;
      }
      replaceSelectedClipRef.current = false;
      const targetType: ChronoTrackType = audioOnly ? "audio" : "video";
      updateProject((current) => {
        let tracks = [...current.tracks]; let target = tracks.find((track) => track.type === targetType);
        if (!target) { target = { id: uid(), type: targetType, name: targetType.toUpperCase() + " " + (tracks.length + 1), order: tracks.length, muted: false, clips: [] }; tracks.push(target); }
        let start = target.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
        const additions = clips.map((clip) => { const result = { ...clip, start }; start += clip.duration; return result; });
        tracks = tracks.map((track) => track.id === target?.id ? { ...track, clips: [...track.clips, ...additions] } : track);
        return { ...current, tracks, duration: Math.max(current.duration, start) };
      });
      setMediaItems((current) => [...current, ...items]); setSelectedClipId(clips[0]?.id ?? null); setSelectedClipIds(clips[0] ? [clips[0].id] : []);
      setNotice(String(clips.length) + " media item(s) imported");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Import failed. Your existing project is unchanged."); }
    finally { setBusy(false); }
  };


  const startVoiceover = async () => {
    if (voiceoverRecording) {
      voiceRecorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Microphone recording is not supported by this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) voiceChunksRef.current.push(event.data); };
      recorder.onerror = () => setNotice("Microphone recording failed. Check microphone permission and try again.");
      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(voiceChunksRef.current, { type });
        const extension = type.includes("mp4") ? "m4a" : "webm";
        voiceChunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        voiceRecorderRef.current = null;
        setVoiceoverRecording(false);
        if (blob.size) {
          const file = new File([blob], "NEXORA_Voiceover_" + new Date().toISOString().replace(/[:.]/g, "-") + "." + extension, { type });
          void importFiles([file], true);
          setNotice("Voiceover recorded · adding it to the audio track");
        } else {
          setNotice("No voiceover audio was captured.");
        }
      };
      recorder.start(250);
      setVoiceoverRecording(true);
      setNotice("Recording voiceover · tap Stop when finished");
    } catch (error) {
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      setNotice(error instanceof Error && error.name === "NotAllowedError" ? "Microphone permission denied. Allow microphone access to record." : "Could not start microphone recording.");
    }
  };

  useEffect(() => () => {
    if (voiceRecorderRef.current?.state === "recording") voiceRecorderRef.current.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const handleTrimPointerDown = (event: React.PointerEvent<HTMLSpanElement>, clip: ChronoClip, edge: "start" | "end") => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    trimDragRef.current = { clipId: clip.id, edge, startX: event.clientX, start: clip.trim.start, end: clip.trim.end, duration: clip.duration, clipStart: clip.start, speed: clip.speed ?? 1 };
  };

  const handleTrimPointerMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = trimDragRef.current;
    const width = timelineTrackRef.current?.getBoundingClientRect().width ?? 0;
    if (!drag || width <= 0) return;
    const delta = ((event.clientX - drag.startX) / width) * maxTime;
    if (drag.edge === "start") {
      const nextStart = Math.max(0, Math.min(drag.end - 0.1, drag.start + delta * drag.speed));
      const applied = (nextStart - drag.start) / drag.speed;
      updateClip(drag.clipId, { trim: { start: nextStart, end: drag.end }, start: drag.clipStart + applied, duration: Math.max(0.1, drag.duration - applied) });
    } else {
      const nextEnd = Math.max(drag.start + 0.1, Math.min(drag.end + drag.duration * drag.speed, drag.end + delta * drag.speed));
      const applied = (nextEnd - drag.end) / drag.speed;
      updateClip(drag.clipId, { trim: { start: drag.start, end: nextEnd }, duration: Math.max(0.1, drag.duration + applied) });
    }
  };

  const handleTrimPointerUp = (event: React.PointerEvent<HTMLSpanElement>) => {
    event.stopPropagation();
    trimDragRef.current = null;
  };

  const saveProject = async (): Promise<boolean> => {
    if (!project) return false;
    setBusy(true);
    setSyncStatus("SYNCING");
    try {
      const stable = persistedProject(project);
      window.localStorage.setItem("nexora-chrono-active:" + user.id, stable.id);
      await saveLocalChronoProject(stable);
      const result = await syncChronoProject(stable);
      setSyncStatus(result.status === "synced" ? "SYNCED" : result.status.toUpperCase());
      setNotice(
        result.status === "synced"
          ? "Saved on this device and synced to your account"
          : result.status === "conflict"
            ? "Cloud conflict — both versions preserved"
            : "Saved locally · cloud sync pending",
      );
      return result.status !== "conflict";
    } catch (error) {
      setSyncStatus("OFFLINE");
      setNotice(error instanceof Error ? error.message : "Could not save project.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startFreshProject = () => {
    if (!user) return;
    const fresh = createChronoProject({ id: uid(), ownerId: user.id, title: "Untitled project", tracks: DEFAULT_TRACKS });
    window.localStorage.setItem("nexora-chrono-active:" + user.id, fresh.id);
    historyRef.current = createChronoHistory();
    setProject(fresh); setSelectedClipId(null); setSelectedClipIds([]); setSelectionMode(false); setPlayhead(0); setPlaying(false); setMediaItems([]); setHandoff(null);
    setSyncStatus("SYNCING");
    setNotice("New timeline created · saving empty project");
    void saveLocalChronoProject(fresh)
      .then(() => syncChronoProject(fresh))
      .then((result) => {
        if (window.localStorage.getItem("nexora-chrono-active:" + user.id) !== fresh.id) return;
        setSyncStatus(result.status === "synced" ? "SYNCED" : result.status.toUpperCase());
        setNotice(result.status === "synced" ? "New empty timeline saved · ready for media" : "New timeline saved on this device · cloud sync pending");
      })
      .catch((error) => {
        setSyncStatus("OFFLINE");
        setNotice(error instanceof Error ? error.message : "New timeline could not be saved locally.");
      });
  };

  const openSavedProjects = async () => {
    if (!user) return;
    setDraftsOpen(true);
    const [local, cloud] = await Promise.all([listLocalChronoProjects(user.id).catch(() => []), loadCloudChronoProjects(user.id).catch(() => [])]);
    const merged = new Map<string, ChronoProject>();
    [...local, ...cloud].filter((item) => item.tracks.some((track) => track.clips.length > 0)).forEach((item) => { const previous = merged.get(item.id); if (!previous || item.updatedAt > previous.updatedAt) merged.set(item.id, item); });
    setSavedProjects([...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt));
  };

  const openSavedProject = async (saved: ChronoProject) => {
    if (!user || saved.ownerId !== user.id) return;
    setBusy(true);
    try {
      const local = await loadLocalChronoProject(user.id, saved.id);
      const opened = await hydrateProject(local ?? saved);
      window.localStorage.setItem("nexora-chrono-active:" + user.id, opened.id);
      setProject(opened); setSelectedClipId(opened.tracks.flatMap((track) => track.clips)[0]?.id ?? null); setSelectedClipIds(opened.tracks.flatMap((track) => track.clips).slice(0, 1).map((clip) => clip.id));
      setMediaItems(opened.tracks.flatMap((track) => track.clips).filter((clip) => clip.src).map((clip) => ({ id: clip.id, name: clip.name ?? clip.type, type: clip.type, src: clip.src })));
      setPlayhead(0); setPlaying(false); historyRef.current = createChronoHistory(); setDraftsOpen(false);
      setNotice("Draft opened · " + opened.title);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not open this draft."); }
    finally { setBusy(false); }
  };

  const permanentlyDeleteDraft = async (saved: ChronoProject) => {
    if (!user || saved.ownerId !== user.id) return;
    try { await deleteChronoProject(user.id, saved.id); setSavedProjects((current) => current.filter((item) => item.id !== saved.id)); setNotice("Draft permanently deleted"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Could not delete this draft."); }
  };

  const saveAndClear = async () => {
    if (await saveProject()) startFreshProject();
  };

  const exportSelected = async (format: "jpg" | "png" | "webm") => {
    if (!project || !selectedClip) return;
    setBusy(true);
    try {
      await saveLocalChronoProject(persistedProject(project));
      const result = format === "webm"
        ? await exportChronoTimeline(project, { quality: exportQuality })
        : await exportChronoImage(selectedClip, { width: project.width, height: project.height, format: format === "png" ? "image/png" : "image/jpeg", quality: exportQuality === "standard" ? 0.72 : exportQuality === "high" ? 0.9 : 1 });
      if (!result.blob.size) throw new Error("The export is empty. Your project has been kept.");
      const saved = await saveChronoExportToDevice(result, selectedClip.name?.replace(/\.[^.]+$/, "") || "nexora-chrono");
      startFreshProject();
      setNotice(saved === "saved" ? "Export saved · workspace cleared for a new edit" : "Export download started · workspace cleared for a new edit");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") setNotice("Save cancelled · your project is unchanged");
      else setNotice(error instanceof Error ? error.message : "Export failed.");
    } finally { setBusy(false); }
  };

  const returnToCreator = async () => {
    if (!project || !selectedClip || !handoff || !user) { setNotice("Open Chrono from Creator Studio to return an edited clip."); return; }
    if (selectedClip.type !== "image" && selectedClip.type !== "video") { setNotice("Select a photo or video to return to Creator Studio."); return; }
    setBusy(true);
    try {
      await saveLocalChronoProject(persistedProject(project));
      setNotice("Rendering the selected clip for Creator Studio…");
      const outputProject: ChronoProject = {
        ...project,
        duration: selectedClip.duration,
        tracks: project.tracks.map((track) => ({
          ...track,
          clips: track.clips
            .filter((clip) => clip.id === selectedClip.id)
            .map((clip) => ({ ...clip, start: 0 })),
        })),
      };
      const output = selectedClip.type === "image"
        ? await exportChronoImage(selectedClip, { width: project.width, height: project.height, format: "image/png", quality: 0.96 })
        : await exportChronoTimeline(outputProject, { quality: exportQuality });
      if (!output.blob.size) throw new Error("The edited export is empty. Your timeline has been kept.");
      const assetId = uid();
      await saveChronoAsset(user.id, assetId, output.blob);
      saveChronoReturn(handoff, { id: selectedClip.id, assetId, type: selectedClip.type, src: "asset://" + assetId, aspectRatio: selectedClip.aspectRatio, trim: { start: 0, end: selectedClip.duration }, filter: "original", duration: selectedClip.duration, start: 0 }, handoff.draftId + ":" + selectedClip.id + ":" + assetId);
      startFreshProject();
      await navigate({ to: "/create" });
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not return the edited export to Creator Studio."); }
    finally { setBusy(false); }
  };

  if (!ready)
    return (
      <div className="grid min-h-[60vh] place-items-center text-sm text-slate-400">
        <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
        Loading account…
      </div>
    );
  if (!user)
    return (
      <div className="grid min-h-[70vh] place-items-center bg-[#080b12] p-6 text-center text-white">
        <div>
          <Film className="mx-auto mb-3 h-10 w-10 text-cyan-300" />
          <h1 className="text-xl font-semibold">Sign in to use Chrono Editor</h1>
          <p className="mt-2 text-sm text-slate-400">
            Your projects are private to your NEXORA account.
          </p>
          <Button className="mt-4" onClick={() => void navigate({ to: "/auth" })}>
            Sign in
          </Button>
        </div>
      </div>
    );
  if (!project)
    return (
      <div className="grid min-h-[60vh] place-items-center text-sm text-slate-400">
        <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
        Opening Chrono…
      </div>
    );

  const tracks = [...project.tracks].sort((a, b) => a.order - b.order);
  const maxTime = Math.max(10, chronoFrameToSeconds(timelineEndFrame, frameRate));
  const transcribeSelectedClip = async () => {
    if (!selectedClip || (selectedClip.type !== "video" && selectedClip.type !== "audio")) {
      setNotice("Select a video or audio clip to create captions.");
      return;
    }
    setTranscribing(true);
    setTranscriptionProgress(0);
    try {
      setNotice(
        "Preparing audio. First use downloads the speech model; your audio stays on this device.",
      );
      const response = await fetch(selectedClip.src);
      if (!response.ok) throw new Error("The selected media could not be read for transcription.");
      const audio = await decodeChronoAudio(await response.blob());
      const transcript = await transcribeChronoAudio(audio, (progress) => {
        setTranscriptionProgress(progress.value);
        setNotice(progress.label + (progress.value ? ` · ${progress.value}%` : "…"));
      });
      const captions = splitChronoTranscript(
        transcript,
        selectedClip.start,
        selectedClip.start + selectedClip.duration,
        selectedClip.trim.start,
      );
      if (!captions.length) throw new Error("No speech was detected in this clip.");
      const captionClips: ChronoClip[] = captions.map((caption) => ({
        id: uid(),
        type: "text",
        src: "",
        text: caption.text,
        name: "Auto caption",
        start: caption.start,
        duration: caption.duration,
        trim: { start: 0, end: caption.duration },
        filter: "original",
        opacity: 1,
        textStyle: {
          color: "#ffffff",
          background: "rgba(0,0,0,0.65)",
          fontSize: 22,
          align: "center",
        },
      }));
      updateProject((current) => {
        const existing = current.tracks.find((track) => track.type === "text");
        if (existing)
          return {
            ...current,
            tracks: current.tracks.map((track) =>
              track.id === existing.id
                ? { ...track, clips: [...track.clips, ...captionClips] }
                : track,
            ),
          };
        return {
          ...current,
          tracks: [
            ...current.tracks,
            {
              id: uid(),
              type: "text",
              name: "CAPTIONS",
              order: current.tracks.length,
              muted: false,
              clips: captionClips,
            },
          ],
        };
      });
      setSelectedClipId(captionClips[0].id);
      setNotice(
        `Created ${captionClips.length} captions on your device. Review wording and timing before export.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Speech transcription could not be completed.",
      );
    } finally {
      setTranscribing(false);
      setTranscriptionProgress(0);
    }
  };

  const addTitle = () => {
    const id = uid();
    const clip: ChronoClip = {
      id,
      type: "text",
      src: "",
      text: "Your title",
      name: "Title",
      start: playhead,
      duration: 5,
      trim: { start: 0, end: 5 },
      filter: "original",
      opacity: 1,
    };
    updateProject((current) => {
      const existing = current.tracks.find((track) => track.type === "text");
      if (existing)
        return {
          ...current,
          tracks: current.tracks.map((track) =>
            track.id === existing.id ? { ...track, clips: [...track.clips, clip] } : track,
          ),
          duration: Math.max(current.duration, playhead + 5),
        };
      return {
        ...current,
        tracks: [
          ...current.tracks,
          {
            id: uid(),
            type: "text",
            name: "TITLES",
            order: current.tracks.length,
            muted: false,
            clips: [clip],
          },
        ],
        duration: Math.max(current.duration, playhead + 5),
      };
    });
    setSelectedClipId(id);
  };

  const addCaption = () => {
    const id = uid();
    const clip: ChronoClip = {
      id,
      type: "text",
      src: "",
      text: "Type your caption",
      name: "Caption",
      caption: true,
      textStyle: {
        fontSize: 26,
        color: "#ffffff",
        background: "rgba(0,0,0,0.72)",
        align: "center",
      },
      start: playhead,
      duration: 4,
      trim: { start: 0, end: 4 },
      filter: "original",
      opacity: 1,
    };
    updateProject((current) => {
      const existing = current.tracks.find((track) => track.type === "text");
      if (existing)
        return {
          ...current,
          tracks: current.tracks.map((track) =>
            track.id === existing.id ? { ...track, clips: [...track.clips, clip] } : track,
          ),
          duration: Math.max(current.duration, playhead + 4),
        };
      return {
        ...current,
        tracks: [
          ...current.tracks,
          {
            id: uid(),
            type: "text",
            name: "CAPTIONS",
            order: current.tracks.length,
            muted: false,
            clips: [clip],
          },
        ],
        duration: Math.max(current.duration, playhead + 4),
      };
    });
    setSelectedClipId(id);
    setNotice("Caption added to timeline");
  };

  const addTrack = (type: ChronoTrackType) =>
    updateProject((current) => ({
      ...current,
      tracks: [
        ...current.tracks,
        {
          id: uid(),
          type,
          name: type.toUpperCase() + " " + (current.tracks.length + 1),
          order: current.tracks.length,
          muted: false,
          clips: [],
        },
      ],
    }));

  const addShape = () => {
    const id = uid();
    const clip: ChronoClip = {
      id,
      type: "overlay",
      src: "",
      name: "Circle shape",
      shape: "circle",
      color: "#22d3ee",
      start: playhead,
      duration: 5,
      trim: { start: 0, end: 5 },
      filter: "original",
      opacity: 1,
    };
    updateProject((current) => {
      const existing = current.tracks.find((track) => track.type === "overlay");
      if (existing)
        return {
          ...current,
          tracks: current.tracks.map((track) =>
            track.id === existing.id ? { ...track, clips: [...track.clips, clip] } : track,
          ),
          duration: Math.max(current.duration, playhead + 5),
        };
      return {
        ...current,
        tracks: [
          ...current.tracks,
          {
            id: uid(),
            type: "overlay",
            name: "OVERLAYS",
            order: current.tracks.length,
            muted: false,
            clips: [clip],
          },
        ],
        duration: Math.max(current.duration, playhead + 5),
      };
    });
    setSelectedClipId(id);
  };

  const addSticker = () => {
    const id = uid();
    const clip: ChronoClip = {
      id,
      type: "text",
      src: "",
      name: "Sticker",
      text: "✨",
      color: "#fef08a",
      start: playhead,
      duration: 4,
      trim: { start: 0, end: 4 },
      filter: "original",
      opacity: 1,
    };
    updateProject((current) => {
      const existing = current.tracks.find((track) => track.type === "text");
      return {
        ...current,
        tracks: existing
          ? current.tracks.map((track) =>
              track.id === existing.id ? { ...track, clips: [...track.clips, clip] } : track,
            )
          : [
              ...current.tracks,
              {
                id: uid(),
                type: "text",
                name: "TITLES",
                order: current.tracks.length,
                muted: false,
                clips: [clip],
              },
            ],
        duration: Math.max(current.duration, playhead + 4),
      };
    });
    setSelectedClipId(id);
  };

  const moveTrack = (trackId: string, direction: -1 | 1) => {
    updateProject((current) => {
      const orderedTracks = [...current.tracks].sort((a, b) => a.order - b.order);
      const index = orderedTracks.findIndex((track) => track.id === trackId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= orderedTracks.length) return current;
      [orderedTracks[index], orderedTracks[nextIndex]] = [
        orderedTracks[nextIndex],
        orderedTracks[index],
      ];
      return { ...current, tracks: orderedTracks.map((track, order) => ({ ...track, order })) };
    });
  };

  const duplicateTrack = (trackId: string) => {
    updateProject((current) => {
      const source = current.tracks.find((track) => track.id === trackId);
      if (!source) return current;
      const duplicate: ChronoTrack = {
        ...source,
        id: uid(),
        name: source.name + " copy",
        order: current.tracks.length,
        clips: source.clips.map((clip) => ({
          ...clip,
          id: uid(),
          start: clip.start + clip.duration,
          keyframes: clip.keyframes?.map((keyframe) => ({ ...keyframe })),
        })),
      };
      return { ...current, tracks: [...current.tracks, duplicate] };
    });
  };

  const deleteTrack = (trackId: string) => {
    const track = project?.tracks.find((item) => item.id === trackId);
    if (track?.clips.some((clip) => clip.id === selectedClipId)) setSelectedClipId(null);
    updateProject((current) => ({
      ...current,
      tracks: current.tracks
        .filter((item) => item.id !== trackId)
        .map((item, order) => ({ ...item, order })),
    }));
  };

  const splitClipAt = (clipId: string) => {
    const clip = project?.tracks.flatMap((track) => track.clips).find((item) => item.id === clipId);
    if (!clip) return;
    const playheadInside = playhead >= clip.start + 0.1 && playhead <= clip.start + clip.duration - 0.1;
    const splitAt = playheadInside ? playhead : clip.start + clip.duration / 2;
    const rightId = uid();
    const pieces = splitChronoClipAt(clip, splitAt, rightId);
    if (!pieces) { setNotice("This clip is too short to split."); return; }
    updateProject((current) => ({
      ...current,
      tracks: current.tracks.map((track) => ({
        ...track,
        clips: track.clips.flatMap((item) => item.id === clipId ? pieces : [item]),
      })),
    }));
    setPlayhead(splitAt);
    setSelectedClipId(rightId);
    setSelectedClipIds([rightId]);
    setNotice(playheadInside ? "Clip split at the playhead" : "Playhead was outside the clip · split at its midpoint");
  };

  const splitSelectedClip = () => {
    if (selectedClip) splitClipAt(selectedClip.id);
  };

  const removeTimelineClips = async (clipIds: string[]) => {
    if (!project || !clipIds.length || busy) return;
    const existingIds = new Set(project.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
    const idsToRemove = clipIds.filter((id) => existingIds.has(id));
    if (!idsToRemove.length) {
      setSelectedClipId(null);
      setSelectedClipIds([]);
      setSelectionMode(false);
      setNotice("Those clips are already removed from this timeline");
      return;
    }
    const removed = new Set(idsToRemove);
    const nextTracks = removeChronoClips(project.tracks, idsToRemove);
    const remainingClips = nextTracks.flatMap((track) => track.clips);
    const nextProject: ChronoProject = {
      ...project,
      tracks: nextTracks,
      duration: Math.max(0, ...remainingClips.map((clip) => clip.start + clip.duration)),
      updatedAt: Date.now(),
    };
    historyRef.current = pushChronoHistory(historyRef.current, project);
    setProject(nextProject);
    setMediaItems((items) => items.filter((item) => !removed.has(item.id)));
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setSelectionMode(false);
    setBusy(true);
    setSyncStatus("SYNCING");
    setNotice("Deleting " + idsToRemove.length + " clip(s) · saving timeline");
    try {
      const stable = persistedProject(nextProject);
      window.localStorage.setItem("nexora-chrono-active:" + user.id, stable.id);
      await saveLocalChronoProject(stable);
      let result = await syncChronoProject(stable);
      if (result.status === "conflict") {
        const retryProject = {
          ...stable,
          updatedAt: Math.max(Date.now(), result.conflict.remote.updatedAt + 1),
        };
        await saveLocalChronoProject(retryProject);
        result = await syncChronoProject(retryProject);
      }
      setSyncStatus(result.status === "synced" ? "SYNCED" : result.status.toUpperCase());
      setNotice(
        result.status === "synced"
          ? "Deleted " + idsToRemove.length + " clip(s) · timeline saved"
          : "Deleted " + idsToRemove.length + " clip(s) · saved on this device, cloud sync pending",
      );
    } catch (error) {
      setSyncStatus("OFFLINE");
      setNotice(error instanceof Error ? error.message : "Clip deletion could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const removeSelectedClips = () => {
    void removeTimelineClips(selectedClipIds);
  };

  const duplicateSelectedClip = () => {
    if (!selectedClip) return;
    const duplicateId = uid();
    updateProject((current) => ({
      ...current,
      tracks: current.tracks.map((track) =>
        track.clips.some((clip) => clip.id === selectedClip.id)
          ? {
              ...track,
              clips: [
                ...track.clips,
                {
                  ...selectedClip,
                  id: duplicateId,
                  name: (selectedClip.name || "Clip") + " copy",
                  start: selectedClip.start + selectedClip.duration,
                  keyframes: selectedClip.keyframes?.map((keyframe) => ({ ...keyframe })),
                },
              ],
            }
          : track,
      ),
      duration: Math.max(current.duration, selectedClip.start + selectedClip.duration * 2),
    }));
    setSelectedClipId(duplicateId);
  };


  const selectKeyframeAtTime = (clip: ChronoClip, time: number) => {
    const motion = (clip.keyframes ?? []).find((frame) => Math.abs(frame.time - time) < 0.001);
    if (motion) {
      setSelectedKeyframe({ clipId: clip.id, kind: "motion", time: motion.time, property: motion.property });
      return;
    }
    const effectLayer = (clip.effectLayers ?? []).find((layer) =>
      (layer.keyframes ?? []).some((frame) => Math.abs(frame.time - time) < 0.001),
    );
    const effectFrame = effectLayer?.keyframes?.find((frame) => Math.abs(frame.time - time) < 0.001);
    if (effectLayer && effectFrame) setSelectedKeyframe({ clipId: clip.id, kind: "effect", time: effectFrame.time, layerId: effectLayer.id });
    else setSelectedKeyframe(null);
  };

  const updateSelectedKeyframe = (patch: { time?: number; value?: number }) => {
    if (!selectedClip || !selectedKeyframe || selectedKeyframe.clipId !== selectedClip.id) return;
    const nextTime = Math.max(0, Math.min(selectedClip.duration, patch.time ?? selectedKeyframe.time));
    if (selectedKeyframe.kind === "motion" && selectedKeyframe.property) {
      const frames = [...(selectedClip.keyframes ?? [])];
      const index = frames.findIndex((frame) => frame.property === selectedKeyframe.property && Math.abs(frame.time - selectedKeyframe.time) < 0.001);
      if (index < 0) return;
      const duplicate = frames.findIndex((frame, i) => i !== index && frame.property === selectedKeyframe.property && Math.abs(frame.time - nextTime) < 0.001);
      if (duplicate >= 0) frames.splice(duplicate, 1);
      const currentIndex = frames.findIndex((frame) => frame.property === selectedKeyframe.property && Math.abs(frame.time - selectedKeyframe.time) < 0.001);
      if (currentIndex < 0) return;
      frames[currentIndex] = { ...frames[currentIndex], time: nextTime, value: patch.value ?? frames[currentIndex].value };
      frames.sort((a, b) => a.time - b.time);
      updateClip(selectedClip.id, { keyframes: frames });
    } else if (selectedKeyframe.layerId) {
      const layer = selectedClip.effectLayers?.find((item) => item.id === selectedKeyframe.layerId);
      if (!layer) return;
      const frames = [...(layer.keyframes ?? [])];
      const index = frames.findIndex((frame) => Math.abs(frame.time - selectedKeyframe.time) < 0.001);
      if (index < 0) return;
      const duplicate = frames.findIndex((frame, i) => i !== index && Math.abs(frame.time - nextTime) < 0.001);
      if (duplicate >= 0) frames.splice(duplicate, 1);
      const currentIndex = frames.findIndex((frame) => Math.abs(frame.time - selectedKeyframe.time) < 0.001);
      if (currentIndex < 0) return;
      frames[currentIndex] = { ...frames[currentIndex], time: nextTime, intensity: Math.max(0, Math.min(1, patch.value ?? frames[currentIndex].intensity)) };
      frames.sort((a, b) => a.time - b.time);
      updateEffectLayer(selectedKeyframe.layerId, { keyframes: frames });
    }
    setSelectedKeyframe({ ...selectedKeyframe, time: nextTime });
  };

  const removeSelectedKeyframe = () => {
    if (!selectedClip || !selectedKeyframe || selectedKeyframe.clipId !== selectedClip.id) return;
    if (selectedKeyframe.kind === "motion" && selectedKeyframe.property) {
      updateClip(selectedClip.id, { keyframes: (selectedClip.keyframes ?? []).filter((frame) =>
        !(frame.property === selectedKeyframe.property && Math.abs(frame.time - selectedKeyframe.time) < 0.001),
      ) });
    } else if (selectedKeyframe.layerId) {
      const layer = selectedClip.effectLayers?.find((item) => item.id === selectedKeyframe.layerId);
      if (layer) updateEffectLayer(layer.id, { keyframes: (layer.keyframes ?? []).filter((frame) => Math.abs(frame.time - selectedKeyframe.time) >= 0.001) });
    }
    setSelectedKeyframe(null);
  };

  const setClipKeyframes = () => {
    if (!selectedClip) return;
    const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start));
    const transform = selectedClip.transform ?? { scale: 1, rotation: 0, x: 0, y: 0 };
    const values = {
      opacity: selectedClip.opacity ?? 1,
      scale: transform.scale,
      rotation: transform.rotation,
      x: transform.x,
      y: transform.y,
    } as const;
    const keyframes = (selectedClip.keyframes ?? []).filter(
      (keyframe) => !(Math.abs(keyframe.time - time) < 0.001 && keyframe.property in values),
    );
    for (const [property, value] of Object.entries(values)) {
      keyframes.push({ time, property: property as keyof typeof values, value });
    }
    updateClip(selectedClip.id, { keyframes });
    setNotice("Motion keyframes added at playhead");
  };

  return (
    <main
      id="nexora-chrono-studio"
      className="chrono-locked-studio min-h-[100dvh] bg-[#070a10] text-slate-100"
    >
      <header className="chrono-topbar sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 border-b border-white/10 bg-[#090d16]/95 px-3 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back"
            onClick={() => void navigate({ to: "/create" })}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.18em] text-cyan-200">
                NEXORA
              </span>
              <span className="hidden text-xs text-slate-500 sm:inline">CHRONO</span>
            </div>
            <input
              aria-label="Project title"
              value={project.title}
              onChange={(event) =>
                updateProject((current) => ({ ...current, title: event.target.value }))
              }
              className="chrono-project-title w-36 min-w-0 truncate bg-transparent text-sm font-semibold outline-none sm:w-64"
            />
          </div>
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5">
          <span className="hidden text-[10px] text-slate-500 sm:inline">{syncStatus}</span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 whitespace-nowrap border-white/15 bg-white/5 px-2 text-[10px] sm:px-3 sm:text-xs"
            disabled={busy}
            onClick={() => void saveAndClear()}
          >
            <Save className="mr-1.5 h-3.5 w-3.5" />
            Save & New
          </Button>
 
          <Button variant="ghost" size="sm" className="h-8 shrink-0 whitespace-nowrap border border-white/10 px-2 text-[10px] sm:text-xs" disabled={busy} onClick={() => void openSavedProjects()}><FolderOpen className="mr-1 h-3.5 w-3.5" />Drafts</Button>
         <Button
            size="sm"
            className="h-8 min-w-0 shrink-0 whitespace-nowrap bg-cyan-300 px-2 text-[10px] text-slate-950 hover:bg-cyan-200 sm:px-3 sm:text-xs"
            disabled={
              busy ||
              !selectedClip ||
              (selectedClip.type !== "image" && selectedClip.type !== "video")
            }
            onClick={() => void (handoff ? returnToCreator() : exportSelected("webm"))}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            {handoff ? "Export to Forge" : "Export"}
          </Button>
        </div>
      </header>

      {draftsOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-3" role="dialog" aria-modal="true" aria-label="Saved Chrono drafts"><section className="max-h-[80dvh] w-full max-w-lg overflow-hidden rounded-2xl border border-cyan-300/20 bg-[#0b1020]"><header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><h2 className="text-sm font-bold">Saved drafts</h2><p className="text-[10px] text-slate-400">Open or permanently delete a saved edit.</p></div><Button size="icon" variant="ghost" aria-label="Close drafts" onClick={() => setDraftsOpen(false)}><X className="h-4 w-4" /></Button></header><div className="max-h-[65dvh] space-y-2 overflow-y-auto p-3">{savedProjects.map((saved) => <div key={saved.id} className="flex items-center gap-2 rounded-xl border border-white/10 p-2"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => void openSavedProject(saved)}><span className="block truncate text-xs font-semibold">{saved.title || "Untitled project"}</span><span className="text-[9px] text-slate-400">{saved.tracks.reduce((count, track) => count + track.clips.length, 0)} clips · {new Date(saved.updatedAt).toLocaleString()}</span></button><Button size="sm" variant="ghost" className="text-rose-300" onClick={() => void permanentlyDeleteDraft(saved)}>Delete</Button></div>)}{!savedProjects.length && <p className="py-8 text-center text-xs text-slate-400">No saved Chrono drafts yet.</p>}</div></section></div>}
      <div className="chrono-workspace-grid mx-auto grid max-w-[1800px] grid-cols-1 gap-2 p-2 lg:grid-cols-[240px_minmax(0,1fr)_270px]">
        <aside
          className={
            (mediaOpen ? "block" : "hidden") +
            " overflow-hidden rounded-lg border border-white/10 bg-[#0c111b] lg:block"
          }
        >
          <div className="flex h-11 items-center justify-between border-b border-white/10 px-3">
            <span className="flex items-center gap-2 text-xs font-semibold tracking-wide">
              <FolderOpen className="h-4 w-4 text-cyan-300" />
              MEDIA BIN
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Add media"
              onClick={() => fileInput.current?.click()}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files?.length) void importFiles(event.target.files);
              else replaceSelectedClipRef.current = false;
              event.target.value = "";
            }}
          />
          <input
            ref={audioInput}
            type="file"
            accept="audio/*"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) void importFiles(event.target.files, true);
              event.target.value = "";
            }}
          />
          <div className="flex gap-1 p-2">
            <Button
              size="sm"
              variant="outline"
              className="h-8 flex-1 border-white/10 text-[11px]"
              onClick={() => fileInput.current?.click()}
            >
              <Upload className="mr-1 h-3.5 w-3.5" />
              Import
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 flex-1 border-white/10 text-[11px]"
              onClick={() => audioInput.current?.click()}
            >
              <Music2 className="mr-1 h-3.5 w-3.5" />
              Music / SFX
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2 p-2">
            {mediaItems.map((item) => (
              <button
                key={item.id}
                onClick={() => { setSelectedClipId(item.id); setSelectedClipIds([item.id]); }}
                className={
                  "overflow-hidden rounded-md border text-left " +
                  (selectedClipId === item.id ? "border-cyan-300" : "border-white/10")
                }
              >
                <div className="aspect-video bg-[#06080d]">
                  {item.type === "image" ? (
                    <img src={item.src} alt="" className="h-full w-full object-cover" />
                  ) : item.type === "video" ? (
                    <video src={item.src} muted className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full place-items-center">
                      <AudioLines className="h-7 w-7 text-cyan-300" />
                    </div>
                  )}
                </div>
                <div className="truncate px-1.5 py-1 text-[10px] text-slate-300">{item.name}</div>
              </button>
            ))}
            {!mediaItems.length && (
              <button
                onClick={() => fileInput.current?.click()}
                className="col-span-2 flex min-h-28 flex-col items-center justify-center rounded-md border border-dashed border-white/15 text-xs text-slate-500"
              >
                <ImagePlus className="mb-2 h-6 w-6" />
                Import photos and videos
              </button>
            )}
          </div>
        </aside>

        <section className="chrono-editor-stage min-w-0 space-y-2">
          <div className="flex min-h-10 items-center justify-between rounded-lg border border-white/10 bg-[#0c111b] px-3">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-[11px] lg:hidden"
                onClick={() => setMediaOpen((value) => !value)}
              >
                <FolderOpen className="mr-1 h-3.5 w-3.5" />
                Media
              </Button>
              <span className="text-[10px] tracking-wider text-slate-500">PREVIEW MONITOR</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Export resolution"
                  value={
                    project.height === 1280 || project.width === 1280
                      ? "720"
                      : project.height >= 3000 || project.width >= 3000
                        ? "4k"
                        : "1080"
                  }
                  onChange={(event) => {
                    const landscape = project.width > project.height;
                    const size = event.target.value;
                    updateProject((current) => ({
                      ...current,
                      width:
                        size === "4k"
                          ? landscape
                            ? 3840
                            : 2160
                          : size === "720"
                            ? landscape
                              ? 1280
                              : 720
                            : landscape
                              ? 1920
                              : 1080,
                      height:
                        size === "4k"
                          ? landscape
                            ? 2160
                            : 3840
                          : size === "720"
                            ? landscape
                              ? 720
                              : 1280
                            : landscape
                              ? 1080
                              : 1920,
                    }));
                  }}
                  className="max-w-[78px] rounded border border-white/10 bg-[#070a10] px-1 py-1 text-[9px] text-slate-300"
                >
                  <option value="720">720p</option>
                  <option value="1080">1080p</option>
                  <option value="4k" disabled={!supportsChrono4k()}>
                    4K{supportsChrono4k() ? "" : " unavailable"}
                  </option>
                </select>
                <select
                  aria-label="Export frame rate"
                  value={project.frameRate}
                  onChange={(event) =>
                    updateProject((current) => ({
                      ...current,
                      frameRate: Number(event.target.value) as 24 | 30 | 60,
                    }))
                  }
                  className="max-w-[65px] rounded border border-white/10 bg-[#070a10] px-1 py-1 text-[9px] text-slate-300"
                >
                  <option value="24">24 FPS</option>
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                </select>
                <select
                  aria-label="Export quality"
                  value={exportQuality}
                  onChange={(event) =>
                    setExportQuality(event.target.value as "standard" | "high" | "maximum")
                  }
                  className="max-w-[82px] rounded border border-white/10 bg-[#070a10] px-1 py-1 text-[9px] text-slate-300"
                >
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                  <option value="maximum">Max quality</option>
                </select>
                <span className="text-[10px] tabular-nums text-slate-400">
                  {formatTime(playhead)} / {formatTime(maxTime)}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={playing ? "Pause timeline" : "Play timeline"}
                onClick={() => setPlaying((value) => !value)}
              >
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div className={"chrono-monitor relative flex min-h-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#03050a] p-2 " + (splitCompare ? "chrono-monitor-split" : "")}>
            <div className="absolute left-2 top-2 z-20 flex items-center gap-1">
              <label className="rounded border border-white/15 bg-black/75 px-1.5 py-1 text-[9px] text-slate-200">Ratio
                <select aria-label="Preview aspect ratio" value={selectedClip?.aspectRatio ?? "9:16"} disabled={!selectedClip} onChange={(event) => selectedClip && updateClip(selectedClip.id, { aspectRatio: event.target.value })} className="ml-1 max-w-[76px] bg-transparent text-cyan-100 outline-none">
                  <option value="9:16">9:16</option><option value="4:5">4:5</option><option value="1:1">1:1</option><option value="16:9">16:9</option>
                </select>
              </label>
              <Button type="button" size="sm" variant={splitCompare ? "default" : "outline"} className="h-7 border-cyan-300/30 bg-black/70 px-2 text-[9px] text-cyan-100" aria-pressed={splitCompare} onClick={() => { setSplitCompare((value) => !value); setCompareOriginal(false); }}> {splitCompare ? "Split A/B on" : "Split A/B"} </Button>
            </div>
            {splitCompare && selectedClip && (
              <div className="chrono-compare-pane chrono-compare-original" style={{ aspectRatio: (selectedClip.aspectRatio ?? "9:16").replace(":", " / ") }}>
                <span className="chrono-compare-label">A · ORIGINAL</span>
                {selectedClip.type === "image" || (selectedClip.type === "overlay" && selectedClip.src) ? <img src={selectedClip.src} alt="Original preview" /> : selectedClip.type === "video" ? <video ref={compareVideoRef} src={selectedClip.src} muted playsInline preload="metadata" onLoadedMetadata={(event) => { const offset = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start)); event.currentTarget.currentTime = selectedClip.trim.start + offset * (selectedClip.speed ?? 1); setCompareTime(event.currentTarget.currentTime); }} /> : selectedClip.type === "text" ? <span>{selectedClip.text}</span> : selectedClip.type === "overlay" && selectedClip.shape ? <span className="chrono-compare-shape" style={{ background: selectedClip.color ?? "#22d3ee", borderRadius: selectedClip.shape === "circle" ? "50%" : 0 }} /> : <span className="text-[10px] text-slate-400">{selectedClip.name}</span>}
              </div>
            )}
            <div className="chrono-preview-pane" style={{ aspectRatio: (selectedClip?.aspectRatio ?? "9:16").replace(":", " / ") }}>
            <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
              <Button type="button" size="sm" variant={compareOriginal ? "default" : "outline"} className="h-7 border-cyan-300/30 bg-black/70 px-2 text-[9px] text-cyan-100 hover:bg-cyan-950" aria-pressed={compareOriginal} onClick={() => setCompareOriginal((value) => !value)}>
                {compareOriginal ? "A · Original" : "B · Edited"}
              </Button>
              <Button type="button" size="sm" variant={showSafeGuides ? "default" : "outline"} className="h-7 border-violet-300/30 bg-black/70 px-2 text-[9px] text-violet-100 hover:bg-violet-950" aria-pressed={showSafeGuides} onClick={() => setShowSafeGuides((value) => !value)}>
                {showSafeGuides ? "Guides on" : "Guides"}
              </Button>
            </div>
            {showSafeGuides && (
              <div className="pointer-events-none absolute inset-[5%] z-10 border border-cyan-300/80" aria-hidden="true">
                <div className="absolute inset-[5.56%] border border-white/45" />
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }, (_, index) => <span key={index} className="border border-white/15" />)}
                </div>
                <span className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-200/90" />
                <span className="absolute left-1/2 top-0 h-full border-l border-dashed border-cyan-200/40" />
                <span className="absolute left-0 top-1/2 w-full border-t border-dashed border-cyan-200/40" />
                <span className="absolute -bottom-4 left-0 rounded bg-black/70 px-1 text-[8px] uppercase tracking-wider text-cyan-100">Action safe · 90% / Title safe · 80%</span>
              </div>
            )}
            {selectedClip?.type === "text" ? (
              <>
              <div
                className="max-w-full rounded px-5 py-3 font-black text-white"
                style={{
                  color: selectedClip.textStyle?.color ?? selectedClip.color ?? "#ffffff",
                  background: selectedClip.textStyle?.background ?? "rgba(0,0,0,0.2)",
                  fontSize: (selectedClip.textStyle?.fontSize ?? 28) + "px",
                  textAlign: selectedClip.textStyle?.align ?? "center",
                  opacity: !compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) ? 0 : compareOriginal ? 1 : selectedRenderState?.opacity,
                  mixBlendMode: compareOriginal ? "normal" : selectedClip.blendMode ?? "source-over",
                  filter: compareOriginal ? "none" : selectedRenderState?.filter,
                  clipPath: compareOriginal
                    ? getChronoOverlayShapeClipPath(selectedClip.shape)
                    : getChronoMaskClipPath(selectedClip.mask) ?? getChronoOverlayShapeClipPath(selectedClip.shape),
                  maskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  WebkitMaskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  transform: compareOriginal ? "none" :
                    "translate(" +
                    (selectedRenderState?.x ?? 0) +
                    "%," +
                    (selectedRenderState?.y ?? 0) +
                    "%) scale(" +
                    (selectedRenderState?.scale ?? 1) +
                    ") rotate(" +
                    (selectedRenderState?.rotation ?? 0) +
                    "deg)",
                }}
              >
                {selectedClip.text}
              </div>
              {!compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) && (
                <canvas
                  ref={overlayEffectPreviewCanvasRef}
                  aria-label="Processed text effect preview"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  style={{ opacity: selectedRenderState?.opacity, mixBlendMode: selectedClip.blendMode ?? "source-over", filter: "none", transform: "translate(" + (selectedRenderState?.x ?? 0) + "%," + (selectedRenderState?.y ?? 0) + "%) scale(" + (selectedRenderState?.scale ?? 1) + ") rotate(" + (selectedRenderState?.rotation ?? 0) + "deg)" }}
                />
              )}
              </>
            ) : selectedClip?.type === "overlay" && selectedClip.shape ? (
              <>
              <div
                className="h-40 w-40"
                style={{
                  backgroundColor: selectedClip.color ?? "#22d3ee",
                  borderRadius: selectedClip.shape === "circle" ? "50%" : "0",
                  opacity: !compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) ? 0 : compareOriginal ? 1 : selectedRenderState?.opacity,
                  mixBlendMode: compareOriginal ? "normal" : selectedClip.blendMode ?? "source-over",
                  filter: compareOriginal ? "none" : selectedRenderState?.filter,
                  clipPath: compareOriginal ? undefined : getChronoMaskClipPath(selectedClip.mask),
                  maskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  WebkitMaskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  transform: compareOriginal ? "none" :
                    "translate(" +
                    (selectedRenderState?.x ?? 0) +
                    "%," +
                    (selectedRenderState?.y ?? 0) +
                    "%) scale(" +
                    (selectedRenderState?.scale ?? 1) +
                    ") rotate(" +
                    (selectedRenderState?.rotation ?? 0) +
                    "deg)",
                }}
              />
              {!compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) && (
                <canvas
                  ref={overlayEffectPreviewCanvasRef}
                  aria-label="Processed shape effect preview"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  style={{ opacity: selectedRenderState?.opacity, mixBlendMode: selectedClip.blendMode ?? "source-over", filter: "none", transform: "translate(" + (selectedRenderState?.x ?? 0) + "%," + (selectedRenderState?.y ?? 0) + "%) scale(" + (selectedRenderState?.scale ?? 1) + ") rotate(" + (selectedRenderState?.rotation ?? 0) + "deg)" }}
                />
              )}
              </>
            ) : selectedClip?.type === "audio" ? (
              <div className="text-center text-cyan-200">
                <AudioLines className="mx-auto mb-2 h-10 w-10" />
                <p className="text-xs">{selectedClip.name}</p>
                <audio
                  key={selectedClip.id}
                  ref={previewAudioRef}
                  controls
                  src={selectedClip.src}
                  onPlay={() => void previewAudioContextRef.current?.resume()}
                  className="mt-3 max-w-full"
                />
              </div>
            ) : selectedClip?.type === "image" ||
              (selectedClip?.type === "overlay" && Boolean(selectedClip.src)) ? (
              <>
              <img
                ref={previewImageRef}
                src={selectedClip.src}
                alt="Selected media preview"
                onLoad={() => setPreviewSourceRevision((revision) => revision + 1)}
                className={"max-h-full max-w-full rounded object-contain " + (!compareOriginal && selectedClip.chromaKey?.enabled ? "opacity-0" : "")}
                style={{
                  opacity: !compareOriginal && selectedClip.chromaKey?.enabled ? 0 : compareOriginal ? 1 : selectedRenderState?.opacity,
                  mixBlendMode: compareOriginal ? "normal" : selectedClip.blendMode ?? "source-over",
                  filter: compareOriginal ? "none" : selectedPreviewBaseFilter,
                  clipPath: compareOriginal ? undefined : getChronoMaskClipPath(selectedClip.mask),
                  maskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  WebkitMaskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  transform: compareOriginal ? "none" :
                    "translate(" +
                    (selectedRenderState?.x ?? 0) +
                    "%," +
                    (selectedRenderState?.y ?? 0) +
                    "%) scale(" +
                    (selectedRenderState?.scale ?? 1) +
                    ") rotate(" +
                    (selectedRenderState?.rotation ?? 0) +
                    "deg)",
                  boxShadow: !compareOriginal && selectedClip.effects?.includes("glow")
                    ? "0 0 22px rgba(34,211,238,.55)"
                    : undefined,
                }}
              />
              {!compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) && (
                <canvas
                  ref={chromaPreviewCanvasRef}
                  aria-label="Processed effects preview"
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  style={{
                    opacity: selectedRenderState?.opacity,
                    mixBlendMode: selectedClip.blendMode ?? "source-over",
                    filter: "none",
                    clipPath: getChronoMaskClipPath(selectedClip.mask),
                    maskImage: getChronoMaskImage(selectedClip.mask),
                    WebkitMaskImage: getChronoMaskImage(selectedClip.mask),
                    transform: "translate(" + (selectedRenderState?.x ?? 0) + "%," + (selectedRenderState?.y ?? 0) + "%) scale(" + (selectedRenderState?.scale ?? 1) + ") rotate(" + (selectedRenderState?.rotation ?? 0) + "deg)",
                  }}
                />
              )}
              </>
            ) : selectedClip?.type === "video" ? (
              <>
              <video
                key={selectedClip.id}
                ref={previewVideoRef}
                src={selectedClip.src}
                controls={!(!compareOriginal && selectedClip.chromaKey?.enabled)}
                onTimeUpdate={(event) => setCompareTime(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) => {
                  setPreviewSourceRevision((revision) => revision + 1);
                  event.currentTarget.playbackRate = selectedClip.speed ?? 1;
                  const offset = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start));
                  event.currentTarget.currentTime = selectedClip.trim.start + offset * (selectedClip.speed ?? 1);
                }}
                className={"max-h-full max-w-full " + (!compareOriginal && selectedClip.chromaKey?.enabled ? "opacity-0" : "")}
                style={{
                  opacity: !compareOriginal && selectedClip.chromaKey?.enabled ? 0 : compareOriginal ? 1 : selectedRenderState?.opacity,
                  mixBlendMode: compareOriginal ? "normal" : selectedClip.blendMode ?? "source-over",
                  filter: compareOriginal ? "none" : selectedPreviewBaseFilter,
                  clipPath: compareOriginal ? undefined : getChronoMaskClipPath(selectedClip.mask),
                  maskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  WebkitMaskImage: compareOriginal ? undefined : getChronoMaskImage(selectedClip.mask),
                  transform: compareOriginal ? "none" :
                    "translate(" +
                    (selectedRenderState?.x ?? 0) +
                    "%," +
                    (selectedRenderState?.y ?? 0) +
                    "%) scale(" +
                    (selectedRenderState?.scale ?? 1) +
                    ") rotate(" +
                    (selectedRenderState?.rotation ?? 0) +
                    "deg)",
                  boxShadow: !compareOriginal && selectedClip.effects?.includes("glow")
                    ? "0 0 22px rgba(34,211,238,.55)"
                    : undefined,
                }}
              />
              {!compareOriginal && (selectedClip.chromaKey?.enabled || selectedClip.effectLayers?.some((layer) => layer.enabled)) && (
                <canvas
                  ref={chromaPreviewCanvasRef}
                  aria-label="Processed effects preview"
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  style={{
                    opacity: selectedRenderState?.opacity,
                    mixBlendMode: selectedClip.blendMode ?? "source-over",
                    filter: "none",
                    clipPath: getChronoMaskClipPath(selectedClip.mask),
                    maskImage: getChronoMaskImage(selectedClip.mask),
                    WebkitMaskImage: getChronoMaskImage(selectedClip.mask),
                    transform: "translate(" + (selectedRenderState?.x ?? 0) + "%," + (selectedRenderState?.y ?? 0) + "%) scale(" + (selectedRenderState?.scale ?? 1) + ") rotate(" + (selectedRenderState?.rotation ?? 0) + "deg)",
                  }}
                />
              )}
              </>
            ) : (
              <div className="text-center text-slate-600">
                <Film className="mx-auto mb-3 h-12 w-12" />
                <p className="text-xs">
                  {selectedClip
                    ? "Audio clip selected · use the timeline controls"
                    : "Select media or import a file to begin"}
                </p>
              </div>
            )}
            </div>
            {selectedClip && (
              <div className="absolute bottom-3 left-3 rounded bg-black/60 px-2 py-1 text-[9px] uppercase tracking-wider text-cyan-100">
                {selectedClip.type} · {selectedClip.filter}
              </div>
            )}
          </div>
          <div className="chrono-quick-rail relative flex items-center gap-1 rounded-lg border border-white/10 bg-[#0c111b] p-1.5">
            {(selectedClip?.type === "image" || selectedClip?.type === "video") ? (
              <>
                <Button size="sm" variant="outline" className="h-8 border-cyan-300/30 text-[10px]" onClick={() => setDockTab("clip")}>Edit / Trim</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={splitSelectedClip}><Scissors className="mr-1 h-3.5 w-3.5" />Split</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => { replaceSelectedClipRef.current = true; fileInput.current?.click(); }}><Upload className="mr-1 h-3.5 w-3.5" />Replace</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => setDockTab("clip")}>Speed</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => setDockTab("transform")}>Transform</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => setDockTab("color")}>Color</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => setDockTab("mask")}>Mask</Button>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => setDockTab("fx")}>FX</Button>
              </>
            ) : selectedClip?.type === "text" || selectedClip?.type === "overlay" ? (
              <Button size="sm" variant="outline" className="h-8 border-violet-300/30 text-[10px]" onClick={() => setOverlaySheetOpen((value) => !value)}><Layers className="mr-1 h-3.5 w-3.5" />Overlay / Text <span className="ml-1">⌃</span></Button>
            ) : (
              <>
                <Button size="sm" variant="outline" className="h-8 border-white/10 text-[10px]" onClick={() => audioInput.current?.click()}><Music2 className="mr-1 h-3.5 w-3.5" />Audio</Button>
                <Button size="sm" variant="outline" className="h-8 border-cyan-400/30 text-[10px] text-cyan-200" onClick={transcribeSelectedClip} disabled={transcribing || !selectedClip || (selectedClip.type !== "video" && selectedClip.type !== "audio")}><Captions className="mr-1 h-3.5 w-3.5" />{transcribing ? "Transcribing " + transcriptionProgress + "%" : "Auto captions"}</Button>
                <Button size="sm" variant="outline" className={"h-8 text-[10px] " + (voiceoverRecording ? "border-rose-400/40 text-rose-200" : "border-white/10")} onClick={() => void startVoiceover()}>{voiceoverRecording ? <Square className="mr-1 h-3.5 w-3.5 fill-current" /> : <Mic className="mr-1 h-3.5 w-3.5" />}{voiceoverRecording ? "Stop recording" : "Voiceover"}</Button>
                <Button size="sm" variant="outline" className="h-8 border-violet-300/30 text-[10px]" onClick={() => setOverlaySheetOpen((value) => !value)}><Layers className="mr-1 h-3.5 w-3.5" />Overlay / Text <span className="ml-1">⌃</span></Button>
              </>
            )}
            <Button size="sm" variant="ghost" className="h-8 text-[10px]" aria-label="Undo" onClick={undoProject}><Undo2 className="h-3.5 w-3.5" /></Button>
            <Button size="sm" variant="ghost" className="h-8 text-[10px]" aria-label="Redo" onClick={redoProject}><Redo2 className="h-3.5 w-3.5" /></Button>
            <Button size="sm" variant="ghost" className="ml-auto h-8 text-[10px] lg:hidden" onClick={() => setInspectorOpen((value) => !value)}><Settings2 className="mr-1 h-3.5 w-3.5" />Inspector</Button>
          </div>
          {overlaySheetOpen && (
            <div className="chrono-overlay-sheet absolute bottom-[calc(100%+6px)] left-2 right-2 z-40 flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-300/25 bg-[#0b1020]/95 p-2 shadow-2xl backdrop-blur" role="group" aria-label="Overlay and text insert tools">
              <span className="mr-1 text-[9px] font-bold uppercase tracking-wider text-violet-200">Insert</span>
              <Button size="sm" variant="outline" className="h-8 text-[10px]" onClick={() => { addTitle(); setOverlaySheetOpen(false); }}>T Add title</Button>
              <Button size="sm" variant="outline" className="h-8 text-[10px]" onClick={() => { addCaption(); setOverlaySheetOpen(false); }}>CC Caption</Button>
              <Button size="sm" variant="outline" className="h-8 text-[10px]" onClick={() => { addShape(); setOverlaySheetOpen(false); }}><Shapes className="mr-1 h-3.5 w-3.5" />Shape</Button>
              <Button size="sm" variant="outline" className="h-8 text-[10px]" onClick={() => { addSticker(); setOverlaySheetOpen(false); }}>✦ Sticker</Button>
            </div>
          )}
          <div className="chrono-timeline-card overflow-hidden rounded-lg border border-white/10 bg-[#0c111b]">
            <div className="flex h-9 items-center justify-between border-b border-white/10 px-3">
              <span className="flex items-center gap-2 text-xs font-semibold tracking-wide">
                <Scissors className="h-4 w-4 text-cyan-300" />
                TIMELINE
              </span>
              <div className="flex min-w-0 items-center gap-1.5">
                {selectedClipIds.length > 0 && <Button size="sm" variant="outline" disabled={busy} className="h-7 shrink-0 border-rose-400/40 px-2 text-[10px] font-semibold text-rose-200" onClick={removeSelectedClips}><X className="mr-1 h-3 w-3" />Delete ({selectedClipIds.length})</Button>}
                <Button size="sm" variant={selectionMode ? "default" : "outline"} className="h-6 px-2 text-[9px]" onClick={() => { setSelectionMode((value) => !value); setSelectedClipIds(selectedClipId ? [selectedClipId] : []); }}>{selectionMode ? "Done" : "Select"}</Button>
                <Button size="sm" variant="outline" className="h-6 border-cyan-400/30 px-2 text-[9px]" onClick={startFreshProject}><Plus className="mr-1 h-3 w-3" />New</Button>
                <span className="text-[10px] text-slate-500">
                  {tracks.length} tracks · {project.frameRate} FPS
                </span>
                <button
                  type="button"
                  className="rounded-full border border-cyan-400/30 px-2 py-1 text-[9px] font-bold text-cyan-200"
                  onClick={() => {
                    if (!showAllTracks) {
                      updateProject((current) => ({
                        ...current,
                        tracks: [
                          ...current.tracks,
                          {
                            id: uid(),
                            type: "overlay",
                            name: "OVERLAY " + (current.tracks.length + 1),
                            order: current.tracks.length,
                            muted: false,
                            clips: [],
                          },
                        ],
                      }));
                      setShowAllTracks(true);
                    } else setShowAllTracks(false);
                  }}
                >
                  {showAllTracks ? "− Compact" : "+ Track"}
                </button>
              </div>
            </div>
            <div className="chrono-timeline-scroll overflow-x-auto p-2">
              <div className="min-w-[540px]">
                <div className="relative ml-24 h-6 border-b border-white/10 text-[9px] text-slate-500">
                  {Array.from({ length: Math.ceil(maxTime / 5) + 1 }, (_, index) => (
                    <span
                      key={index}
                      className="absolute bottom-1"
                      style={{ left: ((index * 5) / maxTime) * 100 + "%" }}
                    >
                      {formatTime(index * 5)}
                    </span>
                  ))}
                </div>
                {(showAllTracks ? tracks : tracks.slice(0, 3)).map((track) => (
                  <div key={track.id} className="flex min-h-14 border-b border-white/5">
                    <div className="flex w-24 shrink-0 items-center gap-1 border-r border-white/10 pr-2 text-[9px] font-semibold tracking-wide text-slate-400">
                      <span className="truncate">{track.name}</span>
                      <button
                        aria-label={"Move " + track.name + " up"}
                        onClick={() => moveTrack(track.id, -1)}
                        className="text-[9px] text-slate-500"
                      >
                        ↑
                      </button>
                      <button
                        aria-label={"Move " + track.name + " down"}
                        onClick={() => moveTrack(track.id, 1)}
                        className="text-[9px] text-slate-500"
                      >
                        ↓
                      </button>
                      <button
                        aria-label={"Duplicate " + track.name}
                        onClick={() => duplicateTrack(track.id)}
                        className="text-[9px] text-slate-500"
                      >
                        ⧉
                      </button>
                      <button
                        aria-label={"Delete " + track.name}
                        onClick={() => deleteTrack(track.id)}
                        className="text-[9px] text-rose-400"
                      >
                        ×
                      </button>
                      <button
                        aria-label={"Mute " + track.name}
                        onClick={() =>
                          updateProject((current) => ({
                            ...current,
                            tracks: current.tracks.map((item) =>
                              item.id === track.id ? { ...item, muted: !item.muted } : item,
                            ),
                          }))
                        }
                      >
                        <Volume2 className={"h-3 w-3 " + (track.muted ? "text-rose-400" : "")} />
                      </button>
                    </div>
                    <div ref={timelineTrackRef} className="relative min-w-0 flex-1" style={{ minWidth: 440 }}>
                      {track.clips.map((clip) => (
                        <button
                          key={clip.id}
                          onClick={() => {
                            if (selectionMode) {
                              setSelectedClipIds((current) => current.includes(clip.id) ? current.filter((id) => id !== clip.id) : [...current, clip.id]);
                              setSelectedClipId(clip.id);
                            } else {
                              setSelectedClipId(clip.id);
                              setSelectedClipIds([clip.id]);
                              selectKeyframeAtTime(clip, marker.time);
                            }
                          }}
                          onDoubleClick={() => { if (!selectionMode) splitClipAt(clip.id); }}
                          title={selectionMode ? "Tap to add or remove from selection" : "Tap to select · double-tap to split at playhead"}
                          className={
                            "absolute top-2 h-10 overflow-hidden rounded border px-2 text-left text-[9px] " +
                            (selectedClipIds.includes(clip.id)
                              ? "border-rose-300 bg-rose-300/20 text-rose-50 ring-1 ring-rose-300/40"
                              : selectedClipId === clip.id
                                ? "border-cyan-200 bg-cyan-300/20 text-cyan-50"
                                : "border-slate-600 bg-slate-700/70 text-slate-200")
                          }
                          style={{
                            left: (clip.start / maxTime) * 100 + "%",
                            width: Math.max(7, (clip.duration / maxTime) * 100) + "%",
                          }}
                        >
                          <span className="block truncate">
                            {clip.caption ? "CC · " : ""}
                            {clip.name || clip.type.toUpperCase()}
                          </span>
                          {getChronoClipKeyframeMarkers(clip).map((marker) => {
                            const seekToMarker = () => {
                              const frame = getChronoKeyframeTimelineFrame(
                                clip.start,
                                marker.time,
                                frameRate,
                                timelineEndFrame,
                              );
                              setPlaying(false);
                              setPlayhead(chronoFrameToSeconds(frame, frameRate));
                              setSelectedClipId(clip.id);
                              setSelectedClipIds([clip.id]);
                            };
                            return (
                              <span
                                key={marker.time}
                                role="button"
                                tabIndex={0}
                                aria-label={"Seek to " + formatTime(clip.start + marker.time) + " · " + marker.properties.join(", ")}
                                title={"Seek to keyframe · " + marker.properties.join(", ")}
                                onPointerDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  seekToMarker();
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    seekToMarker();
                                  }
                                }}
                                className="absolute bottom-0.5 z-[11] grid h-4 w-4 -translate-x-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/80 outline-none ring-1 ring-amber-300/60 focus-visible:ring-2 focus-visible:ring-cyan-300"
                                style={{ left: (marker.time / Math.max(clip.duration, 0.001)) * 100 + "%" }}
                              >
                                <span aria-hidden="true" className="h-2 w-2 rotate-45 rounded-[1px] bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,.75)]" />
                              </span>
                            );
                          })}
                          <span role="slider" aria-label="Trim clip start" aria-valuenow={clip.trim.start} onPointerDown={(event) => handleTrimPointerDown(event, clip, "start")} onPointerMove={handleTrimPointerMove} onPointerUp={handleTrimPointerUp} onPointerCancel={handleTrimPointerUp} onClick={(event) => event.stopPropagation()} className={"absolute inset-y-0 left-0 z-10 w-3 cursor-ew-resize rounded-l border-r-2 border-amber-300 bg-amber-300/25 " + (selectedClipId === clip.id ? "opacity-100" : "opacity-0")} style={{ touchAction: "none" }} />
                          <span role="slider" aria-label="Trim clip end" aria-valuenow={clip.trim.end} onPointerDown={(event) => handleTrimPointerDown(event, clip, "end")} onPointerMove={handleTrimPointerMove} onPointerUp={handleTrimPointerUp} onPointerCancel={handleTrimPointerUp} onClick={(event) => event.stopPropagation()} className={"absolute inset-y-0 right-0 z-10 w-3 cursor-ew-resize rounded-r border-l-2 border-amber-300 bg-amber-300/25 " + (selectedClipId === clip.id ? "opacity-100" : "opacity-0")} style={{ touchAction: "none" }} />
                          {clip.type === "audio" && clip.waveform?.length ? (
                            <span
                              className="absolute inset-x-1 bottom-1 flex h-3 items-center gap-px overflow-hidden opacity-80"
                              aria-label="Audio waveform"
                            >
                              {clip.waveform.map((peak, index) => (
                                <span
                                  key={index}
                                  className="min-w-0 flex-1 rounded-full bg-cyan-200"
                                  style={{ height: Math.max(2, peak * 12) + "px" }}
                                />
                              ))}
                            </span>
                          ) : (
                            <span className="block text-[8px] opacity-60">
                              {formatTime(clip.duration)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="relative ml-24 h-4">
                  <div
                    className="absolute top-0 h-4 w-px bg-cyan-300"
                    style={{ left: (playhead / maxTime) * 100 + "%" }}
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 px-3 pb-3">
              <input
                aria-label="Timeline playhead"
                type="range"
                min="0"
                max={maxTime}
                step={1 / frameRate}
                value={Math.min(playhead, maxTime)}
                onChange={(event) => {
                  const rawTime = Number(event.target.value);
                  const nextFrame = clampChronoFrame(chronoSecondsToFrame(rawTime, frameRate), timelineEndFrame);
                  const nextTime = chronoFrameToSeconds(nextFrame, frameRate);
                  setPlayhead(nextTime);
                  const active = project.tracks
                    .flatMap((track) => track.clips)
                    .find((clip) => nextTime >= clip.start && nextTime < clip.start + clip.duration && (clip.type === "video" || clip.type === "image" || clip.type === "text" || clip.type === "overlay"));
                  if (active) setSelectedClipId(active.id);
                }}
                className="w-full accent-cyan-300"
              />
              <span className="w-12 text-right text-[10px] tabular-nums text-slate-400">
                {formatTime(playhead)}
              </span>
            </div>
          </div>
        </section>

        <aside
          className={
            (inspectorOpen ? "block" : "hidden") +
            " rounded-lg border border-white/10 bg-[#0c111b] lg:block"
          }
        >
          <div className="flex h-11 items-center justify-between border-b border-white/10 px-3">
            <span className="flex items-center gap-2 text-xs font-semibold tracking-wide">
              <Settings2 className="h-4 w-4 text-cyan-300" />
              INSPECTOR
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Close inspector"
              onClick={() => setInspectorOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          {selectedClip ? (
            <div className="space-y-4 p-3">
              <div>
                <p className="truncate text-xs font-semibold">
                  {selectedClip.name || "Selected clip"}
                </p>
                <p className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">
                  {selectedClip.type} · {formatTime(selectedClip.duration)}
                </p>
              </div>
              <label className="block text-[10px] text-slate-400">
                Clip name
                <input
                  value={selectedClip.name ?? ""}
                  onChange={(event) => updateClip(selectedClip.id, { name: event.target.value })}
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/10 text-[10px]"
                  onClick={splitSelectedClip}
                >
                  <Scissors className="mr-1 h-3 w-3" />
                  Cut at playhead
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/10 text-[10px]"
                  onClick={duplicateSelectedClip}
                >
                  <Copy className="mr-1 h-3 w-3" />
                  Remix copy
                </Button>
              </div>
              <label className="block text-[10px] text-slate-400">
                Trim start · {selectedClip.trim.start.toFixed(1)}s
                <input
                  type="range"
                  min="0"
                  max={Math.max(0, selectedClip.trim.end - 0.1)}
                  step="0.1"
                  value={selectedClip.trim.start}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      trim: { ...selectedClip.trim, start: Number(event.target.value) },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Trim end · {selectedClip.trim.end.toFixed(1)}s
                <input
                  type="range"
                  min={selectedClip.trim.start + 0.1}
                  max={Math.max(selectedClip.trim.start + 0.1, selectedClip.duration)}
                  step="0.1"
                  value={selectedClip.trim.end}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      trim: { ...selectedClip.trim, end: Number(event.target.value) },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Filter
                <select
                  value={selectedClip.filter}
                  onChange={(event) => updateClip(selectedClip.id, { filter: event.target.value })}
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                >
                  <option value="original">Original</option>
                  <option value="vivid">Vivid</option>
                  <option value="cinema">Cinema</option>
                  <option value="mono">Monochrome</option>
                  <option value="soft">Soft</option>
                </select>
              </label>
              <label className="block text-[10px] text-slate-400">
                Filter intensity · {Math.round((selectedClip.filterIntensity ?? 1) * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={selectedClip.filterIntensity ?? 1}
                  onChange={(event) =>
                    updateClip(selectedClip.id, { filterIntensity: Number(event.target.value) })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Transition
                <select
                  value={selectedClip.transition?.type ?? "none"}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      transition: {
                        type: event.target.value as "none" | "crossfade" | "fade",
                        duration: selectedClip.transition?.duration ?? 0.6,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                >
                  <option value="none">None</option>
                  <option value="crossfade">Crossfade</option>
                  <option value="fade">Fade in + out</option>
                </select>
              </label>
              {selectedClip.transition?.type && selectedClip.transition.type !== "none" && (
                <label className="block text-[10px] text-slate-400">
                  Transition duration · {(selectedClip.transition.duration ?? 0.6).toFixed(1)}s
                  <input
                    type="range"
                    min="0.1"
                    max="2"
                    step="0.1"
                    value={selectedClip.transition.duration ?? 0.6}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        transition: {
                          type: selectedClip.transition?.type ?? "none",
                          duration: Number(event.target.value),
                        },
                      })
                    }
                    className="mt-2 w-full accent-cyan-300"
                  />
                </label>
              )}
              {selectedClip.type === "overlay" && selectedClip.shape && (
                <>
                  <label className="block text-[10px] text-slate-400">
                    Shape
                    <select
                      value={selectedClip.shape}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          shape: event.target.value as "rectangle" | "circle" | "star",
                        })
                      }
                      className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                    >
                      <option value="rectangle">Rectangle</option>
                      <option value="circle">Circle</option>
                      <option value="star">Star</option>
                    </select>
                  </label>
                  <label className="block text-[10px] text-slate-400">
                    Shape color
                    <input
                      type="color"
                      value={selectedClip.color ?? "#22d3ee"}
                      onChange={(event) =>
                        updateClip(selectedClip.id, { color: event.target.value })
                      }
                      className="mt-1 h-9 w-full rounded border border-white/10 bg-[#070a10] p-1"
                    />
                  </label>
                </>
              )}
              <label className="block text-[10px] text-slate-400">
                Frame ratio
                <select
                  value={selectedClip.aspectRatio ?? "9:16"}
                  onChange={(event) =>
                    updateClip(selectedClip.id, { aspectRatio: event.target.value })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                >
                  <option value="9:16">9:16 Vertical</option>
                  <option value="4:5">4:5 Portrait</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="16:9">16:9 Landscape</option>
                </select>
              </label>
              {(selectedClip.type === "video" || selectedClip.type === "image") && (
                <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.025] p-3">
                  <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.14em] text-cyan-200">
                    <SlidersHorizontal className="h-3.5 w-3.5" /> MASK & GREEN SCREEN
                  </div>
                  <label className="block text-[10px] text-slate-400">
                    Mask shape
                    <select
                      value={selectedClip.mask?.shape ?? "rectangle"}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          mask: {
                            shape: event.target.value as
                              "rectangle" | "rounded" | "circle" | "diamond" | "triangle" | "hexagon" | "pentagon" | "star" | "heart",
                            feather: selectedClip.mask?.feather ?? 0,
                            inverted: selectedClip.mask?.inverted ?? false,
                          },
                        })
                      }
                      className="mt-1 w-full rounded border border-white/10 bg-[#070a10] p-2 text-xs text-white"
                    >
                      <option value="rectangle">No mask</option>
                      <option value="rounded">Rounded</option>
                      <option value="circle">Circle / ellipse</option>
                      <option value="diamond">Diamond</option>
                      <option value="triangle">Triangle</option>
                      <option value="hexagon">Hexagon</option>
                      <option value="pentagon">Pentagon</option>
                      <option value="star">Star</option>
                      <option value="heart">Heart</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between text-[10px] text-slate-300">
                    <span>Invert mask</span>
                    <input
                      type="checkbox"
                      disabled={!selectedClip.mask || selectedClip.mask.shape === "rectangle"}
                      checked={selectedClip.mask?.inverted ?? false}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          mask: {
                            shape: selectedClip.mask?.shape ?? "circle",
                            feather: selectedClip.mask?.feather ?? 0,
                            inverted: event.target.checked,
                          },
                        })
                      }
                    />
                  </label>
                  {selectedClip.mask?.inverted && (
                    <p className="text-[9px] text-slate-500">
                      The inverted cutout is applied during export; preview shows the selected mask
                      shape.
                    </p>
                  )}
                  <div className="border-t border-white/10 pt-2">
                    <label className="flex items-center justify-between text-[10px] text-slate-300">
                      <span>Enable chroma key</span>
                      <input
                        type="checkbox"
                        checked={selectedClip.chromaKey?.enabled ?? false}
                        onChange={(event) =>
                          updateClip(selectedClip.id, {
                            chromaKey: {
                              enabled: event.target.checked,
                              color: selectedClip.chromaKey?.color ?? "#00ff00",
                              tolerance: selectedClip.chromaKey?.tolerance ?? 28,
                              softness: selectedClip.chromaKey?.softness ?? 18,
                            },
                          })
                        }
                      />
                    </label>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                      Key colour{" "}
                      <input
                        aria-label="Chroma key colour"
                        type="color"
                        value={selectedClip.chromaKey?.color ?? "#00ff00"}
                        onChange={(event) =>
                          updateClip(selectedClip.id, {
                            chromaKey: {
                              enabled: selectedClip.chromaKey?.enabled ?? true,
                              color: event.target.value,
                              tolerance: selectedClip.chromaKey?.tolerance ?? 28,
                              softness: selectedClip.chromaKey?.softness ?? 18,
                            },
                          })
                        }
                      />
                    </div>
                    <label className="mt-2 block text-[10px] text-slate-400">
                      Tolerance · {selectedClip.chromaKey?.tolerance ?? 28}
                      <input
                        type="range"
                        min="1"
                        max="80"
                        value={selectedClip.chromaKey?.tolerance ?? 28}
                        onChange={(event) =>
                          updateClip(selectedClip.id, {
                            chromaKey: {
                              enabled: selectedClip.chromaKey?.enabled ?? true,
                              color: selectedClip.chromaKey?.color ?? "#00ff00",
                              tolerance: Number(event.target.value),
                              softness: selectedClip.chromaKey?.softness ?? 18,
                            },
                          })
                        }
                        className="mt-1 w-full accent-cyan-300"
                      />
                    </label>
                    <label className="mt-2 block text-[10px] text-slate-400">
                      Edge softness · {selectedClip.chromaKey?.softness ?? 18}
                      <input
                        type="range"
                        min="1"
                        max="80"
                        value={selectedClip.chromaKey?.softness ?? 18}
                        onChange={(event) =>
                          updateClip(selectedClip.id, {
                            chromaKey: {
                              enabled: selectedClip.chromaKey?.enabled ?? true,
                              color: selectedClip.chromaKey?.color ?? "#00ff00",
                              tolerance: selectedClip.chromaKey?.tolerance ?? 28,
                              softness: Number(event.target.value),
                            },
                          })
                        }
                        className="mt-1 w-full accent-cyan-300"
                      />
                    </label>
                    <p className="mt-2 text-[9px] leading-relaxed text-slate-500">
                      Green-screen keying is processed during export. Use footage with clear colour
                      separation for the cleanest edge.
                    </p>
                  </div>
                </div>
              )}
              {selectedClip.type === "audio" && (
                <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.025] p-3">
                  <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.14em] text-cyan-200">
                    <SlidersHorizontal className="h-3.5 w-3.5" /> 3-BAND AUDIO EQ
                  </div>
                  {(["low", "mid", "high"] as const).map((band) => (
                    <label key={band} className="block text-[10px] capitalize text-slate-400">
                      {band} · {getChronoAudioEqValues(selectedClip.audioEq)[band]} dB
                      <input
                        type="range"
                        min="-12"
                        max="12"
                        step="1"
                        value={getChronoAudioEqValues(selectedClip.audioEq)[band]}
                        onChange={(event) =>
                          updateClip(selectedClip.id, {
                            audioEq: {
                              ...getChronoAudioEqValues(selectedClip.audioEq),
                              [band]: Number(event.target.value),
                            },
                          })
                        }
                        className="mt-1 w-full accent-cyan-300"
                      />
                    </label>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-[10px]"
                    onClick={() =>
                      updateClip(selectedClip.id, { audioEq: { low: 0, mid: 0, high: 0 } })
                    }
                  >
                    Reset EQ
                  </Button>
                </div>
              )}
              <p className="border-t border-white/10 pt-3 text-[10px] font-semibold tracking-wide text-slate-400">
                TRANSFORM & COLOR
              </p>
              <label className="block text-[10px] text-slate-400">
                Zoom / scale · {(selectedClip.transform?.scale ?? 1).toFixed(2)}×
                <input
                  type="range"
                  min="0.25"
                  max="3"
                  step="0.01"
                  value={selectedClip.transform?.scale ?? 1}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      transform: {
                        scale: Number(event.target.value),
                        rotation: selectedClip.transform?.rotation ?? 0,
                        x: selectedClip.transform?.x ?? 0,
                        y: selectedClip.transform?.y ?? 0,
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Rotate · {(selectedClip.transform?.rotation ?? 0).toFixed(0)}°
                <input
                  type="range"
                  min="-180"
                  max="180"
                  step="1"
                  value={selectedClip.transform?.rotation ?? 0}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      transform: {
                        scale: selectedClip.transform?.scale ?? 1,
                        rotation: Number(event.target.value),
                        x: selectedClip.transform?.x ?? 0,
                        y: selectedClip.transform?.y ?? 0,
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Horizontal position
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="1"
                  value={selectedClip.transform?.x ?? 0}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      transform: {
                        scale: selectedClip.transform?.scale ?? 1,
                        rotation: selectedClip.transform?.rotation ?? 0,
                        x: Number(event.target.value),
                        y: selectedClip.transform?.y ?? 0,
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Vertical position
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="1"
                  value={selectedClip.transform?.y ?? 0}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      transform: {
                        scale: selectedClip.transform?.scale ?? 1,
                        rotation: selectedClip.transform?.rotation ?? 0,
                        x: selectedClip.transform?.x ?? 0,
                        y: Number(event.target.value),
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              {(["brightness", "contrast", "saturation"] as const).map((property) => (
                <label key={property} className="block text-[10px] capitalize text-slate-400">
                  {property}
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.01"
                    value={selectedClip.adjustments?.[property] ?? 1}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        adjustments: {
                          brightness: selectedClip.adjustments?.brightness ?? 1,
                          contrast: selectedClip.adjustments?.contrast ?? 1,
                          saturation: selectedClip.adjustments?.saturation ?? 1,
                          temperature: selectedClip.adjustments?.temperature ?? 0,
                          tint: selectedClip.adjustments?.tint ?? 0,
                          [property]: Number(event.target.value),
                        },
                      })
                    }
                    className="mt-2 w-full accent-cyan-300"
                  />
                </label>
              ))}
              <label className="block text-[10px] text-slate-400">
                Temperature
                <input
                  type="range"
                  min="-1"
                  max="1"
                  step="0.01"
                  value={selectedClip.adjustments?.temperature ?? 0}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      adjustments: {
                        brightness: selectedClip.adjustments?.brightness ?? 1,
                        contrast: selectedClip.adjustments?.contrast ?? 1,
                        saturation: selectedClip.adjustments?.saturation ?? 1,
                        temperature: Number(event.target.value),
                        tint: selectedClip.adjustments?.tint ?? 0,
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Tint
                <input
                  type="range"
                  min="-60"
                  max="60"
                  step="1"
                  value={selectedClip.adjustments?.tint ?? 0}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      adjustments: {
                        brightness: selectedClip.adjustments?.brightness ?? 1,
                        contrast: selectedClip.adjustments?.contrast ?? 1,
                        saturation: selectedClip.adjustments?.saturation ?? 1,
                        temperature: selectedClip.adjustments?.temperature ?? 0,
                        tint: Number(event.target.value),
                      },
                    })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              <Button
                size="sm"
                variant="outline"
                className="w-full border-white/10 text-[10px]"
                onClick={setClipKeyframes}
              >
                Set motion keyframes at playhead
              </Button>
              {selectedKeyframe?.clipId === selectedClip.id && (
                <div className="col-span-2 space-y-2 rounded-lg border border-amber-300/30 bg-amber-300/[0.06] p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200">Selected {selectedKeyframe.kind} keyframe</span>
                    <button type="button" className="text-[10px] text-slate-400 hover:text-white" onClick={() => setSelectedKeyframe(null)}>Close</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] text-slate-400">Time (seconds)
                      <input aria-label="Selected keyframe time" type="number" min="0" max={selectedClip.duration} step="0.001" value={selectedKeyframe.time}
                        onChange={(event) => updateSelectedKeyframe({ time: Number(event.target.value) })}
                        className="mt-1 w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white" />
                    </label>
                    <label className="text-[10px] text-slate-400">{selectedKeyframe.kind === "effect" ? "Intensity" : selectedKeyframe.property ?? "Value"}
                      <input aria-label="Selected keyframe value" type="number"
                        min={selectedKeyframe.kind === "effect" || selectedKeyframe.property === "opacity" ? 0 : selectedKeyframe.property === "scale" ? 0.1 : -360}
                        max={selectedKeyframe.kind === "effect" || selectedKeyframe.property === "opacity" ? 1 : selectedKeyframe.property === "scale" ? 4 : 360}
                        step={selectedKeyframe.kind === "effect" || selectedKeyframe.property === "opacity" || selectedKeyframe.property === "scale" ? 0.01 : 1}
                        value={selectedKeyframe.kind === "effect"
                          ? selectedClip.effectLayers?.find((layer) => layer.id === selectedKeyframe.layerId)?.keyframes?.find((frame) => Math.abs(frame.time - selectedKeyframe.time) < 0.001)?.intensity ?? 0
                          : selectedClip.keyframes?.find((frame) => frame.property === selectedKeyframe.property && Math.abs(frame.time - selectedKeyframe.time) < 0.001)?.value ?? 0}
                        onChange={(event) => updateSelectedKeyframe({ value: Number(event.target.value) })}
                        className="mt-1 w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white" />
                    </label>
                  </div>
                  <button type="button" className="rounded border border-rose-400/30 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-400/10" onClick={removeSelectedKeyframe}>Delete keyframe</button>
                </div>
              )}
              <label className="block text-[10px] text-slate-400">
                Opacity · {Math.round((selectedClip.opacity ?? 1) * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={selectedClip.opacity ?? 1}
                  onChange={(event) =>
                    updateClip(selectedClip.id, { opacity: Number(event.target.value) })
                  }
                  className="mt-2 w-full accent-cyan-300"
                />
              </label>
              {selectedClip.type === "audio" && (
                <>
                  <label className="block text-[10px] text-slate-400">
                    Fade in · {(selectedClip.audioFadeIn ?? 0).toFixed(1)}s
                    <input
                      type="range"
                      min="0"
                      max={Math.min(8, selectedClip.duration / 2)}
                      step="0.1"
                      value={selectedClip.audioFadeIn ?? 0}
                      onChange={(event) =>
                        updateClip(selectedClip.id, { audioFadeIn: Number(event.target.value) })
                      }
                      className="mt-2 w-full accent-cyan-300"
                    />
                  </label>
                  <label className="block text-[10px] text-slate-400">
                    Fade out · {(selectedClip.audioFadeOut ?? 0).toFixed(1)}s
                    <input
                      type="range"
                      min="0"
                      max={Math.min(8, selectedClip.duration / 2)}
                      step="0.1"
                      value={selectedClip.audioFadeOut ?? 0}
                      onChange={(event) =>
                        updateClip(selectedClip.id, { audioFadeOut: Number(event.target.value) })
                      }
                      className="mt-2 w-full accent-cyan-300"
                    />
                  </label>
                  <p className="text-[9px] text-slate-500">
                    Waveform is generated from the imported audio when the browser can decode it.
                  </p>
                </>
              )}
              {selectedClip.type === "text" && (
                <>
                  <label className="block text-[10px] text-slate-400">
                    Text size · {selectedClip.textStyle?.fontSize ?? 28}px
                    <input
                      type="range"
                      min="12"
                      max="72"
                      step="1"
                      value={selectedClip.textStyle?.fontSize ?? 28}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          textStyle: {
                            fontSize: Number(event.target.value),
                            color: selectedClip.textStyle?.color ?? "#ffffff",
                            background: selectedClip.textStyle?.background ?? "transparent",
                            align: selectedClip.textStyle?.align ?? "center",
                          },
                        })
                      }
                      className="mt-2 w-full accent-cyan-300"
                    />
                  </label>
                  <label className="block text-[10px] text-slate-400">
                    Text color
                    <input
                      type="color"
                      value={selectedClip.textStyle?.color ?? "#ffffff"}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          textStyle: {
                            fontSize: selectedClip.textStyle?.fontSize ?? 28,
                            color: event.target.value,
                            background: selectedClip.textStyle?.background ?? "transparent",
                            align: selectedClip.textStyle?.align ?? "center",
                          },
                        })
                      }
                      className="mt-1 h-8 w-full rounded border border-white/10 bg-transparent"
                    />
                  </label>
                  <label className="block text-[10px] text-slate-400">
                    Text alignment
                    <select
                      value={selectedClip.textStyle?.align ?? "center"}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          textStyle: {
                            fontSize: selectedClip.textStyle?.fontSize ?? 28,
                            color: selectedClip.textStyle?.color ?? "#ffffff",
                            background: selectedClip.textStyle?.background ?? "transparent",
                            align: event.target.value as "left" | "center" | "right",
                          },
                        })
                      }
                      className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </>
              )}
              {selectedClip.type === "text" && (
                <label className="block text-[10px] text-slate-400">
                  Title text
                  <textarea
                    value={selectedClip.text ?? ""}
                    onChange={(event) => updateClip(selectedClip.id, { text: event.target.value })}
                    className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                    rows={3}
                  />
                </label>
              )}
              {selectedClip.type === "video" && (
                <label className="block text-[10px] text-slate-400">
                  Playback speed · {(selectedClip.speed ?? 1).toFixed(2)}×
                  <input
                    type="range"
                    min="0.25"
                    max="2"
                    step="0.05"
                    value={selectedClip.speed ?? 1}
                    onChange={(event) =>
                      updateClip(selectedClip.id, { speed: Number(event.target.value) })
                    }
                    className="mt-2 w-full accent-cyan-300"
                  />
                </label>
              )}
              <label className="block text-[10px] text-slate-400">
                Effect
                <select
                  value={selectedClip.effects?.[0] ?? "none"}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      effects: event.target.value === "none" ? [] : [event.target.value],
                    })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                >
                  <option value="none">None</option>
                  <option value="fade-in">Fade in</option>
                  <option value="fade-out">Fade out</option>
                  <option value="glow">Glow</option>
                  <option value="blur">Soft blur</option>
                  <option value="audio-fade-in">Audio fade in</option>
                  <option value="audio-fade-out">Audio fade out</option>
                </select>
              </label>
              <label className="block text-[10px] text-slate-400">
                Blend mode
                <select
                  value={selectedClip.blendMode ?? "source-over"}
                  onChange={(event) =>
                    updateClip(selectedClip.id, {
                      blendMode: event.target.value as NonNullable<typeof selectedClip.blendMode>,
                    })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#070a10] px-2 py-2 text-xs text-white"
                >
                  <option value="source-over">Normal</option>
                  <option value="multiply">Multiply</option>
                  <option value="screen">Screen</option>
                  <option value="overlay">Overlay</option>
                  <option value="darken">Darken</option>
                  <option value="lighten">Lighten</option>
                  <option value="color-dodge">Color dodge</option>
                  <option value="color-burn">Color burn</option>
                  <option value="hard-light">Hard light</option>
                  <option value="soft-light">Soft light</option>
                  <option value="difference">Difference</option>
                  <option value="exclusion">Exclusion</option>
                </select>
              </label>
              {selectedClip.type === "audio" && (
                <label className="block text-[10px] text-slate-400">
                  Volume · {Math.round((selectedClip.volume ?? 1) * 100)}%
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={selectedClip.volume ?? 1}
                    onChange={(event) =>
                      updateClip(selectedClip.id, { volume: Number(event.target.value) })
                    }
                    className="mt-2 w-full accent-cyan-300"
                  />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/10 text-[10px]"
                  onClick={() =>
                    updateClip(selectedClip.id, { start: Math.max(0, selectedClip.start - 1) })
                  }
                >
                  Move left
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/10 text-[10px]"
                  onClick={() => updateClip(selectedClip.id, { start: selectedClip.start + 1 })}
                >
                  Move right
                </Button>
              </div>
              <Button
                size="sm"
                variant="destructive"
                className="w-full text-xs"
                disabled={busy}
                onClick={() => void removeTimelineClips([selectedClip.id])}
              >
                Remove clip
              </Button>
              <div className="space-y-1 border-t border-white/10 pt-3">
                <p className="text-[10px] font-semibold tracking-wide text-slate-400">
                  SAVE OUTPUT
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full border-white/10 text-[10px]"
                  disabled={
                    busy || (selectedClip.type !== "image" && selectedClip.type !== "video")
                  }
                  onClick={() =>
                    void exportSelected(selectedClip.type === "image" ? "png" : "webm")
                  }
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Save to device
                </Button>
                {selectedClip.type === "image" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full border-white/10 text-[10px]"
                    disabled={busy}
                    onClick={() => void exportSelected("jpg")}
                  >
                    Export JPG
                  </Button>
                )}
              </div>
              {handoff && (
                <Button
                  size="sm"
                  disabled={(selectedClip.type !== "image" && selectedClip.type !== "video") || !selectedClip.assetId}
                  className="w-full bg-cyan-300 text-slate-950 hover:bg-cyan-200"
                  onClick={() => void returnToCreator()}
                >
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                  Return to Creator Studio
                </Button>
              )}
            </div>
          ) : (
            <div className="p-4 text-xs text-slate-500">
              Select a clip on the timeline to edit its properties.
            </div>
          )}
        </aside>
      </div>
      <div className="mx-auto flex max-w-[1800px] items-center justify-between gap-2 px-3 pb-4 text-[10px] text-slate-500">
        <span>{notice}</span>
        <span className="hidden sm:inline">
          Non-destructive editing · Originals remain unchanged
        </span>
      </div>

      <section className="chrono-mobile-dock" aria-label="Chrono editing controls">
        <div className="chrono-dock-tabs" role="tablist" aria-label="Editor panels">
          {(["media", "clip", "transform", "color", "mask", "fx", "save"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={dockTab === tab}
              className={dockTab === tab ? "chrono-dock-tab is-active" : "chrono-dock-tab"}
              onClick={() => setDockTab(tab)}
            >
              {tab === "fx" ? "FX" : tab === "save" ? "Save" : tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
        <div className="chrono-dock-pane">
          {dockTab === "media" && (
            <div className="chrono-media-library">
              <div className="chrono-dock-actions">
                <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
                  <Upload className="mr-1 h-3.5 w-3.5" />
                  Import media
                </Button>
                <Button size="sm" variant="outline" onClick={() => audioInput.current?.click()}>
                  <Music2 className="mr-1 h-3.5 w-3.5" />
                  Import audio
                </Button>
                <span className="chrono-dock-hint">
                  {mediaItems.length} items
                </span>
              </div>
              <div className="chrono-media-strip" aria-label="Imported media">
                {mediaItems.length ? mediaItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={selectedClipId === item.id ? "chrono-media-item is-selected" : "chrono-media-item"}
                    onClick={() => setSelectedClipId(item.id)}
                    title={item.name}
                    aria-label={"Select " + item.name}
                  >
                    <span className="chrono-media-thumb">
                      {item.type === "image" ? (
                        <img src={item.src} alt="" />
                      ) : item.type === "video" ? (
                        <video src={item.src} muted playsInline preload="metadata" />
                      ) : (
                        <Music2 className="h-5 w-5 text-cyan-300" />
                      )}
                    </span>
                    <span className="chrono-media-name">{item.name}</span>
                    <span className="chrono-media-type">{item.type}</span>
                  </button>
                )) : (
                  <span className="chrono-dock-hint">Your imported photos, videos and audio will appear here.</span>
                )}
              </div>
            </div>
          )}
          {dockTab === "clip" &&
            (selectedClip ? (
              <div className="chrono-dock-grid">
                <label>
                  Trim in{" "}
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={selectedClip.trim.start}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        trim: {
                          ...selectedClip.trim,
                          start: Math.max(0, Number(event.target.value) || 0),
                        },
                      })
                    }
                  />
                </label>
                <label>
                  Trim out{" "}
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={selectedClip.trim.end}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        trim: {
                          ...selectedClip.trim,
                          end: Math.max(selectedClip.trim.start, Number(event.target.value) || 0),
                        },
                      })
                    }
                  />
                </label>
                <Button size="sm" variant="outline" onClick={splitSelectedClip}>
                  <Scissors className="mr-1 h-3.5 w-3.5" />
                  Cut
                </Button>
                <Button size="sm" variant="outline" onClick={duplicateSelectedClip}>
                  <Copy className="mr-1 h-3.5 w-3.5" />
                  Duplicate
                </Button>
              </div>
            ) : (
              <span className="chrono-dock-hint">Select a clip on the timeline to edit it.</span>
            ))}
          {dockTab === "transform" &&
            (selectedClip ? (
              <div className="chrono-dock-grid">
                {(["scale", "rotation", "x", "y"] as const).map((key) => (
                  <label key={key}>
                    {key === "scale" ? "Zoom" : key === "rotation" ? "Rotate" : key.toUpperCase()}
                    <input
                      type="range"
                      min={key === "scale" ? 0.2 : -100}
                      max={key === "scale" ? 4 : key === "rotation" ? 360 : 100}
                      step={key === "scale" ? 0.05 : 1}
                      value={selectedClip.transform?.[key] ?? (key === "scale" ? 1 : 0)}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          transform: {
                            scale: 1,
                            rotation: 0,
                            x: 0,
                            y: 0,
                            ...selectedClip.transform,
                            [key]: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                ))}
                <Button size="sm" variant="outline" onClick={setClipKeyframes}>
                  Set motion keyframes
                </Button>
              </div>
            ) : (
              <span className="chrono-dock-hint">Select a clip to transform it.</span>
            ))}
          {dockTab === "color" &&
            (selectedClip ? (
              <div className="chrono-dock-grid">
                {(["brightness", "contrast", "saturation"] as const).map((key) => (
                  <label key={key}>
                    {key} · {Math.round((selectedClip.adjustments?.[key] ?? 1) * 100)}%
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.01}
                      value={selectedClip.adjustments?.[key] ?? 1}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          adjustments: {
                            brightness: selectedClip.adjustments?.brightness ?? 1,
                            contrast: selectedClip.adjustments?.contrast ?? 1,
                            saturation: selectedClip.adjustments?.saturation ?? 1,
                            temperature: selectedClip.adjustments?.temperature ?? 0,
                            tint: selectedClip.adjustments?.tint ?? 0,
                            [key]: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  Temperature · {Math.round((selectedClip.adjustments?.temperature ?? 0) * 100)}
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.01}
                    value={selectedClip.adjustments?.temperature ?? 0}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        adjustments: {
                          brightness: selectedClip.adjustments?.brightness ?? 1,
                          contrast: selectedClip.adjustments?.contrast ?? 1,
                          saturation: selectedClip.adjustments?.saturation ?? 1,
                          temperature: Number(event.target.value),
                          tint: selectedClip.adjustments?.tint ?? 0,
                        },
                      })
                    }
                  />
                </label>
              </div>
            ) : (
              <span className="chrono-dock-hint">Select a clip to adjust color.</span>
            ))}
          {dockTab === "mask" &&
            (selectedClip ? (
              <div className="chrono-dock-grid">
                <label>
                  Mask shape
                  <select
                    value={selectedClip.mask?.shape ?? "rectangle"}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        mask: {
                          shape: event.target.value as NonNullable<ChronoClip["mask"]>["shape"],
                          feather: selectedClip.mask?.feather ?? 0,
                          inverted: selectedClip.mask?.inverted ?? false,
                        },
                      })
                    }
                  >
                    <option value="rectangle">Rectangle</option>
                    <option value="rounded">Rounded</option>
                    <option value="circle">Circle</option>
                    <option value="diamond">Diamond</option>
                    <option value="triangle">Triangle</option>
                    <option value="hexagon">Hexagon</option>
                    <option value="pentagon">Pentagon</option>
                    <option value="star">Star</option>
                    <option value="heart">Heart</option>
                  </select>
                </label>
                <label className="chrono-dock-check">
                  <input
                    type="checkbox"
                    checked={selectedClip.chromaKey?.enabled ?? false}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        chromaKey: {
                          enabled: event.target.checked,
                          color: selectedClip.chromaKey?.color ?? "#00ff00",
                          tolerance: selectedClip.chromaKey?.tolerance ?? 28,
                          softness: selectedClip.chromaKey?.softness ?? 18,
                        },
                      })
                    }
                  />
                  Green-screen key
                </label>
                <label>
                  Key tolerance
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={selectedClip.chromaKey?.tolerance ?? 28}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        chromaKey: {
                          enabled: true,
                          color: selectedClip.chromaKey?.color ?? "#00ff00",
                          tolerance: Number(event.target.value),
                          softness: selectedClip.chromaKey?.softness ?? 18,
                        },
                      })
                    }
                  />
                </label>
                <label className="chrono-dock-check">
                  <input
                    type="checkbox"
                    checked={selectedClip.mask?.inverted ?? false}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        mask: {
                          shape: selectedClip.mask?.shape ?? "rectangle",
                          feather: selectedClip.mask?.feather ?? 0,
                          inverted: event.target.checked,
                        },
                      })
                    }
                  />
                  Invert mask
                </label>
                <label>
                  Feather
                  <input
                    type="range"
                    min="0"
                    max="50"
                    value={selectedClip.mask?.feather ?? 0}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        mask: {
                          shape: selectedClip.mask?.shape ?? "rectangle",
                          feather: Number(event.target.value),
                          inverted: selectedClip.mask?.inverted ?? false,
                        },
                      })
                    }
                  />
                </label>
              </div>
            ) : (
              <span className="chrono-dock-hint">
                Select a clip to edit masks and green screen.
              </span>
            ))}
          {dockTab === "fx" &&
            (selectedClip ? (
              <div className="chrono-dock-grid">
                <label>
                  Filter
                  <select
                    value={selectedClip.filter}
                    onChange={(event) =>
                      updateClip(selectedClip.id, { filter: event.target.value })
                    }
                  >
                    <option value="original">Original</option>
                    <option value="vivid">Vivid</option>
                    <option value="cinematic">Cinematic</option>
                    <option value="mono">Mono</option>
                    <option value="warm">Warm</option>
                    <option value="cool">Cool</option>
                  </select>
                </label>
                <div className="col-span-2 flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Effect stack · {(selectedClip.effectLayers ?? []).length}</span>
                  <select
                    aria-label="Add effect layer"
                    defaultValue=""
                    className="min-w-0 flex-1 rounded-md border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white"
                    onChange={(event) => {
                      if (event.target.value) addEffectLayer(event.target.value as ChronoEffectKind);
                      event.target.value = "";
                    }}
                  >
                    <option value="">+ Add effect layer</option>
                    <option value="blur">Blur</option>
                    <option value="glow">Glow</option>
                    <option value="grayscale">Grayscale</option>
                    <option value="sepia">Sepia</option>
                    <option value="brightness">Brightness</option>
                    <option value="contrast">Contrast</option>
                    <option value="saturate">Saturation</option>
                  </select>
                </div>
                {(selectedClip.effectLayers ?? []).map((layer, index) => (
                  <div key={layer.id} className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto] gap-1 rounded-lg border border-cyan-300/15 bg-slate-950/60 p-2">
                    <label className="flex min-w-0 items-center gap-2 text-[10px] font-semibold capitalize text-slate-200">
                      <input type="checkbox" checked={layer.enabled} onChange={(event) => updateEffectLayer(layer.id, { enabled: event.target.checked })} />
                      {index + 1}. {layer.kind}
                    </label>
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`Move ${layer.kind} up`} disabled={index === 0} className="rounded border border-white/15 px-2 text-xs disabled:opacity-30" onClick={() => moveEffectLayer(layer.id, -1)}>↑</button>
                      <button type="button" aria-label={`Move ${layer.kind} down`} disabled={index === (selectedClip.effectLayers?.length ?? 0) - 1} className="rounded border border-white/15 px-2 text-xs disabled:opacity-30" onClick={() => moveEffectLayer(layer.id, 1)}>↓</button>
                      <button type="button" aria-label={`Remove ${layer.kind}`} className="rounded border border-rose-400/30 px-2 text-xs text-rose-300" onClick={() => updateClip(selectedClip.id, { effectLayers: (selectedClip.effectLayers ?? []).filter((item) => item.id !== layer.id) })}>×</button>
                    </div>
                    <label className="col-span-2 grid grid-cols-[1fr_auto] items-center gap-2 text-[10px] text-slate-300">
                      Intensity · {Math.round(layer.intensity * 100)}%
                      <span>{layer.keyframes?.length ?? 0} keyframes</span>
                      <input className="col-span-2 w-full accent-cyan-400" type="range" min="0" max="1" step="0.01" value={layer.intensity} onChange={(event) => updateEffectLayer(layer.id, { intensity: Number(event.target.value) })} />
                    </label>
                    <label className="col-span-2 grid grid-cols-[1fr_auto] items-center gap-2 text-[10px] text-slate-300">
                      Layer opacity · {Math.round((layer.opacity ?? 1) * 100)}%
                      <input className="col-span-2 w-full accent-cyan-400" type="range" min="0" max="1" step="0.01" value={layer.opacity ?? 1} onChange={(event) => updateEffectLayer(layer.id, { opacity: Number(event.target.value) })} />
                    </label>
                    <label className="col-span-2 grid grid-cols-[1fr_1fr] items-center gap-2 text-[10px] text-slate-300">
                      Blend mode
                      <select
                        aria-label={`${layer.kind} effect blend mode`}
                        className="rounded border border-white/15 bg-slate-950 px-2 py-1"
                        value={layer.blendMode ?? "source-over"}
                        onChange={(event) => updateEffectLayer(layer.id, { blendMode: event.target.value as NonNullable<ChronoClip["blendMode"]> })}
                      >
                        <option value="source-over">Normal</option>
                        <option value="screen">Screen</option>
                        <option value="multiply">Multiply</option>
                        <option value="overlay">Overlay</option>
                        <option value="darken">Darken</option>
                        <option value="lighten">Lighten</option>
                        <option value="color-dodge">Color dodge</option>
                        <option value="color-burn">Color burn</option>
                        <option value="hard-light">Hard light</option>
                        <option value="soft-light">Soft light</option>
                        <option value="difference">Difference</option>
                        <option value="exclusion">Exclusion</option>
                      </select>
                    </label>
                    <label className="col-span-2 grid grid-cols-[1fr_1fr] items-center gap-2 text-[10px] text-slate-300">
                      Layer mask
                      <select
                        aria-label={`${layer.kind} effect mask shape`}
                        className="rounded border border-white/15 bg-slate-950 px-2 py-1"
                        value={layer.mask?.shape ?? "rectangle"}
                        onChange={(event) => updateEffectLayer(layer.id, {
                          mask: {
                            shape: event.target.value as NonNullable<ChronoClip["mask"]>["shape"],
                            feather: layer.mask?.feather ?? 0,
                            inverted: layer.mask?.inverted ?? false,
                          },
                        })}
                      >
                        <option value="rectangle">Full frame</option>
                        <option value="rounded">Rounded</option>
                        <option value="circle">Circle</option>
                        <option value="diamond">Diamond</option>
                        <option value="triangle">Triangle</option>
                        <option value="hexagon">Hexagon</option>
                        <option value="pentagon">Pentagon</option>
                        <option value="star">Star</option>
                        <option value="heart">Heart</option>
                      </select>
                    </label>
                    {layer.mask && layer.mask.shape !== "rectangle" && (
                      <>
                        <label className="col-span-2 grid grid-cols-[1fr_auto] items-center gap-2 text-[10px] text-slate-300">
                          Feather · {layer.mask.feather}px
                          <input className="col-span-2 w-full accent-cyan-400" type="range" min="0" max="50" value={layer.mask.feather} onChange={(event) => updateEffectLayer(layer.id, { mask: { ...layer.mask!, feather: Number(event.target.value) } })} />
                        </label>
                        <label className="col-span-2 flex items-center gap-2 text-[10px] text-slate-300">
                          <input type="checkbox" checked={layer.mask.inverted} onChange={(event) => updateEffectLayer(layer.id, { mask: { ...layer.mask!, inverted: event.target.checked } })} />
                          Invert layer mask
                        </label>
                      </>
                    )}
                    <button type="button" className="col-span-2 justify-self-start rounded border border-cyan-300/25 px-2 py-1 text-[10px] text-cyan-200" onClick={() => setEffectKeyframe(layer.id)}>Set intensity keyframe at playhead</button>
                  </div>
                ))}
                <label>
                  Transition
                  <select
                    value={selectedClip.transition?.type ?? "none"}
                    onChange={(event) =>
                      updateClip(selectedClip.id, {
                        transition: {
                          type: event.target.value as "none" | "fade" | "crossfade",
                          duration: selectedClip.transition?.duration ?? 0.5,
                        },
                      })
                    }
                  >
                    <option value="none">None</option>
                    <option value="fade">Fade</option>
                    <option value="crossfade">Crossfade</option>
                  </select>
                </label>
                {selectedClip.type === "audio" && (
                  <label>
                    Audio EQ · Low
                    <input
                      type="range"
                      min="-12"
                      max="12"
                      value={selectedClip.audioEq?.low ?? 0}
                      onChange={(event) =>
                        updateClip(selectedClip.id, {
                          audioEq: {
                            low: Number(event.target.value),
                            mid: selectedClip.audioEq?.mid ?? 0,
                            high: selectedClip.audioEq?.high ?? 0,
                          },
                        })
                      }
                    />
                  </label>
                )}
              </div>
            ) : (
              <span className="chrono-dock-hint">Select a clip to apply effects.</span>
            ))}
          {dockTab === "save" && (
            <div className="chrono-dock-actions">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void saveProject()}
              >
                <Save className="mr-1 h-3.5 w-3.5" />
                Save & New
              </Button>
              <Button
                size="sm"
                disabled={
                  busy ||
                  !selectedClip ||
                  (selectedClip.type !== "image" && selectedClip.type !== "video")
                }
                onClick={() => void exportSelected(selectedClip?.type === "image" ? "png" : "webm")}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                Save to device
              </Button>
              <Button size="sm" variant="outline" onClick={() => void returnToCreator()}>
                Return to Creator Studio
              </Button>
            </div>
          )}
        </div>
      </section>
      <style>{`
        .chrono-locked-studio{height:100%;min-height:0;overflow:hidden;display:grid;grid-template-rows:44px minmax(0,1fr) 14px 148px;gap:6px;padding:6px 8px 6px;background:radial-gradient(circle at 12% 4%,rgba(139,92,246,.18),transparent 42%),radial-gradient(circle at 88% 8%,rgba(34,211,238,.13),transparent 42%),#070a10;box-sizing:border-box}
        .chrono-topbar{min-width:0;min-height:44px!important;height:44px;border:1px solid rgba(148,175,255,.2);border-radius:13px;padding:0 8px}
        .chrono-topbar>div:first-child{flex:1;min-width:0;overflow:hidden}.chrono-topbar>div:last-child{flex-shrink:0}.chrono-project-title{width:clamp(72px,34vw,230px)!important;max-width:100%;min-width:0}
        .chrono-workspace-grid{width:100%;height:100%;min-height:0;overflow:hidden;grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr);gap:6px;padding:0!important}
        .chrono-workspace-grid>aside:first-child,.chrono-workspace-grid>aside:last-child{display:none!important}
        .chrono-workspace-grid>section{min-width:0;min-height:0;height:100%;overflow:hidden;display:grid;grid-template-rows:32px minmax(0,1fr) 116px;gap:6px}.chrono-editor-stage{grid-template-rows:30px minmax(80px,1fr) 34px minmax(90px,20dvh)!important;gap:6px!important}.chrono-editor-stage> :not([hidden])~ :not([hidden]){margin-top:0!important}.chrono-editor-stage>div:first-child{height:34px!important;min-height:34px!important}.chrono-editor-stage>div:nth-child(3){height:42px!important;min-height:42px!important;min-width:0;overflow:visible}.chrono-monitor{min-width:0;min-height:0!important;overflow:hidden;display:grid!important;place-items:center;padding:6px!important}.chrono-monitor img,.chrono-monitor video,.chrono-monitor canvas{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}.chrono-quick-rail{position:relative;display:flex;flex:1 1 auto;min-width:0;width:100%;max-width:100%;flex-wrap:nowrap!important;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:none;touch-action:pan-x;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;pointer-events:auto}.chrono-quick-rail::-webkit-scrollbar{display:none}.chrono-overlay-sheet{max-width:calc(100% - 16px)}.chrono-timeline-card [role=slider]{transition:opacity .12s ease}.chrono-quick-rail>*{flex:0 0 auto;white-space:nowrap;pointer-events:auto}.chrono-timeline-actions{flex:1;min-width:0;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x}.chrono-timeline-actions>*{flex-shrink:0}.chrono-timeline-actions::-webkit-scrollbar{display:none}.chrono-timeline-card{min-height:0;max-height:24dvh;display:flex;flex-direction:column}.chrono-timeline-scroll{min-height:0;max-height:calc(24dvh - 38px);overflow:auto;overscroll-behavior:contain}.chrono-timeline-scroll>div>div:not(:first-child){min-height:40px!important}
        .chrono-preview-pane{width:auto;height:100%;max-height:100%;max-width:100%;min-width:0;min-height:0;flex:0 1 auto;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;background:#03050a;border:1px solid rgba(148,175,255,.14);border-radius:8px;padding:5px}.chrono-preview-pane>img,.chrono-preview-pane>video{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain}.chrono-monitor-split{gap:6px}.chrono-monitor-split .chrono-preview-pane{width:calc(50% - 3px);height:auto;max-height:100%;flex:0 1 calc(50% - 3px)}.chrono-compare-pane{width:calc(50% - 3px);height:auto;max-height:100%;max-width:calc(50% - 3px);min-width:0;flex:0 1 calc(50% - 3px);display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;border:1px solid rgba(34,211,238,.35);border-radius:8px;background:#03050a;padding:5px}.chrono-compare-pane img,.chrono-compare-pane video{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain}.chrono-compare-pane>span:not(.chrono-compare-label){color:#fff;font-size:12px;text-align:center}.chrono-compare-label{position:absolute;top:5px;left:5px;z-index:2;border-radius:4px;background:rgba(0,0,0,.75);padding:3px 5px;color:#a5f3fc;font-size:8px;font-weight:800;letter-spacing:.08em}.chrono-compare-shape{width:48%;aspect-ratio:1}.chrono-preview-pane:has(video),.chrono-preview-pane:has(img){overflow:hidden}
        .chrono-workspace-grid>section>div:first-child{height:32px;min-height:32px;overflow:hidden}
        .chrono-workspace-grid>section>div:nth-child(2){min-height:0;overflow:hidden;display:flex;flex-direction:column}
        .chrono-workspace-grid>section>div:nth-child(2)>div:last-child{min-height:0;flex:1}
        .chrono-workspace-grid>section>div:nth-child(3){height:116px;min-height:0;overflow:hidden}
        .chrono-mobile-dock{min-height:0;height:100%;max-height:none;min-width:0;border:1px solid rgba(148,175,255,.2);border-radius:14px;background:linear-gradient(135deg,rgba(17,24,45,.98),rgba(7,12,26,.98));padding:6px;display:grid;grid-template-rows:30px minmax(0,1fr);gap:5px;overflow:hidden;box-shadow:0 10px 32px rgba(0,0,0,.24),inset 0 1px rgba(255,255,255,.04)}
        .chrono-dock-tabs{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;min-width:0;overflow:hidden}
        .chrono-dock-tab{min-width:0;overflow:hidden;text-overflow:clip;white-space:nowrap;padding:4px 1px;border:1px solid rgba(148,175,255,.18);border-radius:9px;color:#94a3b8;font-size:clamp(7px,2vw,9px);font-weight:800;letter-spacing:-.02em}
        .chrono-dock-tab.is-active{color:#06121b;background:linear-gradient(110deg,#a78bfa,#22d3ee);border-color:transparent;box-shadow:0 0 18px rgba(34,211,238,.18)}
        .chrono-dock-pane{min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;display:block;scrollbar-width:thin;scrollbar-color:rgba(34,211,238,.35) transparent}.chrono-dock-pane button,.chrono-dock-pane input,.chrono-dock-pane select{touch-action:manipulation}.chrono-media-library{height:100%;min-height:0;display:grid;grid-template-rows:30px minmax(0,1fr);gap:5px}.chrono-media-strip{display:flex;align-items:stretch;gap:7px;min-height:0;overflow-x:auto;overflow-y:hidden;padding:1px 1px 4px;scrollbar-width:thin;overscroll-behavior-x:contain}.chrono-media-item{flex:0 0 76px;min-width:0;display:grid;grid-template-rows:44px 16px 12px;gap:2px;padding:4px;border:1px solid rgba(148,175,255,.16);border-radius:8px;background:rgba(7,12,26,.72);text-align:left;overflow:hidden}.chrono-media-item.is-selected{border-color:#22d3ee;background:rgba(34,211,238,.1)}.chrono-media-thumb{display:grid;place-items:center;min-width:0;overflow:hidden;border-radius:5px;background:#080d19}.chrono-media-thumb img,.chrono-media-thumb video{width:100%;height:100%;object-fit:cover}.chrono-media-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;font-size:9px}.chrono-media-type{color:#7dd3fc;font-size:8px;text-transform:uppercase}.chrono-dock-grid{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 8px;align-items:stretch}.chrono-dock-grid label{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);align-content:center;gap:3px;padding:5px 7px;border:1px solid rgba(148,175,255,.14);border-radius:8px;background:rgba(7,12,26,.62);color:#a8b4c8;font-size:10px;line-height:1.15;text-transform:capitalize}.chrono-dock-grid input[type=range]{grid-column:1/-1;width:100%;min-width:0;height:16px;margin:0;accent-color:#22d3ee;touch-action:pan-y}.chrono-dock-grid input[type=number],.chrono-dock-grid select{min-width:0;width:100%;border:1px solid rgba(148,175,255,.2);border-radius:6px;background:#080d19;padding:4px;color:#eef2ff;font-size:10px}.chrono-dock-grid input[type=number],.chrono-dock-grid select{min-width:0;width:100%;border:1px solid rgba(148,175,255,.2);border-radius:6px;background:#080d19;padding:4px;color:#eef2ff;font-size:10px}.chrono-dock-check{display:flex!important;align-items:center}.chrono-dock-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.chrono-dock-hint{color:#94a3b8;font-size:10px}
        @media(min-width:900px){.chrono-locked-studio{grid-template-rows:48px minmax(0,1fr);grid-template-columns:minmax(0,1fr)}.chrono-workspace-grid{grid-template-columns:220px minmax(0,1fr) 260px!important}.chrono-workspace-grid>aside:first-child,.chrono-workspace-grid>aside:last-child{display:block!important;min-height:0;overflow:auto}.chrono-workspace-grid>section{grid-template-rows:32px minmax(0,1fr) 132px}.chrono-mobile-dock{display:none}}
        @media(max-height:700px){.chrono-locked-studio{grid-template-rows:38px minmax(0,1fr) 0 minmax(96px,30dvh);gap:4px;padding:4px 6px 4px}.chrono-topbar{height:38px;min-height:38px!important;padding:0 6px}.chrono-workspace-grid>section{grid-template-rows:20px minmax(0,1fr) 28px 52px;gap:4px}.chrono-workspace-grid>section>div:first-child{height:20px;min-height:20px}.chrono-workspace-grid>section>div:nth-child(3){height:28px;min-height:28px}.chrono-editor-stage{grid-template-rows:20px minmax(42px,1fr) 28px 52px!important;gap:4px!important}.chrono-editor-stage>div:first-child{height:20px!important;min-height:20px!important}.chrono-editor-stage>div:nth-child(3){height:28px!important;min-height:28px!important}.chrono-timeline-card{max-height:100%;min-height:0}.chrono-timeline-scroll{max-height:calc(100% - 32px)}.chrono-workspace-grid>section>div:nth-child(3){height:28px;min-height:28px}.chrono-mobile-dock{min-height:0;max-height:none;grid-template-rows:27px minmax(0,1fr);padding:5px}.chrono-dock-tab{font-size:8px;padding:3px 0}.chrono-media-library{grid-template-rows:24px minmax(0,1fr)}.chrono-media-item{grid-template-rows:34px 13px 9px}.chrono-dock-grid{gap:4px 6px}.chrono-dock-grid label{padding:3px 5px}.chrono-dock-grid input[type=range]{height:14px}}
      `}</style>
    </main>
  );
}
