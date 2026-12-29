import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft, AudioLines, Camera, Captions, Clapperboard, Cloud, Copy, Crop, Download,
  Film, FolderOpen, ImagePlus, Lightbulb, Menu, Pause, Play, Plus, Redo2, Repeat, RotateCcw, Save, Undo2,
  Scissors, Settings2, Share2, SkipBack, SkipForward, Sparkles, Sticker, Trash2, WandSparkles, X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { uploadAccountStorageFile } from "@/lib/account-storage-upload";
import { aiTask } from "@/lib/ai.functions";
import { alignClipsToBeats, getEditorTimelineDuration } from "@/lib/edits-timeline";
import { getCaptionAnchor, getCaptionAnchorFromPointer } from "@/lib/edits-caption";
import { clampPlayhead, getClipFilter, normalizeProjectDocument, type AuroraEffectLayer } from "@/lib/aurora-edit-engine";
import { estimateMotionVectors, filterMotionDirection, smoothMotionVectors, buildWaveformPeaks, interpolateKeyframes, type MotionVector } from "@/lib/aurora-motion";

export const Route = createFileRoute("/edits")({
  head: () => ({
    meta: [
      { title: "NEXORA Edits — Creator Studio" },
      { name: "description", content: "Create and edit Reels, videos and carousels in NEXORA Edits." },
    ],
  }),
  component: EditsMiniApp,
});

type Track = "video" | "adjustment" | "caption" | "audio" | "motion" | "marker";
type Clip = {
  id: string; track: Track; title: string; start: number; duration: number;
  assetUrl?: string; assetKind?: "video" | "image" | "audio";
  brightness?: number; contrast?: number; saturation?: number; temperature?: number; tint?: number; volume?: number; fadeIn?: number; fadeOut?: number; muted?: boolean; solo?: boolean; previewAssetKey?: string; previewAssetUrl?: string;
  cropX?: number; cropY?: number; cropW?: number; cropH?: number;
  text?: string; scale?: number; rotation?: number; assetKey?: string; captionX?: number; captionY?: number; captionSize?: number; captionColor?: string; captionPosition?: "top" | "center" | "bottom"; captionBackground?: boolean;
  effect?: "none" | "mono" | "sepia" | "blur" | "vivid" | "glow" | "vintage" | "cool" | "warm" | "dream";
  effects?: AuroraEffectLayer[];
  mask?: "none" | "circle" | "diamond" | "rounded" | "oval" | "star" | "heart";
  motion?: "none" | "zoom-in" | "zoom-out" | "rotate";
  transition?: "none" | "fade" | "flash" | "wipe" | "slide" | "zoom" | "blur";
  transitionDuration?: number;
  frame?: "none" | "neon" | "gold" | "film" | "polaroid";
  fit?: "cover" | "contain";
  motionDensity?: number; motionSmoothing?: number; directionFocus?: number; aiStrength?: number; motionVectors?: MotionVector[]; sourceClipId?: string;
  keyframes?: Array<{ property: "scale" | "rotation" | "volume" | "transitionProgress"; time: number; value: number }>;
  thumbnail?: string; templateId?: string;
};
type Slide = { id: string; title: string; note: string };
type EditTemplate = {
  id: string; name: string; category: string; description: string; gradient: string;
  effect: NonNullable<Clip["effect"]>; brightness: number; contrast: number; saturation: number;
  temperature: number; tint: number; motion: NonNullable<Clip["motion"]>;
  transition: NonNullable<Clip["transition"]>; transitionDuration?: number; frame: NonNullable<Clip["frame"]>;
  scale: number; rotation?: number; mask?: Clip["mask"]; fit?: Clip["fit"]; keyframes?: Clip["keyframes"];
  captionLines: string[]; captionColor: string; captionSize: number;
  captionPosition: NonNullable<Clip["captionPosition"]>; captionBackground: boolean;
  effectLayer?: AuroraEffectLayer["kind"];
  effectLayers?: AuroraEffectLayer[];
  custom?: boolean;
  createdAt?: string;
};
type EditProjectSnapshot = {
  version: 1;
  clips: Array<Omit<Clip, "assetUrl" | "thumbnail">>;
  ratio: string;
  slides: Slide[];
  ideas: Array<{ title: string; note: string }>;
  savedAt: string;
};
type EditHistoryCheckpoint = {
  id: string;
  label: string;
  createdAt: string;
  snapshot: EditProjectSnapshot;
};
type EditHistoryStore = {
  version: 1;
  undo: EditProjectSnapshot[];
  redo: EditProjectSnapshot[];
  checkpoints: EditHistoryCheckpoint[];
};
type EditHistoryRuntime = {
  undo: EditProjectSnapshot[];
  redo: EditProjectSnapshot[];
  checkpoints: EditHistoryCheckpoint[];
  previous: EditProjectSnapshot | null;
  lastChangeAt: number;
  applying: boolean;
};

const MAX_EDIT_UNDO = 14;
const MAX_EDIT_CHECKPOINTS = 6;
const EDIT_HISTORY_KEY = "history";

function createEditProjectSnapshot(
  clips: Clip[],
  ratio: string,
  slides: Slide[],
  ideas: Array<{ title: string; note: string }>,
): EditProjectSnapshot {
  return {
    version: 1,
    clips: clips.map(({ assetUrl: _assetUrl, previewAssetUrl: _previewUrl, thumbnail: _thumbnail, ...clip }) => ({
      ...clip,
      keyframes: clip.keyframes?.slice(-120),
      motionVectors: clip.motionVectors?.slice(-160),
    })),
    ratio,
    slides: slides.map((slide) => ({ ...slide })),
    ideas: ideas.map((idea) => ({ ...idea })),
    savedAt: new Date().toISOString(),
  };
}

function editSnapshotSignature(snapshot: EditProjectSnapshot): string {
  return JSON.stringify({
    clips: snapshot.clips,
    ratio: snapshot.ratio,
    slides: snapshot.slides,
    ideas: snapshot.ideas,
  });
}

type VideoTransitionPair = {
  outgoing: Clip;
  incoming: Clip;
  kind: NonNullable<Clip["transition"]>;
  progress: number;
};

function getVideoTransitionPair(videoClips: Clip[], time: number): VideoTransitionPair | null {
  const ordered = [...videoClips]
    .filter((clip) => clip.track === "video" && clip.assetUrl)
    .sort((a, b) => a.start - b.start);
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const outgoing = ordered[index];
    const incoming = ordered[index + 1];
    const kind = outgoing.transition ?? "none";
    if (kind === "none") continue;
    const duration = Math.max(0.16, Math.min(1.5, outgoing.transitionDuration ?? 0.45));
    const outgoingEnd = outgoing.start + outgoing.duration;
    const overlaps = incoming.start < outgoingEnd;
    const start = overlaps ? incoming.start : outgoingEnd - duration;
    const end = overlaps ? Math.min(outgoingEnd, incoming.start + duration) : outgoingEnd;
    if (end <= start || time < start || time > end) continue;
    return {
      outgoing,
      incoming,
      kind,
      progress: Math.max(0, Math.min(1, outgoing.keyframes?.some((key) => key.property === "transitionProgress") ? interpolateKeyframes(outgoing.keyframes.filter((key) => key.property === "transitionProgress"), Math.max(0, time - outgoing.start)) : (time - start) / (end - start))),
    };
  }
  return null;
}

const STORE = "nexora-edits-mini-v1";
const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const MEDIA_DB = "nexora-edits-media-v1";
const CLOUD_PROJECT_KEY = "nexora-edits-cloud-project-id";
function mediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEDIA_DB, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("assets")) db.createObjectStore("assets");
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function storeMedia(key: string, blob: Blob) {
  const db = await mediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("assets", "readwrite"); tx.objectStore("assets").put(blob, key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  }); db.close();
}
async function readMedia(key: string): Promise<Blob | undefined> {
  const db = await mediaDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction("assets", "readonly").objectStore("assets").get(key);
    request.onsuccess = () => resolve(request.result as Blob | undefined); request.onerror = () => reject(request.error);
  }); db.close(); return blob;
}
async function deleteMedia(key: string): Promise<void> {
  const db = await mediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("assets", "readwrite");
      tx.objectStore("assets").delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Media cleanup was interrupted."));
    });
  } finally {
    db.close();
  }
}

let projectWriteQueue: Promise<void> = Promise.resolve();
async function writeProjectSnapshot(snapshot: unknown, key = "active"): Promise<void> {
  const db = await mediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("projects", "readwrite");
      tx.objectStore("projects").put(snapshot, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Project save was interrupted."));
    });
  } finally {
    db.close();
  }
}
async function readProjectSnapshot<T>(key = "active"): Promise<T | undefined> {
  const db = await mediaDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction("projects", "readonly").objectStore("projects").get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
function queueProjectSnapshot(snapshot: unknown, key = "active"): Promise<void> {
  projectWriteQueue = projectWriteQueue.catch(() => undefined).then(() => writeProjectSnapshot(snapshot, key));
  return projectWriteQueue;
}
function clearProjectSnapshot(): Promise<void> {
  projectWriteQueue = projectWriteQueue.catch(() => undefined).then(async () => {
    const db = await mediaDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        tx.objectStore("projects").delete("active");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error("Project cleanup was interrupted."));
      });
    } finally {
      db.close();
    }
  });
  return projectWriteQueue;
}
const initialClips: Clip[] = [];
const EDIT_TEMPLATES: EditTemplate[] = [
  { id:"aurora-film", name:"Aurora Film", category:"CINEMATIC", description:"Warm film grade, gentle push-in and premium title cards.", gradient:"linear-gradient(135deg,#172554,#7c3aed 48%,#0e7490)", effect:"warm", brightness:.98, contrast:1.16, saturation:1.12, temperature:24, tint:-5, motion:"zoom-in", transition:"fade", frame:"film", scale:1.02, captionLines:["A STORY WORTH FEELING","EVERY FRAME HAS A PURPOSE","MADE TO BE REMEMBERED"], captionColor:"#fff2d5", captionSize:44, captionPosition:"bottom", captionBackground:true, effectLayer:"vignette" },
  { id:"neon-pulse", name:"Neon Pulse", category:"FUTURE / NIGHT", description:"Electric color, neon edge glow and kinetic movement.", gradient:"linear-gradient(135deg,#020617,#7e22ce 52%,#0891b2)", effect:"glow", brightness:1.04, contrast:1.24, saturation:1.38, temperature:0, tint:12, motion:"rotate", transition:"flash", frame:"neon", scale:1.04, captionLines:["ENTER THE NEXT WAVE","TURN UP THE ENERGY","STAY IN THE MOMENT"], captionColor:"#a5f3fc", captionSize:46, captionPosition:"center", captionBackground:true, effectLayer:"glow" },
  { id:"product-luxe", name:"Product Luxe", category:"PRODUCT", description:"Clean detail, confident contrast and premium product framing.", gradient:"linear-gradient(135deg,#111827,#52525b 52%,#a16207)", effect:"vivid", brightness:1.08, contrast:1.12, saturation:1.08, temperature:12, tint:0, motion:"zoom-in", transition:"fade", frame:"gold", scale:1.08, captionLines:["DESIGNED TO STAND OUT","DETAIL MAKES THE DIFFERENCE","DISCOVER YOUR NEXT FAVOURITE"], captionColor:"#fff7ed", captionSize:40, captionPosition:"bottom", captionBackground:true, effectLayer:"film" },
  { id:"soft-editorial", name:"Soft Editorial", category:"MINIMAL", description:"Airy tones, subtle movement and refined typography.", gradient:"linear-gradient(135deg,#334155,#94a3b8 50%,#f5d0fe)", effect:"dream", brightness:1.1, contrast:.98, saturation:.88, temperature:8, tint:-4, motion:"zoom-out", transition:"fade", frame:"none", scale:1, captionLines:["A LITTLE MORE MEANING","SLOW DOWN AND NOTICE","THE BEAUTY IS IN THE DETAILS"], captionColor:"#ffffff", captionSize:42, captionPosition:"bottom", captionBackground:false },
  { id:"velocity-cut", name:"Velocity Cut", category:"SPORT / ACTION", description:"Punchy color, fast motion accents and bold action captions.", gradient:"linear-gradient(135deg,#7f1d1d,#ea580c 48%,#facc15)", effect:"vivid", brightness:1.02, contrast:1.25, saturation:1.32, temperature:4, tint:4, motion:"zoom-out", transition:"flash", frame:"none", scale:1.06, captionLines:["NO PAUSE. ALL MOMENTUM.","PUSH PAST THE LIMIT","THIS IS YOUR MOMENT"], captionColor:"#fff7ed", captionSize:46, captionPosition:"center", captionBackground:true, effectLayer:"chromatic" },
  { id:"noir-story", name:"Noir Story", category:"MONOCHROME", description:"Deep blacks, crisp contrast and documentary-style titles.", gradient:"linear-gradient(135deg,#020617,#27272a 55%,#71717a)", effect:"mono", brightness:.96, contrast:1.32, saturation:.08, temperature:0, tint:0, motion:"none", transition:"fade", frame:"polaroid", scale:1, captionLines:["BEHIND THE MOMENT","SOME STORIES STAY WITH YOU","THE END IS A NEW BEGINNING"], captionColor:"#ffffff", captionSize:40, captionPosition:"bottom", captionBackground:true, effectLayer:"grain" },
  { id:"creator-intro", name:"Creator Intro", category:"CREATOR", description:"A bold personal opener, vibrant finish and reusable hook cards.", gradient:"linear-gradient(135deg,#4c1d95,#db2777 50%,#0e7490)", effect:"vivid", brightness:1.05, contrast:1.15, saturation:1.24, temperature:4, tint:6, motion:"zoom-in", transition:"fade", frame:"neon", scale:1.03, captionLines:["WELCOME TO MY WORLD","HERE IS WHAT I CREATE","FOLLOW THE JOURNEY"], captionColor:"#fdf4ff", captionSize:45, captionPosition:"center", captionBackground:true, effectLayer:"holographic" },
];
const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] px-3 text-[11px] font-bold text-slate-100 transition hover:border-cyan-300/40 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";
const primary = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 via-violet-500 to-fuchsia-500 px-3 text-[11px] font-extrabold text-white shadow-lg shadow-violet-950/30 transition hover:brightness-110 disabled:opacity-40";

function EditsMiniApp() {
  const [tab, setTab] = useState<"edit" | "templates" | "ideas" | "inspiration" | "camera" | "insights">("edit");
  const [clips, setClips] = useState<Clip[]>(initialClips);
  const projectHydrated = useRef(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [historyView, setHistoryView] = useState({ undo: 0, redo: 0, checkpoints: 0, busy: false });
  const historyRuntime = useRef<EditHistoryRuntime>({
    undo: [], redo: [], checkpoints: [], previous: null, lastChangeAt: 0, applying: false,
  });
  const historyWriteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoCheckpointAt = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [timelineZoom, setTimelineZoom] = useState(42);
  const [playing, setPlaying] = useState(false);
  const [ratio, setRatio] = useState("9:16");
  const [captionText, setCaptionText] = useState("Your story starts here");
  const [slides, setSlides] = useState<Slide[]>([
    { id: "s1", title: "Slide 1 · Hook", note: "Opening frame" },
    { id: "s2", title: "Slide 2 · Story", note: "Show the details" },
    { id: "s3", title: "Slide 3 · CTA", note: "Invite engagement" },
  ]);
  const [selectedSlide, setSelectedSlide] = useState("s1");
  const [ideas, setIdeas] = useState([{ title: "3 things I wish I knew", note: "A fast hook, three cuts and a clear takeaway." }]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState("Camera is off");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [adjustTab, setAdjustTab] = useState<"transform" | "color" | "mask" | "caption" | "audio" | "fx" | "presets" | "decorations" | "motion">("transform");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [secondaryOpen, setSecondaryOpen] = useState(false);
  const [guides, setGuides] = useState(true);
  const [splitPreview, setSplitPreview] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [renderedBlob, setRenderedBlob] = useState<Blob | null>(null);
  const [exportReviewOpen, setExportReviewOpen] = useState(false);
  const [renderedPreviewUrl, setRenderedPreviewUrl] = useState<string | null>(null);
  const [renderedName, setRenderedName] = useState("nexora-edits-render.webm");
  const [stageBounds, setStageBounds] = useState({ width: 0, height: 0 });
  const transitionPreviewRef = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (!renderedBlob) { setRenderedPreviewUrl(null); return; } const url = URL.createObjectURL(renderedBlob); setRenderedPreviewUrl(url); return () => URL.revokeObjectURL(url); }, [renderedBlob]);
  const stageRef = useRef<HTMLDivElement>(null);
  const stageFrameRef = useRef<HTMLDivElement>(null);
  const cropDrag = useRef<{ id: string; edge: string; x: number; y: number; width: number; height: number; cropX: number; cropY: number; cropW: number; cropH: number } | null>(null);
  const captionDrag = useRef<{ id: string; pointerId: number; bounds: DOMRect; offset: { x: number; y: number } } | null>(null);
  const trimDrag = useRef<{ id: string; edge: "start" | "end"; x: number; start: number; duration: number } | null>(null);
  const timelineDrag = useRef<{ id: string; x: number; start: number; duration: number; width: number; timelineDuration: number } | null>(null);
  const timelineSeek = useRef<{ left: number; width: number; duration: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [proxyBusy, setProxyBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [analysisNote, setAnalysisNote] = useState<string | null>(null);
  const [motionVectors, setMotionVectors] = useState<MotionVector[]>([]);
  const [motionAnalyzedAt, setMotionAnalyzedAt] = useState<string | null>(null);
  const runAiTask = useServerFn(aiTask);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<string | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<EditTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templatesReady, setTemplatesReady] = useState(false);
  const templateFileRef = useRef<HTMLInputElement>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    let active = true;
    void readProjectSnapshot<EditTemplate[]>("templates").then((stored) => {
      if (!active || !Array.isArray(stored)) return;
      const valid = stored.filter((item) =>
        item && typeof item.id === "string" && typeof item.name === "string"
        && Array.isArray(item.captionLines) && typeof item.effect === "string",
      );
      setSavedTemplates(valid.slice(0, 24));
    }).catch(() => toast.info("Your personal template vault could not be loaded from this device.")).finally(() => {
      if (active) setTemplatesReady(true);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const updateConnection = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);
  const previewRef = useRef<HTMLVideoElement>(null);
  const comparePreviewRef = useRef<HTMLVideoElement>(null);
  const audioPreview = useRef<Record<string, HTMLAudioElement>>({});
  const cameraRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const cameraRecorder = useRef<MediaRecorder | null>(null);
  const cameraChunks = useRef<Blob[]>([]);
  const assets = useRef<Record<string, string>>({});
  const refreshHistoryView = (busy = false) => {
    const history = historyRuntime.current;
    setHistoryView({
      undo: history.undo.length,
      redo: history.redo.length,
      checkpoints: history.checkpoints.length,
      busy,
    });
  };
  const scheduleHistoryPersistence = () => {
    if (historyWriteTimer.current !== null) clearTimeout(historyWriteTimer.current);
    historyWriteTimer.current = setTimeout(() => {
      historyWriteTimer.current = null;
      const history = historyRuntime.current;
      const payload: EditHistoryStore = {
        version: 1,
        undo: history.undo.slice(-MAX_EDIT_UNDO),
        redo: history.redo.slice(-MAX_EDIT_UNDO),
        checkpoints: history.checkpoints.slice(-MAX_EDIT_CHECKPOINTS),
      };
      void queueProjectSnapshot(payload, EDIT_HISTORY_KEY).then(async () => {
        const retainedAssetKeys = new Set<string>();
        const retainSnapshotAssets = (snapshot: EditProjectSnapshot | null | undefined) => {
          for (const clip of snapshot?.clips ?? []) { if (clip.assetKey) retainedAssetKeys.add(clip.assetKey); if (clip.previewAssetKey) retainedAssetKeys.add(clip.previewAssetKey); }
        };
        retainSnapshotAssets(history.previous);
        history.undo.forEach(retainSnapshotAssets);
        history.redo.forEach(retainSnapshotAssets);
        history.checkpoints.forEach((checkpoint) => retainSnapshotAssets(checkpoint.snapshot));
        const db = await mediaDb();
        try {
          await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction("assets", "readwrite");
            const store = transaction.objectStore("assets");
            const request = store.getAllKeys();
            request.onsuccess = () => {
              for (const key of request.result) {
                if (typeof key === "string" && !retainedAssetKeys.has(key)) store.delete(key);
              }
            };
            request.onerror = () => reject(request.error);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error ?? new Error("Media cleanup transaction aborted."));
          });
        } finally {
          db.close();
        }
      }).catch(() => {
        toast.info("Undo history or media cleanup could not be refreshed. Your current draft remains saved.");
      });
    }, 240);
  };
  const selected = clips.find((clip) => clip.id === selectedId) ?? null;
  const DURATION = getEditorTimelineDuration(clips, 1);
  const timelineDurationRef = useRef(DURATION);
  timelineDurationRef.current = DURATION;
  const photoOnly = clips.some((clip) => clip.track === "video" && clip.assetKind === "image" && clip.assetUrl) && !clips.some((clip) => clip.track === "video" && clip.assetKind === "video" && clip.assetUrl);
  const videoClips = useMemo(() => clips.filter((clip) => clip.track === "video" && clip.assetUrl), [clips]);
  const activeVideo = useMemo(() => [...videoClips].sort((a, b) => b.start - a.start).find((clip) => playhead >= clip.start && playhead < clip.start + clip.duration), [videoClips, playhead]);
  const transitionPair = useMemo(() => getVideoTransitionPair(videoClips, playhead), [videoClips, playhead]);
  const previewVideo = transitionPair?.outgoing ?? activeVideo;
  const previewIncoming = transitionPair?.incoming;
  const transitionProgress = transitionPair?.progress ?? 0;
  const transitionOverlayClipPath = transitionPair?.kind === "wipe"
    ? `inset(0 ${100 - transitionProgress * 100}% 0 0)`
    : undefined;
  const transitionOverlayTransform = transitionPair?.kind === "slide"
    ? `translateX(${(1 - transitionProgress) * 100}%)`
    : transitionPair?.kind === "zoom"
      ? `scale(${1.16 - transitionProgress * .16})`
      : undefined;
  const transitionOverlayFilter = transitionPair?.kind === "blur"
    ? `blur(${(1 - transitionProgress) * 12}px)`
    : undefined;
  const activeCaption = clips.find((clip) => clip.track === "caption" && playhead >= clip.start && playhead <= clip.start + clip.duration);
  const activeAdjustment = clips.find((clip) => clip.track === "adjustment" && playhead >= clip.start && playhead < clip.start + clip.duration);
  const previewProgress = previewVideo ? Math.max(0, Math.min(1, (playhead - previewVideo.start) / Math.max(0.25, previewVideo.duration))) : 0;
  const previewMotionScale = previewVideo?.motion === "zoom-in" ? 1 + previewProgress * 0.35 : previewVideo?.motion === "zoom-out" ? 1.35 - previewProgress * 0.35 : 1;
  const previewKeyframedScale = previewVideo?.keyframes?.some(key => key.property === "scale") ? interpolateKeyframes(previewVideo.keyframes.filter(key => key.property === "scale"), Math.max(0, playhead - previewVideo.start)) : (previewVideo?.scale ?? 1);
  const previewKeyframedRotation = previewVideo?.keyframes?.some(key => key.property === "rotation") ? interpolateKeyframes(previewVideo.keyframes.filter(key => key.property === "rotation"), Math.max(0, playhead - previewVideo.start)) : (previewVideo?.rotation ?? 0);
  const previewEffect = getClipFilter({ effect: previewVideo?.effect, effects: previewVideo?.effects, brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 });
  const previewIncomingEffect = previewIncoming ? getClipFilter({ effect: previewIncoming.effect, effects: previewIncoming.effects, brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 }) : "none";
  const previewIncomingOpacity = transitionPair && (transitionPair.kind === "wipe" || transitionPair.kind === "slide" || transitionPair.kind === "zoom") ? 1 : transitionProgress;
  const previewMask = previewVideo?.mask === "circle" ? "circle(48%)" : previewVideo?.mask === "diamond" ? "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" : previewVideo?.mask === "rounded" ? "inset(4% round 18px)" : previewVideo?.mask === "oval" ? "ellipse(48% 38% at 50% 50%)" : previewVideo?.mask === "star" ? "polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 94%,50% 72%,21% 94%,32% 57%,2% 35%,39% 35%)" : previewVideo?.mask === "heart" ? "polygon(50% 92%,12% 56%,3% 35%,8% 15%,25% 5%,50% 25%,75% 5%,92% 15%,97% 35%,88% 56%)" : "none";

  useEffect(() => {
    void (async () => {
    try {
      type StoredEditsSnapshot = { clips?: Clip[]; ratio?: string; slides?: Slide[]; ideas?: typeof ideas; version?: number; savedAt?: string };
      const savedInDatabase = await readProjectSnapshot<StoredEditsSnapshot>().catch(() => undefined);
      let raw: string | null = null;
      try { raw = localStorage.getItem(STORE); } catch { /* IndexedDB recovery remains available without localStorage. */ }
      let localSnapshot: StoredEditsSnapshot | undefined;
      try {
        localSnapshot = raw ? JSON.parse(raw) as StoredEditsSnapshot : undefined;
      } catch {
        try { localStorage.removeItem(STORE); } catch { /* A corrupt fallback must not block IndexedDB recovery. */ }
      }
      const databaseTimestamp = Date.parse(savedInDatabase?.savedAt ?? "") || 0;
      const localTimestamp = Date.parse(localSnapshot?.savedAt ?? "") || 0;
      const useLocalFallback = Boolean(localSnapshot && localTimestamp > databaseTimestamp);
      const parsed = useLocalFallback ? localSnapshot : savedInDatabase ?? localSnapshot;
      if (parsed) {
        if (parsed === localSnapshot) void queueProjectSnapshot(parsed).catch(() => undefined);
        if (Array.isArray(parsed.clips)) {
          const normalized = normalizeProjectDocument({ ...parsed, clips: parsed.clips } as any);
          const restored = await Promise.all((normalized.clips as Clip[]).map(async (clip) => {
            if (!clip.assetKey) return { ...clip, assetUrl: undefined };
            try { const blob = await readMedia(clip.assetKey); if (!blob) return { ...clip, assetUrl: undefined };
              const url = URL.createObjectURL(blob); assets.current[clip.id] = url;
              let previewAssetUrl: string | undefined;
              if (clip.previewAssetKey) { const proxy = await readMedia(clip.previewAssetKey); if (proxy) { previewAssetUrl = URL.createObjectURL(proxy); assets.current[`proxy:${clip.id}`] = previewAssetUrl; } }
              return { ...clip, assetUrl: url, previewAssetUrl };
            } catch { return { ...clip, assetUrl: undefined }; }
          }));
          setClips(restored);
        }
        if (parsed.ratio) setRatio(parsed.ratio);
        if (parsed.slides) setSlides(parsed.slides);
        if (parsed.ideas) setIdeas(parsed.ideas);
      }
    } catch { /* keep a clean starter project */ }
    finally {
      try {
        const storedHistory = await readProjectSnapshot<EditHistoryStore>(EDIT_HISTORY_KEY);
        if (storedHistory?.version === 1) {
          historyRuntime.current.undo = Array.isArray(storedHistory.undo) ? storedHistory.undo.slice(-MAX_EDIT_UNDO) : [];
          historyRuntime.current.redo = Array.isArray(storedHistory.redo) ? storedHistory.redo.slice(-MAX_EDIT_UNDO) : [];
          historyRuntime.current.checkpoints = Array.isArray(storedHistory.checkpoints) ? storedHistory.checkpoints.slice(-MAX_EDIT_CHECKPOINTS) : [];
          const newestCheckpoint = historyRuntime.current.checkpoints.at(-1);
          lastAutoCheckpointAt.current = newestCheckpoint ? Date.parse(newestCheckpoint.createdAt) || Date.now() : Date.now();
        }
      } catch { /* an empty history store is a valid first-run state */ }
      projectHydrated.current = true;
      setHistoryReady(true);
      refreshHistoryView();
    }
    })();
  }, []);

  useEffect(() => {
    if (!projectHydrated.current) return;
    const timer = window.setTimeout(() => {
      const snapshot = {
        version: 3, frameRate: 30, clips: clips.map(({ assetUrl: _url, ...clip }) => clip),
        ratio, slides, ideas, savedAt: new Date().toISOString(),
      };
      let localFallbackSaved = false;
      try {
        localStorage.setItem(STORE, JSON.stringify(snapshot));
        localFallbackSaved = true;
      } catch { /* IndexedDB remains the primary project store. */ }
      void queueProjectSnapshot(snapshot).then(() => {
        setSavedAt(new Date().toLocaleTimeString());
      }).catch(() => {
        if (!localFallbackSaved) toast.error("Project autosave failed. Export a backup before leaving this editor.");
        else toast.info("Draft saved to browser fallback storage; IndexedDB could not be updated.");
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [clips, ratio, slides, ideas]);

  useEffect(() => {
    if (!projectHydrated.current || !historyReady) return;
    const snapshot = createEditProjectSnapshot(clips, ratio, slides, ideas);
    const history = historyRuntime.current;
    if (!history.previous) {
      history.previous = snapshot;
      return;
    }
    const changed = editSnapshotSignature(history.previous) !== editSnapshotSignature(snapshot);
    if (!changed) {
      if (history.applying) {
        history.applying = false;
        history.previous = snapshot;
        refreshHistoryView();
        scheduleHistoryPersistence();
      }
      return;
    }
    const now = Date.now();
    if (history.applying) {
      history.applying = false;
    } else {
      if (now - history.lastChangeAt > 650) {
        history.undo = [...history.undo, history.previous].slice(-MAX_EDIT_UNDO);
        history.redo = [];
      }
      if (!lastAutoCheckpointAt.current || now - lastAutoCheckpointAt.current >= 60_000) {
        history.checkpoints = [...history.checkpoints, {
          id: uid(),
          label: "Auto recovery",
          createdAt: new Date(now).toISOString(),
          snapshot: history.previous,
        }].slice(-MAX_EDIT_CHECKPOINTS);
        lastAutoCheckpointAt.current = now;
      }
    }
    history.previous = snapshot;
    history.lastChangeAt = now;
    refreshHistoryView();
    scheduleHistoryPersistence();
  }, [clips, ratio, slides, ideas, historyReady]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setStageBounds({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const applyMove = (event: PointerEvent) => {
      const crop = cropDrag.current;
      if (crop) {
        const dx = (event.clientX - crop.x) / Math.max(1, crop.width);
        const dy = (event.clientY - crop.y) / Math.max(1, crop.height);
        const minSize = 0.08;
        let x = crop.cropX, y = crop.cropY, w = crop.cropW, h = crop.cropH;
        if (crop.edge !== "move") {
          if (crop.edge.includes("w")) { const next = Math.max(0, Math.min(x + w - minSize, x + dx)); w += x - next; x = next; }
          if (crop.edge.includes("e")) w = Math.max(minSize, Math.min(1 - x, w + dx));
          if (crop.edge.includes("n")) { const next = Math.max(0, Math.min(y + h - minSize, y + dy)); h += y - next; y = next; }
          if (crop.edge.includes("s")) h = Math.max(minSize, Math.min(1 - y, h + dy));
        } else { x = Math.max(0, Math.min(1 - w, crop.cropX + dx)); y = Math.max(0, Math.min(1 - h, crop.cropY + dy)); }
        setClips((current) => current.map((clip) => clip.id === crop.id ? { ...clip, cropX: x, cropY: y, cropW: w, cropH: h } : clip));
        return;
      }
      const movingClip = timelineDrag.current;
      if (movingClip) {
        const delta = (event.clientX - movingClip.x) / Math.max(1, movingClip.width) * movingClip.timelineDuration;
        setClips((current) => current.map((clip) => clip.id === movingClip.id ? { ...clip, start: Math.max(0, Math.min(movingClip.timelineDuration - clip.duration, movingClip.start + delta)) } : clip));
        return;
      }
      const seeking = timelineSeek.current;
      if (seeking) { const fraction = Math.max(0, Math.min(1, (event.clientX - seeking.left) / Math.max(1, seeking.width))); setPlayhead(fraction * seeking.duration); return; }
      const drag = trimDrag.current; if (!drag) return;
      const delta = (event.clientX - drag.x) / 560 * timelineDurationRef.current;
      setClips((current) => current.map((clip) => {
        if (clip.id !== drag.id) return clip;
        if (drag.edge === "start") { const start = Math.max(0, Math.min(drag.start + drag.duration - 0.25, drag.start + delta)); return { ...clip, start, duration: drag.start + drag.duration - start }; }
        return { ...clip, duration: Math.max(0.25, Math.min(timelineDurationRef.current - drag.start, drag.duration + delta)) };
      }));
    };
    let pendingEvent: PointerEvent | null = null;
    let frame = 0;
    const move = (event: PointerEvent) => {
      pendingEvent = event;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const latest = pendingEvent;
        pendingEvent = null;
        if (latest) applyMove(latest);
      });
    };
    const flush = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      const latest = pendingEvent;
      pendingEvent = null;
      if (latest) applyMove(latest);
    };
    const stop = () => {
      flush();
      trimDrag.current = null;
      cropDrag.current = null;
      timelineDrag.current = null;
      timelineSeek.current = null;
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const startedAt = performance.now();
    const startTime = playhead;
    const lastFrame = clampPlayhead(DURATION, DURATION, 30);
    const tick = (now: number) => {
      const next = clampPlayhead(startTime + (now - startedAt) / 1000, DURATION, 30);
      setPlayhead(next);
      if (next >= lastFrame) { setPlaying(false); return; }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, DURATION]);

  useEffect(() => {
    if (playhead > DURATION) { setPlayhead(DURATION); return; }
    if (playing && playhead >= DURATION) setPlaying(false);
  }, [playing, playhead, DURATION]);

  useEffect(() => {
    if (selected?.track === "video") setMotionVectors(selected.motionVectors ?? []);
    else if (selected?.track === "motion") {
      const source = clips.find(clip => clip.id === selected.sourceClipId);
      setMotionVectors(source?.motionVectors ?? []);
    }
  }, [selectedId, clips, selected]);

  useEffect(() => {
    const video = previewRef.current;
    if (!video || !previewVideo?.assetUrl) return;
    const localTime = Math.max(0, Math.min(previewVideo.duration, playhead - previewVideo.start));
    if (Number.isFinite(video.duration) && Math.abs(video.currentTime - localTime) > 0.45) {
      try { video.currentTime = Math.min(localTime, video.duration || localTime); } catch { /* metadata not ready */ }
    }
    if (playing) void video.play().catch(() => setPlaying(false));
    else video.pause();
  }, [previewVideo, playhead, playing]);

  useEffect(() => {
    const video = transitionPreviewRef.current;
    if (!video || !transitionPair || !previewIncoming?.assetUrl || previewIncoming.assetKind !== "video") {
      video?.pause();
      return;
    }
    const localTime = Math.max(0, Math.min(previewIncoming.duration, playhead - previewIncoming.start));
    if (Number.isFinite(video.duration) && Math.abs(video.currentTime - localTime) > 0.45) {
      try { video.currentTime = Math.min(localTime, video.duration || localTime); } catch { /* metadata not ready */ }
    }
    if (playing) void video.play().catch(() => undefined);
    else video.pause();
  }, [transitionPair, previewIncoming, playhead, playing]);

  useEffect(() => {
    const audioClips = clips.filter((clip) => clip.track === "audio" && clip.assetUrl);
    const hasSoloAudio = audioClips.some((clip) => clip.solo);
    const activeIds = new Set(audioClips.map((clip) => clip.id));
    for (const [id, audio] of Object.entries(audioPreview.current)) {
      if (!activeIds.has(id)) { audio.pause(); audio.removeAttribute("src"); delete audioPreview.current[id]; }
    }
    for (const clip of audioClips) {
      let audio = audioPreview.current[clip.id];
      if (!audio) {
        audio = new Audio(clip.assetUrl!);
        audio.preload = "auto";
        audioPreview.current[clip.id] = audio;
      } else if (audio.src !== clip.assetUrl) {
        audio.src = clip.assetUrl!;
      }
      const localTime = Math.max(0, playhead - clip.start);
      const isActive = playing && !clip.muted && (!hasSoloAudio || clip.solo) && playhead >= clip.start && playhead < clip.start + clip.duration;
      if (isActive) {
        if (Math.abs(audio.currentTime - localTime) > 0.45) {
          try { audio.currentTime = localTime; } catch { /* wait for audio metadata */ }
        }
        const volumeKeys = (clip.keyframes ?? []).filter((key) => key.property === "volume");
        const baseVolume = Math.max(0, Math.min(1, volumeKeys.length ? interpolateKeyframes(volumeKeys, localTime) : (clip.volume ?? 0.85)));
        const fadeIn = clip.fadeIn ?? 0;
        const fadeOut = clip.fadeOut ?? 0;
        const fadeInGain = fadeIn > 0 ? Math.min(1, localTime / fadeIn) : 1;
        const fadeOutGain = fadeOut > 0 ? Math.min(1, Math.max(0, (clip.duration - localTime) / fadeOut)) : 1;
        audio.volume = baseVolume * fadeInGain * fadeOutGain;
        if (audio.paused) void audio.play().then(() => { delete audio.dataset.playBlocked; }).catch(() => {
          if (audio.dataset.playBlocked !== "1") {
            audio.dataset.playBlocked = "1";
            toast.info("Tap Play once more to enable audio preview.");
          }
        });
      } else {
        audio.pause();
      }
    }
  }, [clips, playhead, playing]);

  useEffect(() => {
    const compare = comparePreviewRef.current;
    const primary = previewRef.current;
    if (!splitPreview || !compare || !primary) return;
    const localTime = Math.max(0, playhead - (activeVideo?.start ?? 0));
    try { if (Math.abs(compare.currentTime - localTime) > 0.08) compare.currentTime = localTime; } catch { /* wait for metadata */ }
    if (playing) void compare.play().catch(() => undefined);
    else compare.pause();
    return () => compare.pause();
  }, [activeVideo, playhead, playing, splitPreview]);

  useEffect(() => {
    if (cameraRef.current && cameraStream) cameraRef.current.srcObject = cameraStream;
  }, [cameraStream, tab]);

  useEffect(() => () => {
    Object.values(audioPreview.current).forEach((audio) => { audio.pause(); audio.removeAttribute("src"); });
    audioPreview.current = {};
  }, []);

  useEffect(() => () => {
    Object.values(assets.current).forEach((url) => URL.revokeObjectURL(url));
    cameraStream?.getTracks().forEach((track) => track.stop());
  }, [cameraStream]);

  const persist = (nextClips = clips) => {
    const snapshot = {
      version: 3, frameRate: 30,
      clips: nextClips.map(({ assetUrl: _url, previewAssetUrl: _previewUrl, ...clip }) => clip),
      ratio, slides, ideas, savedAt: new Date().toISOString(),
    };
    let localFallbackSaved = false;
    try {
      localStorage.setItem(STORE, JSON.stringify(snapshot));
      localFallbackSaved = true;
    } catch { /* IndexedDB is the primary project store. */ }
    void queueProjectSnapshot(snapshot).then(() => {
      setSavedAt(new Date().toLocaleTimeString());
    }).catch(() => {
      if (!localFallbackSaved) toast.error("Could not save this draft. Export a project backup before leaving.");
      else toast.info("Draft saved using browser fallback storage; IndexedDB could not be updated.");
    });
  };

  const persistHistoryTargetAsActiveProject = (snapshot: EditProjectSnapshot) => {
    const activeSnapshot = {
      version: 3,
      frameRate: 30,
      clips: snapshot.clips,
      ratio: snapshot.ratio,
      slides: snapshot.slides,
      ideas: snapshot.ideas,
      savedAt: new Date().toISOString(),
    };
    try { localStorage.setItem(STORE, JSON.stringify(activeSnapshot)); } catch { /* IndexedDB is the primary local store. */ }
    void queueProjectSnapshot(activeSnapshot).then(() => setSavedAt(new Date().toLocaleTimeString())).catch(() => {
      toast.error("Restored edit could not be written to local recovery storage.");
    });
  };

  const restoreHistorySnapshot = async (snapshot: EditProjectSnapshot) => {
    const restoredClips = await Promise.all(snapshot.clips.map(async (clip) => {
      let previewAssetUrl = assets.current["proxy:" + clip.id];
      if (!previewAssetUrl && clip.previewAssetKey) {
        const proxy = await readMedia(clip.previewAssetKey).catch(() => undefined);
        if (proxy) { previewAssetUrl = URL.createObjectURL(proxy); assets.current["proxy:" + clip.id] = previewAssetUrl; }
      }
      const existingUrl = assets.current[clip.id];
      if (existingUrl) return { ...clip, assetUrl: existingUrl, previewAssetUrl };
      if (!clip.assetKey) return { ...clip, assetUrl: undefined, previewAssetUrl };
      try {
        const blob = await readMedia(clip.assetKey);
        if (!blob) return { ...clip, assetUrl: undefined, previewAssetUrl };
        const url = URL.createObjectURL(blob);
        assets.current[clip.id] = url;
        return { ...clip, assetUrl: url, previewAssetUrl };
      } catch {
        return { ...clip, assetUrl: undefined, previewAssetUrl };
      }
    }));
    const firstVideo = restoredClips.find((clip) => clip.track === "video");
    setPlaying(false);
    setClips(restoredClips);
    setRatio(snapshot.ratio);
    setSlides(snapshot.slides.map((slide) => ({ ...slide })));
    setIdeas(snapshot.ideas.map((idea) => ({ ...idea })));
    setSelectedId(firstVideo?.id ?? restoredClips[0]?.id ?? null);
    setPlayhead(firstVideo?.start ?? 0);
    setCropMode(false);
    setInspectorOpen(false);
    persistHistoryTargetAsActiveProject(snapshot);
  };

  const undoEdit = async () => {
    const history = historyRuntime.current;
    if (history.applying || historyView.busy || !history.undo.length) return;
    const target = history.undo[history.undo.length - 1];
    const current = createEditProjectSnapshot(clips, ratio, slides, ideas);
    history.undo = history.undo.slice(0, -1);
    history.redo = [...history.redo, current].slice(-MAX_EDIT_UNDO);
    history.previous = current;
    history.applying = true;
    history.lastChangeAt = Date.now();
    refreshHistoryView(true);
    scheduleHistoryPersistence();
    try { await restoreHistorySnapshot(target); }
    catch { history.applying = false; toast.error("Undo could not restore this edit."); }
    finally { refreshHistoryView(false); }
  };

  const redoEdit = async () => {
    const history = historyRuntime.current;
    if (history.applying || historyView.busy || !history.redo.length) return;
    const target = history.redo[history.redo.length - 1];
    const current = createEditProjectSnapshot(clips, ratio, slides, ideas);
    history.redo = history.redo.slice(0, -1);
    history.undo = [...history.undo, current].slice(-MAX_EDIT_UNDO);
    history.previous = current;
    history.applying = true;
    history.lastChangeAt = Date.now();
    refreshHistoryView(true);
    scheduleHistoryPersistence();
    try { await restoreHistorySnapshot(target); }
    catch { history.applying = false; toast.error("Redo could not restore this edit."); }
    finally { refreshHistoryView(false); }
  };

  const createRecoveryCheckpoint = (label = "Manual checkpoint") => {
    if (!historyReady || !projectHydrated.current) return;
    const history = historyRuntime.current;
    const snapshot = createEditProjectSnapshot(clips, ratio, slides, ideas);
    history.checkpoints = [...history.checkpoints, {
      id: uid(),
      label,
      createdAt: new Date().toISOString(),
      snapshot,
    }].slice(-MAX_EDIT_CHECKPOINTS);
    lastAutoCheckpointAt.current = Date.now();
    refreshHistoryView();
    scheduleHistoryPersistence();
    toast.success("Recovery checkpoint saved on this device.");
  };

  const restoreLatestCheckpoint = async () => {
    const history = historyRuntime.current;
    const checkpoint = history.checkpoints[history.checkpoints.length - 1];
    if (!checkpoint || history.applying || historyView.busy) return;
    const current = createEditProjectSnapshot(clips, ratio, slides, ideas);
    history.undo = [...history.undo, current].slice(-MAX_EDIT_UNDO);
    history.redo = [];
    history.previous = current;
    history.applying = true;
    history.lastChangeAt = Date.now();
    refreshHistoryView(true);
    scheduleHistoryPersistence();
    try {
      await restoreHistorySnapshot(checkpoint.snapshot);
      toast.success("Recovered checkpoint: " + checkpoint.label);
    } catch {
      history.applying = false;
      toast.error("The recovery checkpoint could not be restored.");
    } finally { refreshHistoryView(false); }
  };

  useEffect(() => {
    const onHistoryShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) void redoEdit();
        else void undoEdit();
      } else if (key === "y") {
        event.preventDefault();
        void redoEdit();
      }
    };
    window.addEventListener("keydown", onHistoryShortcut);
    return () => window.removeEventListener("keydown", onHistoryShortcut);
  }, [undoEdit, redoEdit]);

  const syncCloudProject = async () => {
    if (cloudBusy) return;
    setCloudBusy(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in to NEXORA to sync this project privately.");
      const projectId = localStorage.getItem(CLOUD_PROJECT_KEY) || uid();
      localStorage.setItem(CLOUD_PROJECT_KEY, projectId);
      const assetPaths: Record<string, string> = {};
      for (const clip of clips) {
        if (!clip.assetKey) continue;
        const blob = await readMedia(clip.assetKey);
        if (!blob) continue;
        const extension = blob.type.includes("webm") ? "webm" : blob.type.includes("png") ? "png" : blob.type.includes("jpeg") ? "jpg" : blob.type.includes("mp4") ? "mp4" : blob.type.includes("wav") ? "wav" : "bin";
        const path = `${authData.user.id}/edits/${projectId}/${clip.assetKey}.${extension}`;
        await uploadAccountStorageFile("creator-drafts", path, blob, { contentType: blob.type || "application/octet-stream", upsert: true });
        assetPaths[clip.assetKey] = path;
      }
      const cleanClips = clips.map(({ assetUrl: _assetUrl, ...clip }) => clip);
      const projectData = { version: 1, ratio, clips: cleanClips, slides, ideas, assetPaths, savedAt: new Date().toISOString() };
      const { error } = await (supabase as any).from("edits_projects").upsert({
        id: projectId, user_id: authData.user.id, project_data: projectData, media_paths: Object.values(assetPaths), updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (error) throw new Error(error.message || "Cloud project save failed.");
      setCloudStatus("Synced privately");
      toast.success("Project and source media synced to your NEXORA account.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Cloud sync failed.";
      setCloudStatus("Sync needs attention");
      toast.error(message);
    } finally { setCloudBusy(false); }
  };
  const restoreCloudProject = async () => {
    if (cloudBusy) return;
    setCloudBusy(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in to NEXORA to restore a cloud project.");
      const { data, error } = await (supabase as any).from("edits_projects")
        .select("id,project_data,updated_at").eq("user_id", authData.user.id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(error.message || "Could not load cloud projects.");
      if (!data?.project_data) throw new Error("No cloud-saved Edits project was found for this account.");
      const project = data.project_data as { clips?: Clip[]; ratio?: string; slides?: Slide[]; ideas?: typeof ideas; assetPaths?: Record<string, string> };
      const restored = await Promise.all((project.clips ?? []).map(async (clip) => {
        const path = clip.assetKey ? project.assetPaths?.[clip.assetKey] : undefined;
        if (!clip.assetKey || !path) return { ...clip, assetUrl: undefined };
        const { data: blob, error: downloadError } = await (supabase as any).storage.from("creator-drafts").download(path);
        if (downloadError || !blob) return { ...clip, assetUrl: undefined };
        await storeMedia(clip.assetKey, blob);
        const assetUrl = URL.createObjectURL(blob);
        assets.current[clip.id] = assetUrl;
        return { ...clip, assetUrl };
      }));
      setClips(restored);
      if (project.ratio) setRatio(project.ratio);
      if (project.slides) setSlides(project.slides);
      if (project.ideas) setIdeas(project.ideas);
      try { localStorage.setItem(CLOUD_PROJECT_KEY, data.id); } catch { /* The private cloud project still restores to IndexedDB. */ }
      const restoredSnapshot = { version: 3, frameRate: 30, clips: restored.map(({ assetUrl: _url, ...clip }) => clip), ratio: project.ratio ?? ratio, slides: project.slides ?? slides, ideas: project.ideas ?? ideas, savedAt: data.updated_at };
      try { localStorage.setItem(STORE, JSON.stringify(restoredSnapshot)); } catch { /* IndexedDB is the primary recovery store. */ }
      void queueProjectSnapshot(restoredSnapshot).catch(() => toast.info("Cloud project restored, but the local recovery snapshot could not be written."));
      setCloudStatus("Restored from cloud");
      toast.success("Cloud project restored with its available source media.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cloud restore failed.");
    } finally { setCloudBusy(false); }
  };
  const updateClip = (id: string, patch: Partial<Clip>) => setClips((current) => current.map((clip) => clip.id === id ? { ...clip, ...patch } : clip));
  const applyTransitionToAllCuts = () => {
    const ordered = clips.filter((clip) => clip.track === "video" && clip.assetUrl).sort((a, b) => a.start - b.start);
    if (ordered.length < 2) {
      toast.info("Add at least two video or photo clips to create transitions.");
      return;
    }
    const outgoingIds = new Set(ordered.slice(0, -1).map((clip) => clip.id));
    const kind = selected?.track === "video" ? (selected.transition ?? "none") : "fade";
    const duration = selected?.track === "video" ? (selected.transitionDuration ?? 0.45) : 0.45;
    const next = clips.map((clip) => outgoingIds.has(clip.id)
      ? { ...clip, transition: kind, transitionDuration: duration }
      : clip);
    setClips(next);
    persist(next);
    toast.success(kind === "none" ? "Transitions cleared from all cuts." : `${kind} transition applied to ${ordered.length - 1} cuts.`);
  };
  const applyEditTemplate = (template: EditTemplate) => {
    const media = clips.filter((clip) => clip.track === "video" && clip.assetUrl);
    if (!media.length) {
      toast.error("Import at least one photo or video before applying a template.");
      return;
    }
    const nextMedia = media.map((clip) => ({
      ...clip,
      effect: template.effect,
      brightness: template.brightness,
      contrast: template.contrast,
      saturation: template.saturation,
      temperature: template.temperature,
      tint: template.tint,
      motion: template.motion,
      transition: template.transition,
      transitionDuration: template.transitionDuration ?? clip.transitionDuration ?? 0.45,
      frame: template.frame,
      scale: template.scale,
      rotation: template.rotation ?? clip.rotation,
      mask: template.mask ?? clip.mask,
      fit: template.fit ?? clip.fit,
      keyframes: template.custom ? (template.keyframes ?? []) : (template.keyframes ?? clip.keyframes),
      effects: template.effectLayers
        ? template.effectLayers.map((layer) => ({ ...layer, id: uid(), enabled: true }))
        : template.effectLayer ? [{
            id: uid(),
            kind: template.effectLayer,
            name: template.effectLayer.replace("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
            enabled: true,
            opacity: .72,
            intensity: .9,
          }] : [],
    }));
    const mediaById = new Map(nextMedia.map((clip) => [clip.id, clip]));
    const captions: Clip[] = media.map((clip, index) => {
      const text = template.captionLines[Math.min(index, template.captionLines.length - 1)];
      const start = clip.start + Math.min(.2, Math.max(0, clip.duration * .04));
      return {
        id: uid(), templateId: template.id, track: "caption",
        title: template.name + " · " + text, text, start,
        duration: Math.max(.25, Math.min(3.6, clip.duration - Math.max(0, start - clip.start))),
        captionSize: template.captionSize, captionColor: template.captionColor,
        captionPosition: template.captionPosition, captionBackground: template.captionBackground,
      };
    });
    const next = clips.filter((clip) => !clip.templateId).map((clip) => mediaById.get(clip.id) ?? clip).concat(captions);
    setClips(next);
    setSelectedId(media[0].id);
    setPlayhead(media[0].start);
    setInspectorOpen(false);
    setTab("edit");
    persist(next);
    toast.success(template.name + " applied. Your original media stays editable on the timeline.");
  };

  const saveCurrentTemplate = async () => {
    if (!templatesReady) {
      toast.info("Your personal template vault is still loading.");
      return;
    }
    const source = selected?.track === "video" && selected.assetUrl
      ? selected
      : activeVideo ?? clips.find((clip) => clip.track === "video" && clip.assetUrl);
    if (!source) {
      toast.error("Import and select a photo or video before saving a personal template.");
      return;
    }
    if (templateBusy) return;
    const name = templateName.trim().slice(0, 36) || (source.title.replace(/\.[^.]+$/, "").slice(0, 24) + " Look");
    const caption = clips.find((clip) =>
      clip.track === "caption" && clip.start < source.start + source.duration
      && clip.start + clip.duration > source.start && clip.text?.trim(),
    );
    const template: EditTemplate = {
      id: "custom-" + uid(),
      name,
      category: "MY VAULT",
      description: "Your saved look · " + source.title.slice(0, 34),
      gradient: "linear-gradient(135deg,#111827,#6d28d9 52%,#0891b2)",
      effect: source.effect ?? "none",
      brightness: source.brightness ?? 1,
      contrast: source.contrast ?? 1,
      saturation: source.saturation ?? 1,
      temperature: source.temperature ?? 0,
      tint: source.tint ?? 0,
      motion: source.motion ?? "none",
      transition: source.transition ?? "none",
      transitionDuration: source.transitionDuration ?? 0.45,
      frame: source.frame ?? "none",
      scale: source.scale ?? 1,
      rotation: source.rotation ?? 0,
      mask: source.mask ?? "none",
      fit: source.fit ?? "cover",
      keyframes: source.keyframes ? source.keyframes.map((frame) => ({ ...frame })) : undefined,
      captionLines: [caption?.text?.trim().slice(0, 90) || "YOUR STORY STARTS HERE"],
      captionColor: caption?.captionColor ?? "#ffffff",
      captionSize: caption?.captionSize ?? 42,
      captionPosition: caption?.captionPosition ?? "bottom",
      captionBackground: caption?.captionBackground ?? true,
      effectLayers: (source.effects ?? []).filter((layer) => layer.enabled).map((layer) => ({ ...layer, id: uid() })),
      custom: true,
      createdAt: new Date().toISOString(),
    };
    const next = [template, ...savedTemplates].slice(0, 24);
    setTemplateBusy(true);
    try {
      await queueProjectSnapshot(next, "templates");
      setSavedTemplates(next);
      setTemplateName("");
      toast.success(template.name + " saved to your offline template vault.");
    } catch {
      toast.error("Could not save this template on the device. Your current edit is unchanged.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const deleteSavedTemplate = async (templateId: string) => {
    if (templateBusy || !templatesReady) return;
    const next = savedTemplates.filter((template) => template.id !== templateId);
    setTemplateBusy(true);
    try {
      await queueProjectSnapshot(next, "templates");
      setSavedTemplates(next);
      toast.success("Personal template removed from this device.");
    } catch {
      toast.error("Could not update your offline template vault.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const exportTemplatePack = () => {
    if (!templatesReady || !savedTemplates.length) {
      toast.info("Save a personal look before exporting a template pack.");
      return;
    }
    const payload = {
      app: "NEXORA Edits",
      version: 1,
      exportedAt: new Date().toISOString(),
      templates: savedTemplates.map(({ id: _id, createdAt: _createdAt, ...template }) => ({
        ...template,
        custom: true,
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "nexora-edits-template-pack.json";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success("Personal template pack exported. Original media is not included.");
  };

  const importTemplatePack = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!templatesReady) {
      toast.info("Your personal template vault is still loading.");
      return;
    }
    if (templateBusy) return;
    if (file.size > 512_000) {
      toast.error("Template packs must be smaller than 500 KB.");
      return;
    }

    const clamp = (value: unknown, fallback: number, min: number, max: number) =>
      typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
    const allowed = <T extends string>(value: unknown, choices: readonly T[], fallback: T): T =>
      choices.includes(value as T) ? value as T : fallback;
    const effects = ["none", "mono", "sepia", "blur", "vivid", "glow", "vintage", "cool", "warm", "dream"] as const;
    const motions = ["none", "zoom-in", "zoom-out", "rotate"] as const;
    const transitions = ["none", "fade", "flash", "wipe", "slide", "zoom", "blur"] as const;
    const frames = ["none", "neon", "gold", "film", "polaroid"] as const;
    const masks = ["none", "circle", "diamond", "rounded", "oval", "star", "heart"] as const;
    const fits = ["cover", "contain"] as const;
    const positions = ["top", "center", "bottom"] as const;
    const layerKinds: AuroraEffectLayer["kind"][] = [
      "cinematic", "neon", "holographic", "prism", "glow", "light-leak",
      "chromatic", "film", "vignette", "grain", "vivid", "mono", "sepia", "blur",
    ];
    const normalize = (value: unknown): EditTemplate | null => {
      if (!value || typeof value !== "object") return null;
      const item = value as Record<string, unknown>;
      if (typeof item.name !== "string" || !item.name.trim()
        || !Array.isArray(item.captionLines) || typeof item.effect !== "string") return null;
      const captionLines = item.captionLines.filter((line): line is string => typeof line === "string" && line.trim()).slice(0, 5);
      if (!captionLines.length) return null;
      const effectLayers = Array.isArray(item.effectLayers)
        ? item.effectLayers.slice(0, 12).flatMap((rawLayer) => {
            if (!rawLayer || typeof rawLayer !== "object") return [];
            const layer = rawLayer as Record<string, unknown>;
            if (!layerKinds.includes(layer.kind as AuroraEffectLayer["kind"])) return [];
            const kind = layer.kind as AuroraEffectLayer["kind"];
            return [{
              id: uid(),
              kind,
              name: typeof layer.name === "string" ? layer.name.slice(0, 40) : kind,
              enabled: true,
              opacity: clamp(layer.opacity, 0.8, 0, 1),
              intensity: clamp(layer.intensity, 1, 0, 2),
            }];
          })
        : [];
      const keyframes = Array.isArray(item.keyframes)
        ? item.keyframes.slice(0, 120).flatMap((rawFrame) => {
            if (!rawFrame || typeof rawFrame !== "object") return [];
            const frame = rawFrame as Record<string, unknown>;
            if (frame.property !== "scale" && frame.property !== "rotation") return [];
            if (typeof frame.time !== "number" || !Number.isFinite(frame.time)) return [];
            return [{ property: frame.property, time: clamp(frame.time, 0, 0, 86_400), value: clamp(frame.value, frame.property === "scale" ? 1 : 0, frame.property === "scale" ? 0.1 : -360, frame.property === "scale" ? 5 : 360) }];
          })
        : [];
      const captionColor = typeof item.captionColor === "string" && /^#[0-9a-f]{6}$/i.test(item.captionColor) ? item.captionColor : "#ffffff";
      return {
        id: "imported-" + uid(),
        name: item.name.trim().slice(0, 36),
        category: "IMPORTED",
        description: typeof item.description === "string" ? item.description.slice(0, 90) : "Imported NEXORA Edits look",
        gradient: "linear-gradient(135deg,#111827,#6d28d9 52%,#0891b2)",
        effect: allowed(item.effect, effects, "none"),
        brightness: clamp(item.brightness, 1, 0, 2),
        contrast: clamp(item.contrast, 1, 0, 2),
        saturation: clamp(item.saturation, 1, 0, 2),
        temperature: clamp(item.temperature, 0, -100, 100),
        tint: clamp(item.tint, 0, -100, 100),
        motion: allowed(item.motion, motions, "none"),
        transition: allowed(item.transition, transitions, "none"),
        transitionDuration: clamp(item.transitionDuration, 0.45, 0.16, 1.5),
        frame: allowed(item.frame, frames, "none"),
        scale: clamp(item.scale, 1, 0.1, 5),
        rotation: clamp(item.rotation, 0, -360, 360),
        mask: allowed(item.mask, masks, "none"),
        fit: allowed(item.fit, fits, "cover"),
        keyframes,
        captionLines: captionLines.map((line) => line.slice(0, 90)),
        captionColor,
        captionSize: clamp(item.captionSize, 42, 12, 120),
        captionPosition: allowed(item.captionPosition, positions, "bottom"),
        captionBackground: typeof item.captionBackground === "boolean" ? item.captionBackground : true,
        effectLayers,
        custom: true,
        createdAt: new Date().toISOString(),
      };
    };

    setTemplateBusy(true);
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const pack = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { templates?: unknown[] }).templates)
          ? (parsed as { templates: unknown[] }).templates
          : [];
      const incoming = pack.slice(0, 24).map(normalize).filter((item): item is EditTemplate => item !== null);
      if (!incoming.length) throw new Error("No valid NEXORA Edits templates were found in this file.");
      const seen = new Set<string>();
      const next = [...incoming, ...savedTemplates].filter((template) => {
        const key = template.name.trim().toLocaleLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 24);
      const importedCount = Math.max(0, next.length - savedTemplates.length);
      await queueProjectSnapshot(next, "templates");
      setSavedTemplates(next);
      toast.success(importedCount + " template(s) imported into this device's offline vault.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import this template pack.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const addAuroraEffect = (kind: AuroraEffectLayer["kind"]) => {
    if (!selected || selected.track !== "video") return;
    const name = kind.replace("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
    const layer: AuroraEffectLayer = { id: uid(), kind, name, enabled: true, opacity: 1, intensity: 1 };
    updateClip(selected.id, { effects: [...(selected.effects ?? []), layer] });
  };
  const updateAuroraEffect = (id: string, patch: Partial<AuroraEffectLayer>) => {
    if (!selected) return;
    updateClip(selected.id, { effects: (selected.effects ?? []).map((layer) => layer.id === id ? { ...layer, ...patch } : layer) });
  };
  const moveAuroraEffect = (id: string, direction: -1 | 1) => {
    if (!selected) return;
    const layers = [...(selected.effects ?? [])];
    const index = layers.findIndex((layer) => layer.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= layers.length) return;
    [layers[index], layers[target]] = [layers[target], layers[index]];
    updateClip(selected.id, { effects: layers });
  };
  const addTransformKeyframe = (property: "scale" | "rotation") => {
    if (!selected || selected.track !== "video") return;
    const time = Math.max(0, Math.min(selected.duration, playhead - selected.start));
    const value = property === "scale" ? (selected.scale ?? 1) : (selected.rotation ?? 0);
    const keyframes = [...(selected.keyframes ?? []).filter(key => !(key.property === property && Math.abs(key.time - time) < .04)), { property, time, value }];
    updateClip(selected.id, { keyframes });
    toast.success(property + " keyframe added at " + time.toFixed(2) + "s");
  };
  const addAudioAutomationKeyframe = () => {
    if (!selected || selected.track !== "audio") return;
    const time = Math.max(0, Math.min(selected.duration, playhead - selected.start));
    const keyframes = [...(selected.keyframes ?? []).filter((key) => !(key.property === "volume" && Math.abs(key.time - time) < .04)), { property: "volume" as const, time, value: Math.max(0, Math.min(1, selected.volume ?? .85)) }];
    updateClip(selected.id, { keyframes }); toast.success(`Volume keyframe added at ${time.toFixed(2)}s.`);
  };
  const addTransitionKeyframe = (value: number) => {
    if (!selected || selected.track !== "video") return;
    const time = Math.max(0, Math.min(selected.duration, playhead - selected.start));
    const existing = (selected.keyframes ?? []).filter((key) => key.property === "transitionProgress");
    const defaults = existing.length ? existing : [{ property: "transitionProgress" as const, time: Math.max(0, selected.duration - (selected.transitionDuration ?? .45)), value: 0 }, { property: "transitionProgress" as const, time: selected.duration, value: 1 }];
    const keyframes = [...(selected.keyframes ?? []).filter((key) => key.property !== "transitionProgress"), ...defaults.filter((key) => Math.abs(key.time - time) >= .04), { property: "transitionProgress" as const, time, value }];
    updateClip(selected.id, { keyframes }); toast.success(`Transition ${Math.round(value * 100)}% keyframe added.`);
  };
  const generatePreviewProxy = async () => {
    if (!selected || selected.track !== "video" || selected.assetKind !== "video" || !selected.assetUrl || !selected.assetKey || proxyBusy) return;
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) return toast.error("This browser cannot create local preview proxies.");
    setProxyBusy(true);
    const video = document.createElement("video"); video.src = selected.assetUrl; video.muted = true; video.playsInline = true; video.preload = "auto";
    let stream: MediaStream | null = null;
    try {
      await new Promise<void>((resolve, reject) => { video.onloadedmetadata = () => resolve(); video.onerror = () => reject(new Error("Could not read this source video.")); });
      const width = Math.min(480, video.videoWidth || 480);
      const height = Math.max(1, Math.round(width * (video.videoHeight || 270) / Math.max(1, video.videoWidth || 480)));
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d"); if (!context) throw new Error("Preview proxy canvas is unavailable.");
      stream = canvas.captureStream(15);
      const mime = ["video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error("No supported browser proxy format is available.");
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 550_000 }); const chunks: Blob[] = [];
      const completed = new Promise<Blob>((resolve, reject) => { recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); }; recorder.onstop = () => resolve(new Blob(chunks, { type: mime })); recorder.onerror = () => reject(new Error("Preview proxy recording failed.")); });
      const draw = () => { if (!video.paused && !video.ended) { context.drawImage(video, 0, 0, width, height); requestAnimationFrame(draw); } };
      video.onplay = () => draw(); video.onended = () => { if (recorder.state === "recording") recorder.stop(); };
      recorder.start(500); await video.play(); if (video.ended && recorder.state === "recording") recorder.stop();
      const blob = await completed; if (blob.size < 1024) throw new Error("The preview proxy was empty.");
      const key = `proxy:${selected.assetKey}`; await storeMedia(key, blob); const url = URL.createObjectURL(blob);
      assets.current[`proxy:${selected.id}`] = url; updateClip(selected.id, { previewAssetKey: key, previewAssetUrl: url });
      toast.success("480p preview proxy cached. Original media remains reserved for full-quality export.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not create preview proxy."); }
    finally { video.pause(); video.removeAttribute("src"); stream?.getTracks().forEach((track) => track.stop()); setProxyBusy(false); }
  };
  const beginCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>, caption: Clip) => {
    if (!stageFrameRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = stageFrameRef.current.getBoundingClientRect();
    const anchor = getCaptionAnchor(caption);
    captionDrag.current = {
      id: caption.id,
      pointerId: event.pointerId,
      bounds,
      offset: {
        x: (event.clientX - bounds.left) / Math.max(1, bounds.width) - anchor.x,
        y: (event.clientY - bounds.top) / Math.max(1, bounds.height) - anchor.y,
      },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedId(caption.id);
  };
  const moveCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = captionDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const anchor = getCaptionAnchorFromPointer(event.clientX, event.clientY, drag.bounds, drag.offset);
    updateClip(drag.id, { captionX: anchor.x, captionY: anchor.y });
  };
  const endCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (captionDrag.current?.pointerId === event.pointerId) captionDrag.current = null;
  };
  const beginTimelineDrag = (event: ReactPointerEvent<HTMLButtonElement>, clip: Clip) => {
    event.preventDefault(); event.stopPropagation();
    const lane = event.currentTarget.parentElement;
    const width = lane?.getBoundingClientRect().width ?? 0;
    timelineDrag.current = { id: clip.id, x: event.clientX, start: clip.start, duration: clip.duration, width, timelineDuration: DURATION };
    setSelectedId(clip.id);
  };
  const beginCropDrag = (event: ReactPointerEvent<HTMLButtonElement>, edge: string) => {
    if (!activeVideo) return;
    event.preventDefault(); event.stopPropagation();
    const rect = stageFrameRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clip = activeVideo;
    cropDrag.current = { id: clip.id, edge, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, cropX: clip.cropX ?? 0, cropY: clip.cropY ?? 0, cropW: clip.cropW ?? 1, cropH: clip.cropH ?? 1 };
    setSelectedId(clip.id);
  };
  const openInspector = (nextTab: typeof adjustTab) => {
    const preferredTrack: Track = nextTab === "caption" ? "caption" : nextTab === "audio" ? "audio" : "video";
    const compatible = clips.find((clip) => clip.track === preferredTrack && (clip.assetUrl || clip.track === "caption"));
    const fallback = nextTab === "color" ? clips.find((clip) => clip.track === "adjustment") : undefined;
    setSelectedId(compatible?.id ?? fallback?.id ?? null);
    setAdjustTab(nextTab);
    setInspectorOpen(true);
  };
  const addDecoration = (symbol: string) => {
    const next: Clip = { id: uid(), track: "caption", title: symbol + " sticker", text: symbol, start: playhead, duration: 3, captionSize: 68, captionPosition: "center", captionBackground: false };
    setClips((current) => [...current, next]); setSelectedId(next.id); setAdjustTab("caption"); setInspectorOpen(true);
    toast.success("Sticker added — move its timing on the text track.");
  };
  const runAiAssist = async () => {
    const target = selected?.track === "video" ? selected : clips.find((clip) => clip.track === "video" && clip.assetUrl);
    if (!target) return toast.error("Import or select a video clip before using AI Assist.");
    if (aiBusy) return;
    setAiBusy(true);
    try {
      const timelineBrief = `Create an edit treatment for this NEXORA short video. Aspect ratio: ${ratio}. Selected clip: ${target.title}. Clip duration: ${target.duration.toFixed(2)} seconds. Current effect: ${target.effect ?? "none"}. Current motion: ${target.motion ?? "none"}. Other timeline tracks: ${clips.filter((clip) => clip.id !== target.id).map((clip) => `${clip.track}: ${clip.title} (${clip.duration.toFixed(1)}s)`).join("; ") || "none"}. Return one coherent social-video look and a concise optional on-screen hook.`;
      const response = await runAiTask({ data: { task: "edit", text: timelineBrief } });
      if (response.error) throw new Error(response.error);
      const match = response.text.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("AI returned an edit plan that could not be read. Please try again.");
      const suggestion = JSON.parse(match[0]) as Record<string, unknown>;
      const clamp = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
      const effects = ["none", "mono", "sepia", "blur", "vivid"];
      const motions = ["none", "zoom-in", "zoom-out", "rotate"];
      const masks = ["none", "circle", "diamond", "rounded"];
      updateClip(target.id, {
        effect: effects.includes(String(suggestion.effect)) ? suggestion.effect as Clip["effect"] : "vivid",
        brightness: clamp(suggestion.brightness, 1.04, 0.7, 1.3),
        contrast: clamp(suggestion.contrast, 1.08, 0.7, 1.4),
        saturation: clamp(suggestion.saturation, 1.12, 0.6, 1.5),
        scale: clamp(suggestion.scale, 1.04, 0.9, 1.35),
        rotation: clamp(suggestion.rotation, 0, -8, 8),
        motion: motions.includes(String(suggestion.motion)) ? suggestion.motion as Clip["motion"] : "zoom-in",
        mask: masks.includes(String(suggestion.mask)) ? suggestion.mask as Clip["mask"] : "none",
      });
      if (typeof suggestion.caption === "string" && suggestion.caption.trim()) {
        const caption = suggestion.caption.trim().slice(0, 90);
        setClips((current) => [...current, { id: uid(), track: "caption", title: caption, text: caption, start: target.start, duration: Math.min(4, target.duration) }]);
      }
      toast.success(typeof suggestion.rationale === "string" ? `AI edit applied: ${suggestion.rationale}` : "AI edit treatment applied to the selected clip.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI editing assistant is unavailable.");
    } finally { setAiBusy(false); }
  };
  const importFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    setImporting(true);
    const additions: Clip[] = [];
    let storageFailures = 0;
    try {
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const id = uid();
      assets.current[id] = url;
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : null;
      if (!kind) { URL.revokeObjectURL(url); delete assets.current[id]; continue; }
      let assetKey: string | undefined;
      try {
        await storeMedia(id, file);
        assetKey = id;
      } catch {
        storageFailures += 1;
      }
      additions.push({
        id, assetKey, track: kind === "audio" ? "audio" : "video",
        start: playhead, duration: kind === "image" ? 5 : 8,
        assetUrl: url, assetKind: kind, volume: 0.85, brightness: 1, contrast: 1, saturation: 1, scale: 1, rotation: 0,
      });
      const saveThumbnail = (source: HTMLImageElement | HTMLVideoElement) => {
        try {
          const canvas = document.createElement("canvas"); canvas.width = 144; canvas.height = 81;
          const context = canvas.getContext("2d");
          if (!context) return;
          const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
          const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
          if (!sw || !sh) return;
          const scale = Math.max(canvas.width / sw, canvas.height / sh);
          const width = sw * scale, height = sh * scale;
          context.drawImage(source, (canvas.width-width)/2, (canvas.height-height)/2, width, height);
          updateClip(id, { thumbnail: canvas.toDataURL("image/jpeg", .62) });
        } catch { /* Thumbnail is an optional timeline aid. */ }
      };
      if (kind === "image") {
        const image = new Image();
        image.onload = () => saveThumbnail(image);
        image.src = url;
      }
      if (kind === "audio") {
        void (async () => {
          let context: AudioContext | null = null;
          try {
            context = new AudioContext();
            const decoded = await context.decodeAudioData(await file.arrayBuffer());
            updateClip(id, { duration: decoded.duration, waveform: buildWaveformPeaks(decoded.getChannelData(0), 120) });
          } catch { toast.info("Audio imported. Waveform preview is unavailable for this format."); }
          finally { await context?.close().catch(() => undefined); }
        })();
        const metadataAudio = document.createElement("audio");
        metadataAudio.preload = "metadata";
        metadataAudio.onloadedmetadata = () => {
          if (Number.isFinite(metadataAudio.duration) && metadataAudio.duration > 0) updateClip(id, { duration: metadataAudio.duration });
          metadataAudio.removeAttribute("src"); metadataAudio.load();
        };
        metadataAudio.src = url;
      }
      if (kind === "video") {
        const metadataVideo = document.createElement("video");
        metadataVideo.preload = "metadata";
        metadataVideo.onloadedmetadata = () => {
          if (Number.isFinite(metadataVideo.duration) && metadataVideo.duration > 0) updateClip(id, { duration: metadataVideo.duration });
        };
        metadataVideo.onloadeddata = () => {
          saveThumbnail(metadataVideo);
          metadataVideo.removeAttribute("src"); metadataVideo.load();
        };
        metadataVideo.src = url;
      }
    }
    if (additions.length) {
      setClips((current) => [...current, ...additions]);
      setSelectedId(additions[0].id);
      toast.success(`Imported ${additions.length} media item(s)`);
    } else toast.error("Choose an image, video or audio file.");
    event.target.value = "";
    if (storageFailures) toast.error(storageFailures + " item(s) are available this session but could not be saved for offline reopening.");
    } finally {
      setImporting(false);
    }
  };
  const deleteSelected = () => {
    if (!selected) return;
    const next = clips.filter((clip) => clip.id !== selected.id);
    setClips(next); setSelectedId(next[0]?.id ?? null); persist(next);
    if (selected.assetKey && !next.some((clip) => clip.assetKey === selected.assetKey)) {
      // Keep the IndexedDB blob while undo/checkpoint history can still reference it.
      const stillUsesUrl = next.some((clip) => clip.assetUrl === selected.assetUrl);
      if (!stillUsesUrl && selected.assetUrl?.startsWith("blob:")) URL.revokeObjectURL(selected.assetUrl);
      delete assets.current[selected.id];
    }
    toast.success("Clip removed from timeline");
  };
  const detectScenes = async () => {
    const target = selected?.track === "video" && selected.assetUrl ? selected : clips.find((clip) => clip.track === "video" && clip.assetUrl);
    if (!target?.assetUrl) return toast.error("Import or select a local video before scene detection.");
    if (aiBusy) return;
    setAiBusy(true); setAnalysisNote("Scanning visual changes…");
    try {
      const video = document.createElement("video");
      video.src = target.assetUrl; video.muted = true; video.playsInline = true; video.preload = "auto";
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("This video could not be decoded for scene analysis."));
      });
      const duration = Math.min(target.duration, Number.isFinite(video.duration) ? video.duration : target.duration);
      const canvas = document.createElement("canvas"); canvas.width = 48; canvas.height = 48;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Scene analysis canvas is unavailable.");
      let previous: Uint8ClampedArray | null = null;
      const cuts: number[] = [];
      for (let time = 0.35; time < duration - 0.25; time += 0.65) {
        await new Promise<void>((resolve, reject) => {
          const done = () => { video.removeEventListener("seeked", done); resolve(); };
          video.addEventListener("seeked", done, { once: true });
          video.onerror = () => reject(new Error("A frame could not be decoded."));
          video.currentTime = Math.min(time, Math.max(0, video.duration - 0.05));
        });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        if (previous) {
          let delta = 0;
          for (let i = 0; i < frame.length; i += 4) delta += (Math.abs(frame[i] - previous[i]) + Math.abs(frame[i + 1] - previous[i + 1]) + Math.abs(frame[i + 2] - previous[i + 2])) / 765;
          const change = delta / (frame.length / 4);
          if (change > 0.19 && (!cuts.length || time - cuts[cuts.length - 1] > 1.1)) cuts.push(time);
        }
        previous = new Uint8ClampedArray(frame);
      }
      let next = [...clips];
      for (const cut of cuts.sort((a,b)=>b-a)) {
        const absolute = target.start + cut;
        const source = next.find((clip) => clip.id === target.id && clip.track === "video");
        if (!source || absolute <= source.start + 0.2 || absolute >= source.start + source.duration - 0.2) continue;
        const offset = absolute - source.start;
        const right: Clip = { ...source, id: uid(), title: source.title + " · scene", start: absolute, duration: source.duration - offset };
        next = next.map((clip) => clip.id === source.id ? { ...clip, duration: offset } : clip).concat(right);
      }
      if (cuts.length) {
        setClips(next); setSelectedId(target.id); persist(next);
        setAnalysisNote(`Found ${cuts.length} possible scene changes`);
        toast.success(`Detected ${cuts.length} scene changes and split the clip.`);
      } else {
        setAnalysisNote("No strong scene changes found");
        toast.info("No clear scene changes found. Try a clip with more distinct shots.");
      }
    } catch (error) {
      setAnalysisNote("Scene detection unavailable");
      toast.error(error instanceof Error ? error.message : "Scene detection failed.");
    } finally { setAiBusy(false); }
  };
  const analyzeMotion = async () => {
    const target = selected?.track === "video" && selected.assetUrl ? selected : clips.find((clip) => clip.track === "video" && clip.assetUrl);
    if (!target?.assetUrl || target.assetKind !== "video") return toast.error("Select an imported video clip to analyse its motion.");
    if (aiBusy) return;
    setAiBusy(true); setAnalysisNote("Analysing motion vectors…"); setMotionVectors([]);
    const video = document.createElement("video");
    video.src = target.assetUrl; video.muted = true; video.playsInline = true; video.preload = "auto";
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("This video could not be decoded for motion analysis."));
      });
      const width = 160, height = 90;
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Motion analysis canvas is unavailable.");
      const density = Math.max(4, Math.min(12, target.motionDensity ?? 8));
      let previous: Uint8ClampedArray | null = null;
      let accumulated: MotionVector[] = [];
      const duration = Math.min(target.duration, Number.isFinite(video.duration) ? video.duration : target.duration);
      const sampleStep = Math.max(0.25, Math.min(0.7, duration / 10));
      for (let time = 0.15; time < duration; time += sampleStep) {
        await new Promise<void>((resolve, reject) => {
          const done = () => { video.removeEventListener("seeked", done); resolve(); };
          video.addEventListener("seeked", done, { once: true });
          video.onerror = () => reject(new Error("A video frame could not be decoded."));
          video.currentTime = Math.min(time, Math.max(0, video.duration - 0.04));
        });
        context.drawImage(video, 0, 0, width, height);
        const frame = new Uint8ClampedArray(context.getImageData(0, 0, width, height).data);
        if (previous) {
          const vectors = estimateMotionVectors(previous, frame, width, height, { columns: density, rows: Math.max(3, Math.round(density * 0.62)), blockSize: 9, searchRadius: 5 });
          accumulated = accumulated.length ? smoothMotionVectors(vectors, accumulated, target.motionSmoothing ?? 0.55) : vectors;
        }
        previous = frame;
      }
      if (!accumulated.length) throw new Error("The clip is too short to calculate motion vectors.");
      const focused = target.directionFocus === undefined ? accumulated : filterMotionDirection(accumulated, target.directionFocus, 75);
      updateClip(target.id, { motionVectors: focused });
      setClips((current) => [...current.filter((clip) => !(clip.track === "motion" && clip.sourceClipId === target.id)), {
        id: uid(), track: "motion", title: "Motion vectors · " + target.title, start: target.start,
        duration: target.duration, sourceClipId: target.id,
      }]);
      setMotionVectors(focused);
      setMotionAnalyzedAt(new Date().toLocaleTimeString());
      setSelectedId(target.id); setAdjustTab("motion"); setInspectorOpen(true);
      setAnalysisNote("Analysed " + focused.length + " motion vectors");
      toast.success("Motion analysis complete · " + focused.length + " vectors");
    } catch (error) {
      setAnalysisNote("Motion analysis unavailable");
      toast.error(error instanceof Error ? error.message : "Motion analysis failed.");
    } finally { video.removeAttribute("src"); video.load(); setAiBusy(false); }
  };

  const syncToBeats = async () => {
    const audioClip = selected?.track === "audio" ? selected : clips.find((clip) => clip.track === "audio" && clip.assetKey);
    if (!audioClip?.assetKey) return toast.error("Import and select an audio track to detect its beat grid.");
    if (aiBusy) return;
    setAiBusy(true); setAnalysisNote("Analysing audio rhythm…");
    let audioContext: AudioContext | null = null;
    try {
      const blob = await readMedia(audioClip.assetKey);
      if (!blob) throw new Error("The selected audio file is not available in local media storage.");
      audioContext = new AudioContext();
      const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
      const channel = decoded.getChannelData(0);
      const windowSize = Math.max(256, Math.floor(decoded.sampleRate * 0.05));
      const energy: number[] = [];
      for (let i = 0; i < channel.length; i += windowSize) {
        let sum = 0; const end = Math.min(channel.length, i + windowSize);
        for (let j = i; j < end; j += 4) sum += channel[j] * channel[j];
        energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - i) / 4))));
      }
      const peaks: number[] = [];
      const average = energy.reduce((a,b)=>a+b,0) / Math.max(1,energy.length);
      for (let i = 2; i < energy.length - 2; i++) {
        if (energy[i] > average * 1.45 && energy[i] >= energy[i-1] && energy[i] > energy[i+1] && (!peaks.length || (i - peaks[peaks.length-1]) * 0.05 > 0.22)) peaks.push(i);
      }
      const beatTimes = peaks.map((i)=>audioClip.start + i*windowSize/decoded.sampleRate).filter((t)=>t < DURATION);
      if (beatTimes.length < 2) throw new Error("Not enough clear rhythmic peaks were detected in this audio.");
      const videoClips = clips.filter((clip)=>clip.track==="video").sort((a,b)=>a.start-b.start);
      if (!videoClips.length) throw new Error("Add video clips before syncing cuts to the beat.");
      const beatInterval = beatTimes.slice(1).map((t,i)=>t-beatTimes[i]).filter((v)=>v>.22&&v<1.5);
      const grid = beatInterval.length ? beatInterval.sort((a,b)=>a-b)[Math.floor(beatInterval.length/2)] : 0.5;
      const alignedStarts = alignClipsToBeats(videoClips, beatTimes, DURATION);
      const alignedById = new Map(videoClips.map((clip,index)=>[clip.id,alignedStarts[index]] as const));
      const next = clips.map((clip)=>clip.track==="video"
        ? {...clip,start:alignedById.get(clip.id) ?? clip.start}
        : clip);
      setClips(next); persist(next);
      setAnalysisNote(`Detected ${beatTimes.length} rhythm peaks · approx. ${(60/grid).toFixed(0)} BPM grid`);
      toast.success(`Beat sync applied using ${beatTimes.length} detected rhythm peaks.`);
    } catch(error) {
      setAnalysisNote("Beat analysis unavailable");
      toast.error(error instanceof Error?error.message:"Beat sync failed.");
    } finally { await audioContext?.close().catch(()=>{}); setAiBusy(false); }
  };
  const splitSelected = () => {
    if (!selected) return toast.error("Select a timeline clip to split.");
    const offset = playhead - selected.start;
    if (offset < 0.12 || offset > selected.duration - 0.12) return toast.error("Move the playhead inside the selected clip.");
    const right: Clip = { ...selected, id: uid(), title: selected.title + " · split", start: playhead, duration: selected.duration - offset };
    const next = clips.map((clip) => clip.id === selected.id ? { ...clip, duration: offset } : clip).concat(right);
    setClips(next); setSelectedId(right.id); persist(next); toast.success("Clip split at the playhead");
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const copy = { ...selected, id: uid(), title: selected.title + " copy", start: selected.start + selected.duration };
    const next = [...clips, copy]; setClips(next); setSelectedId(copy.id); persist(next); toast.success("Clip duplicated");
  };
  const addTimelineMarker = () => {
    const marker: Clip = { id: uid(), track: "marker", title: "Marker " + (clips.filter(clip => clip.track === "marker").length + 1), start: playhead, duration: 0.12 };
    setClips(current => [...current, marker]); setSelectedId(marker.id);
    toast.success("Timeline marker added at " + playhead.toFixed(2) + "s");
  };
  const newProject = () => {
    createRecoveryCheckpoint("Before new project");
    setPlaying(false); setPlayhead(0); setClips([]); setSelectedId(null); setSlides([]);
    // Media blobs stay in IndexedDB while recovery history may refer to them.
    for (const url of new Set(Object.values(assets.current))) URL.revokeObjectURL(url);
    assets.current = {};
    try { localStorage.removeItem(STORE); } catch { /* Clear the IndexedDB project even if localStorage is blocked. */ }
    void clearProjectSnapshot().catch(() => toast.info("The previous local recovery snapshot could not be cleared."));
    setSavedAt(null); toast.success("New empty project created");
  };
  const addCaption = () => {
    const text = captionText.trim() || "Your caption";
    const next = [...clips, { id: uid(), track: "caption" as const, title: text, text, start: playhead, duration: 4 }];
    setClips(next); setSelectedId(next[next.length - 1].id); persist(next);
  };
  const exportProject = () => {
    const payload = { app: "NEXORA Edits", version: 1, ratio, duration: DURATION, clips: clips.map(({ assetUrl: _url, ...clip }) => clip), slides, exportedAt: new Date().toISOString(), note: "Project metadata export. Source media files are not embedded." };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "nexora-edits-project.json"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const saveBlobToDevice = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.rel = "noopener"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 15000);
  };
  const saveRenderedToDevice = () => {
    if (!renderedBlob) return toast.info("Render your edit first.");
    saveBlobToDevice(renderedBlob, renderedName);
    toast.success(photoOnly ? "Your edited photo was saved to device downloads." : "Your rendered video was sent to device downloads.");
  };
  const renderPhoto = async () => {
    const photo = clips.find((clip) => clip.track === "video" && clip.assetKind === "image" && clip.assetUrl);
    if (!photo?.assetUrl) return toast.error("Choose a photo before exporting.");
    setExporting(true);
    try {
      const [ratioWidth, ratioHeight] = ratio.split(":").map(Number);
      const canvas = document.createElement("canvas");
      canvas.width = ratioWidth >= ratioHeight ? 1920 : 1080;
      canvas.height = Math.round(canvas.width * ratioHeight / ratioWidth);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Photo rendering is unavailable.");
      const image = new Image();
      image.src = photo.assetUrl;
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("The selected photo could not be loaded.")); });
      const sx = image.naturalWidth * (photo.cropX ?? 0);
      const sy = image.naturalHeight * (photo.cropY ?? 0);
      const sw = image.naturalWidth * (photo.cropW ?? 1);
      const sh = image.naturalHeight * (photo.cropH ?? 1);
      const scale = (photo.fit === "contain" ? Math.min(canvas.width / sw, canvas.height / sh) : Math.max(canvas.width / sw, canvas.height / sh)) * (photo.scale ?? 1);
      ctx.fillStyle = "#05040a"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.filter = getClipFilter(photo);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((photo.rotation ?? 0) * Math.PI / 180);
      if (photo.mask === "circle") { ctx.beginPath(); ctx.arc(0, 0, Math.min(canvas.width, canvas.height) * .48, 0, Math.PI * 2); ctx.clip(); }
      else if (photo.mask === "diamond") { ctx.beginPath(); ctx.moveTo(0, -canvas.height * .48); ctx.lineTo(canvas.width * .48, 0); ctx.lineTo(0, canvas.height * .48); ctx.lineTo(-canvas.width * .48, 0); ctx.closePath(); ctx.clip(); }
      else if (photo.mask === "rounded") { const w = canvas.width * .92, h = canvas.height * .92; ctx.beginPath(); ctx.roundRect(-w/2, -h/2, w, h, 70); ctx.clip(); }
      else if (photo.mask === "oval") { ctx.beginPath(); ctx.ellipse(0, 0, canvas.width * .48, canvas.height * .38, 0, 0, Math.PI * 2); ctx.clip(); }
      else if (photo.mask === "star") { const points=10;ctx.beginPath();for(let i=0;i<points;i++){const angle=-Math.PI/2+i*Math.PI*2/points;const radius=i%2===0?Math.min(canvas.width,canvas.height)*.48:Math.min(canvas.width,canvas.height)*.22;const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.clip(); }
      else if (photo.mask === "heart") { const w=Math.min(canvas.width,canvas.height)*.9,h=w;ctx.beginPath();ctx.moveTo(0,h*.38);ctx.bezierCurveTo(-w*.65,-h*.02,-w*.52,-h*.62,0,-h*.25);ctx.bezierCurveTo(w*.52,-h*.62,w*.65,-h*.02,0,h*.38);ctx.closePath();ctx.clip(); }
      ctx.drawImage(image, sx, sy, sw, sh, -sw * scale / 2, -sh * scale / 2, sw * scale, sh * scale);
      ctx.restore();
      if (photo.frame && photo.frame !== "none") {
        ctx.save(); ctx.lineWidth = photo.frame === "film" ? 22 : 12;
        ctx.strokeStyle = photo.frame === "neon" ? "#67e8f9" : photo.frame === "gold" ? "#fbbf24" : photo.frame === "polaroid" ? "#f8fafc" : "#171717";
        ctx.shadowColor = photo.frame === "neon" ? "#22d3ee" : "transparent"; ctx.shadowBlur = photo.frame === "neon" ? 24 : 0;
        ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24); ctx.restore();
      }
      const captions = clips.filter((clip) => clip.track === "caption" && clip.text);
      for (const caption of captions) {
        const size = Math.round((caption.captionSize ?? 42) * canvas.width / 1080);
        const anchor = getCaptionAnchor(caption);
        const x = anchor.x * canvas.width;
        const y = anchor.y * canvas.height;
        ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "900 " + size + "px system-ui";
        if (caption.captionBackground !== false) { ctx.fillStyle = "rgba(0,0,0,.68)"; ctx.fillRect(Math.max(0, x - (canvas.width - 70) / 2), y - size * 1.55, Math.min(canvas.width - 70, canvas.width * .88), size * 2.15); }
        ctx.fillStyle = caption.captionColor ?? "#ffffff"; ctx.shadowColor = "#000"; ctx.shadowBlur = 5;
        ctx.fillText(caption.text!.slice(0, 120), x, y, canvas.width - 100); ctx.restore();
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not create the PNG photo.")), "image/png"));
      const filename = "nexora-edits-photo.png";
      setRenderedBlob(blob); setRenderedName(filename); setExportReviewOpen(true);
      toast.success("Photo render is ready to review and save.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Photo export failed.");
    } finally { setExporting(false); }
  };
  const shareRenderedVideo = async () => {
    if (!renderedBlob) return toast.info("Render your edit first.");
    const file = new File([renderedBlob], renderedName, { type: renderedBlob.type || "video/webm" });
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: "NEXORA Edits", text: "Created with NEXORA Edits" });
        toast.success("Share sheet opened.");
      } else {
        saveBlobToDevice(renderedBlob, renderedName);
        toast.info(photoOnly ? "The photo was saved so you can attach it in another app." : "The video was saved so you can attach it in another app.");
      }
    } catch (error) { if (error instanceof Error && error.name !== "AbortError") toast.error(error.message || "Could not share this video."); }
  };
  const renderVideo = async () => {
    if (exporting) return;
    if (photoOnly) { await renderPhoto(); return; }
    const videoClips = clips.filter((clip) => clip.track === "video" && clip.assetUrl);
    if (!videoClips.length) return toast.error("Import at least one video or image before rendering.");
    if (!HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) return toast.error("This browser does not support rendered video export.");

    setExporting(true);
    let audioContext: AudioContext | null = null;
    let outputStream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    const audioSources: AudioBufferSourceNode[] = [];
    const videoSources: HTMLVideoElement[] = [];

    try {
      const timelineDuration = DURATION;
      const [ratioWidth, ratioHeight] = ratio.split(":").map(Number);
      const canvas = document.createElement("canvas");
      canvas.width = 720;
      canvas.height = Math.round(720 * (ratioHeight / ratioWidth));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas rendering is unavailable.");
      outputStream = canvas.captureStream(30);

      const audioClips = clips.filter((item) =>
        item.track === "audio" && !item.muted && item.assetUrl && item.start < timelineDuration && item.duration > 0 && (!clips.some((clip) => clip.track === "audio" && clip.solo) || item.solo),
      );
      if (audioClips.length) {
        audioContext = new AudioContext();
        await audioContext.resume();
        const audioDestination = audioContext.createMediaStreamDestination();
        outputStream.addTrack(audioDestination.stream.getAudioTracks()[0]);

        for (const audioClip of audioClips) {
          const response = await fetch(audioClip.assetUrl!);
          if (!response.ok) throw new Error("An audio clip could not be read for export.");
          const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
          const source = audioContext.createBufferSource();
          const gain = audioContext.createGain();
          source.buffer = buffer;
          const volumeKeys = (audioClip.keyframes ?? []).filter((key) => key.property === "volume").sort((a, b) => a.time - b.time);
          const volume = Math.max(0, Math.min(1, volumeKeys.length ? interpolateKeyframes(volumeKeys, 0) : (audioClip.volume ?? 0.85)));
          const available = Math.max(0, Math.min(audioClip.duration, buffer.duration));
          const playDuration = Math.min(available, timelineDuration - Math.max(0, audioClip.start));
          if (playDuration <= 0) continue;

          const when = audioContext.currentTime + 0.12 + Math.max(0, audioClip.start);
          const fadeIn = Math.min(Math.max(0, audioClip.fadeIn ?? 0), playDuration / 2);
          const fadeOut = Math.min(Math.max(0, audioClip.fadeOut ?? 0), playDuration / 2);
          gain.gain.setValueAtTime(fadeIn > 0 ? 0 : volume, when);
          if (fadeIn > 0) gain.gain.linearRampToValueAtTime(volume, when + fadeIn);
          for (const key of volumeKeys) if (key.time > 0 && key.time < playDuration) gain.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, key.value)), when + key.time);
          if (fadeOut > 0) {
            gain.gain.setValueAtTime(volume, when + playDuration - fadeOut);
            gain.gain.linearRampToValueAtTime(0, when + playDuration);
          }
          source.connect(gain).connect(audioDestination);
          source.start(when, 0, playDuration);
          audioSources.push(source);
        }
      }

      const mimeCandidates = [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp9",
        "video/webm",
      ];
      const mime = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
      if (!mime) throw new Error("This browser has no supported MP4 or WebM recording format.");

      const recorderOptions: MediaRecorderOptions = { mimeType: mime, videoBitsPerSecond: 5_000_000 };
      if (audioClips.length) recorderOptions.audioBitsPerSecond = 192_000;
      recorder = new MediaRecorder(outputStream, recorderOptions);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const done = new Promise<Blob>((resolve, reject) => {
        recorder!.onstop = () => resolve(new Blob(chunks, { type: mime }));
        recorder!.onerror = () => reject(new Error("The browser stopped the render unexpectedly."));
      });

      const sources = new Map<string, HTMLImageElement | HTMLVideoElement>();
      for (const clip of videoClips) {
        if (!clip.assetUrl) continue;
        if (clip.assetKind === "image") {
          const image = new Image();
          image.src = clip.assetUrl;
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error("An image clip could not be loaded for export."));
          });
          sources.set(clip.id, image);
        } else {
          const video = document.createElement("video");
          video.src = clip.assetUrl;
          video.muted = true;
          video.playsInline = true;
          video.preload = "auto";
          await new Promise<void>((resolve, reject) => {
            video.onloadedmetadata = () => resolve();
            video.onerror = () => reject(new Error("A video clip could not be decoded for export."));
          });
          sources.set(clip.id, video);
          videoSources.push(video);
        }
      }

      recorder.start(250);
      const started = performance.now();
      await new Promise<void>((resolve, reject) => {
        const draw = () => {
          try {
            const time = Math.min(timelineDuration, (performance.now() - started) / 1000);
            const transitionPair = getVideoTransitionPair(videoClips, time);
            const activeClip = [...videoClips].sort((a, b) => b.start - a.start).find((item) => time >= item.start && time < item.start + item.duration);
            const clip = transitionPair?.outgoing ?? activeClip;
            const fx = clips.find((item) => item.track === "adjustment" && time >= item.start && time < item.start + item.duration);
            const caption = clips.find((item) => item.track === "caption" && time >= item.start && time < item.start + item.duration);

            ctx.save();
            ctx.fillStyle = "#05040a";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.filter = getClipFilter({
              ...clip,
              brightness: (fx?.brightness ?? 1) * (clip?.brightness ?? 1),
              contrast: (fx?.contrast ?? 1) * (clip?.contrast ?? 1),
              saturation: (fx?.saturation ?? 1) * (clip?.saturation ?? 1),
            });

            const source = clip ? sources.get(clip.id) : undefined;
            if (source) {
              const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
              const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
              if (sw > 0 && sh > 0) {
                if (source instanceof HTMLVideoElement) {
                  const local = Math.max(0, time - clip!.start);
                  if (Math.abs(source.currentTime - local) > 0.3 && local < (source.duration || local + 1)) {
                    source.currentTime = local;
                  }
                  if (source.paused) void source.play().catch(() => undefined);
                }
                const progress = Math.max(0, Math.min(1, (time - clip.start) / Math.max(0.25, clip.duration)));
                const motionScale = clip.motion === "zoom-in" ? 1 + progress * 0.35 : clip.motion === "zoom-out" ? 1.35 - progress * 0.35 : 1;
                const localClipTime = Math.max(0, time - clip.start);
                const keyframedScale = clip.keyframes?.some((key) => key.property === "scale")
                  ? interpolateKeyframes(clip.keyframes.filter((key) => key.property === "scale"), localClipTime)
                  : (clip.scale ?? 1);
                const keyframedRotation = clip.keyframes?.some((key) => key.property === "rotation")
                  ? interpolateKeyframes(clip.keyframes.filter((key) => key.property === "rotation"), localClipTime)
                  : (clip.rotation ?? 0);
                const motionRotation = clip.motion === "rotate" ? progress * 360 : 0;
                const cropX = Math.max(0, Math.min(0.92, clip.cropX ?? 0));
                const cropY = Math.max(0, Math.min(0.92, clip.cropY ?? 0));
                const cropW = Math.max(0.08, Math.min(1 - cropX, clip.cropW ?? 1));
                const cropH = Math.max(0.08, Math.min(1 - cropY, clip.cropH ?? 1));
                const cropWidth = sw * cropW;
                const cropHeight = sh * cropH;
                const fit = (clip.fit === "contain" ? Math.min(canvas.width / cropWidth, canvas.height / cropHeight) : Math.max(canvas.width / cropWidth, canvas.height / cropHeight)) * keyframedScale * motionScale;
                const fadeIn = clip.transition === "fade" ? Math.min(1, progress / 0.6) : clip.transition === "flash" && progress < 0.12 ? 0.35 : 1;
                ctx.globalAlpha = transitionPair ? 1 : fadeIn;
                ctx.translate(canvas.width / 2, canvas.height / 2);
                ctx.rotate((keyframedRotation + motionRotation) * Math.PI / 180);
                if (clip.mask === "circle") { ctx.beginPath(); ctx.arc(0, 0, Math.min(canvas.width, canvas.height) * 0.48, 0, Math.PI * 2); ctx.clip(); }
                else if (clip.mask === "diamond") { ctx.beginPath(); ctx.moveTo(0, -canvas.height * 0.48); ctx.lineTo(canvas.width * 0.48, 0); ctx.lineTo(0, canvas.height * 0.48); ctx.lineTo(-canvas.width * 0.48, 0); ctx.closePath(); ctx.clip(); }
                else if (clip.mask === "rounded") { const w = canvas.width * 0.92, h = canvas.height * 0.92; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 70); ctx.clip(); }
                else if (clip.mask === "oval") { ctx.beginPath(); ctx.ellipse(0, 0, canvas.width * 0.48, canvas.height * 0.38, 0, 0, Math.PI * 2); ctx.clip(); }
                else if (clip.mask === "star") {
                  const points = 10;
                  ctx.beginPath();
                  for (let i = 0; i < points; i++) {
                    const angle = -Math.PI / 2 + i * Math.PI * 2 / points;
                    const radius = i % 2 === 0 ? Math.min(canvas.width, canvas.height) * 0.48 : Math.min(canvas.width, canvas.height) * 0.22;
                    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                  }
                  ctx.closePath(); ctx.clip();
                } else if (clip.mask === "heart") {
                  const w = Math.min(canvas.width, canvas.height) * 0.9, h = w;
                  ctx.beginPath(); ctx.moveTo(0, h * 0.38);
                  ctx.bezierCurveTo(-w * 0.65, -h * 0.02, -w * 0.52, -h * 0.62, 0, -h * 0.25);
                  ctx.bezierCurveTo(w * 0.52, -h * 0.62, w * 0.65, -h * 0.02, 0, h * 0.38);
                  ctx.closePath(); ctx.clip();
                }
                ctx.drawImage(source, sw * cropX, sh * cropY, cropWidth, cropHeight, -cropWidth * fit / 2, -cropHeight * fit / 2, cropWidth * fit, cropHeight * fit);
              }
            }
            ctx.restore();

            if (transitionPair) {
              const incoming = transitionPair.incoming;
              const incomingSource = sources.get(incoming.id);
              if (incomingSource) {
                if (incomingSource instanceof HTMLVideoElement) {
                  const incomingLocalTime = Math.max(0, Math.min(incoming.duration, time - incoming.start));
                  if (Math.abs(incomingSource.currentTime - incomingLocalTime) > 0.3 && incomingLocalTime < (incomingSource.duration || incomingLocalTime + 1)) {
                    incomingSource.currentTime = incomingLocalTime;
                  }
                  if (incomingSource.paused) void incomingSource.play().catch(() => undefined);
                }
                const sw = incomingSource instanceof HTMLVideoElement ? incomingSource.videoWidth : incomingSource.naturalWidth;
                const sh = incomingSource instanceof HTMLVideoElement ? incomingSource.videoHeight : incomingSource.naturalHeight;
                if (sw > 0 && sh > 0) {
                  const progress = transitionPair.progress;
                  const cropX = Math.max(0, Math.min(0.92, incoming.cropX ?? 0));
                  const cropY = Math.max(0, Math.min(0.92, incoming.cropY ?? 0));
                  const cropW = Math.max(0.08, Math.min(1 - cropX, incoming.cropW ?? 1));
                  const cropH = Math.max(0.08, Math.min(1 - cropY, incoming.cropH ?? 1));
                  const cropWidth = sw * cropW;
                  const cropHeight = sh * cropH;
                  const incomingMotionScale = incoming.motion === "zoom-in" ? 1.35 : incoming.motion === "zoom-out" ? 1.35 - progress * .2 : 1;
                  const incomingScale = incoming.keyframes?.some((key) => key.property === "scale")
                    ? interpolateKeyframes(incoming.keyframes.filter((key) => key.property === "scale"), Math.max(0, time - incoming.start))
                    : (incoming.scale ?? 1);
                  const incomingRotation = incoming.keyframes?.some((key) => key.property === "rotation")
                    ? interpolateKeyframes(incoming.keyframes.filter((key) => key.property === "rotation"), Math.max(0, time - incoming.start))
                    : (incoming.rotation ?? 0);
                  const fit = (incoming.fit === "contain"
                    ? Math.min(canvas.width / cropWidth, canvas.height / cropHeight)
                    : Math.max(canvas.width / cropWidth, canvas.height / cropHeight)) * incomingScale * incomingMotionScale;
                  ctx.save();
                  ctx.globalAlpha = transitionPair.kind === "wipe" || transitionPair.kind === "slide" || transitionPair.kind === "zoom" ? 1 : progress;
                  ctx.filter = getClipFilter(incoming);
                  if (transitionPair.kind === "blur") ctx.filter += ` blur(${(1 - progress) * 12}px)`;
                  if (transitionPair.kind === "wipe") {
                    ctx.beginPath();
                    ctx.rect(0, 0, canvas.width * progress, canvas.height);
                    ctx.clip();
                  }
                  if (transitionPair.kind === "slide") ctx.translate((1 - progress) * canvas.width, 0);
                  if (transitionPair.kind === "zoom") {
                    const z = 1.16 - progress * .16;
                    ctx.translate(canvas.width / 2, canvas.height / 2);
                    ctx.scale(z, z);
                    ctx.translate(-canvas.width / 2, -canvas.height / 2);
                  }
                  ctx.translate(canvas.width / 2, canvas.height / 2);
                  ctx.rotate(incomingRotation * Math.PI / 180);
                  ctx.drawImage(
                    incomingSource,
                    sw * cropX, sh * cropY, cropWidth, cropHeight,
                    -cropWidth * fit / 2, -cropHeight * fit / 2, cropWidth * fit, cropHeight * fit,
                  );
                  ctx.restore();
                  if (transitionPair.kind === "flash") {
                    ctx.save();
                    ctx.globalAlpha = Math.max(0, 1 - Math.abs(progress - .5) * 2) * .34;
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.restore();
                  }
                }
              }
            }

            if (clip?.frame && clip.frame !== "none") {
              ctx.save();
              const inset = clip.frame === "polaroid" ? 14 : 9;
              ctx.lineWidth = clip.frame === "film" ? 22 : 12;
              ctx.strokeStyle = clip.frame === "neon" ? "#67e8f9" : clip.frame === "gold" ? "#fbbf24" : clip.frame === "polaroid" ? "#f8fafc" : "#171717";
              ctx.shadowColor = clip.frame === "neon" ? "#22d3ee" : "transparent";
              ctx.shadowBlur = clip.frame === "neon" ? 24 : 0;
              ctx.strokeRect(inset, inset, canvas.width - inset * 2, canvas.height - inset * 2);
              ctx.restore();
            }
            if (caption?.text) {
              const size = caption.captionSize ?? 42;
              const anchor = getCaptionAnchor(caption);
              const x = anchor.x * canvas.width;
              const y = anchor.y * canvas.height;
              if (caption.captionBackground !== false) { ctx.fillStyle = "rgba(0,0,0,.68)"; ctx.fillRect(Math.max(0, x - (canvas.width - 70) / 2), y - size * 1.55, Math.min(canvas.width - 70, canvas.width * .88), size * 2.15); }
              ctx.fillStyle = caption.captionColor ?? "#ffffff";
              ctx.font = "900 " + size + "px system-ui";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.shadowColor = "#000";
              ctx.shadowBlur = 5;
              ctx.fillText(caption.text.slice(0, 80), x, y, canvas.width - 100);
              ctx.shadowBlur = 0;
            }

            if (time >= timelineDuration) resolve();
            else requestAnimationFrame(draw);
          } catch (error) {
            reject(error instanceof Error ? error : new Error("A frame could not be rendered."));
          }
        };
        requestAnimationFrame(draw);
      });

      recorder.stop();
      const blob = await done;
      const extension = mime.startsWith("video/mp4") ? "mp4" : "webm";
      setRenderedBlob(blob);
      setRenderedName(`nexora-edits-render.${extension}`);
      setExportReviewOpen(true);
      toast.success(`Rendered video is ready to review and save (${extension.toUpperCase()}).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Video render failed.");
    } finally {
      if (recorder?.state === "recording") {
        try { recorder.stop(); } catch { /* Recorder may already be stopping. */ }
      }
      audioSources.forEach((source) => { try { source.stop(); } catch { /* Source may have ended. */ } });
      videoSources.forEach((video) => { video.pause(); video.removeAttribute("src"); video.load(); });
      outputStream?.getTracks().forEach((track) => track.stop());
      await audioContext?.close().catch(() => undefined);
      setExporting(false);
    }
  };
  const enableCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setCameraStream(stream); setCameraStatus("Camera ready");
    } catch { setCameraStatus("Permission unavailable"); toast.error("Allow camera and microphone access to use the camera."); }
  };
  const recordCamera = () => {
    if (!cameraStream) return toast.error("Enable the camera first.");
    if (cameraRecorder.current?.state === "recording") { cameraRecorder.current.stop(); setCameraStatus("Saving recording…"); return; }
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
    const recorder = new MediaRecorder(cameraStream, { mimeType: mime });
    cameraChunks.current = [];
    recorder.ondataavailable = (event) => { if (event.data.size) cameraChunks.current.push(event.data); };
    recorder.onstop = () => {
      const blob = new Blob(cameraChunks.current, { type: mime });
      const url = URL.createObjectURL(blob); const id = uid(); assets.current[id] = url;
      void (async () => {
        let assetKey: string | undefined;
        try {
          await storeMedia(id, blob);
          assetKey = id;
        } catch {
          toast.error("Recording is ready in this session, but it could not be saved for offline reopening.");
        }
        setClips((current) => [...current, { id, assetKey, track: "video", title: "Camera recording.webm", start: playhead, duration: 8, assetUrl: url, assetKind: "video", scale: 1, rotation: 0 }]);
        setSelectedId(id); setCameraStatus("Recording added to timeline"); toast.success("Camera recording added");
      })();
    };
    cameraRecorder.current = recorder; recorder.start(); setCameraStatus("Recording…");
  };
  const addSlide = () => setSlides((current) => [...current, { id: uid(), title: `Slide ${current.length + 1}`, note: "Tap to select" }]);

  const tracks: { key: Track; label: string; color: string }[] = [
    { key: "video", label: "VIDEO", color: "bg-cyan-500/20 border-cyan-300/40" },
    { key: "motion", label: "MOTION", color: "bg-violet-500/20 border-violet-300/40" },
    { key: "adjustment", label: "FX", color: "bg-amber-500/20 border-amber-300/40" },
    { key: "caption", label: "TEXT", color: "bg-cyan-700/20 border-cyan-300/40" },
    { key: "audio", label: "AUDIO", color: "bg-emerald-500/20 border-emerald-300/40" },
    { key: "marker", label: "MARK", color: "bg-amber-500/20 border-amber-300/40" },
  ];
  const timelineClipsByTrack = useMemo(() => {
    const groups: Partial<Record<Track, Clip[]>> = {};
    for (const clip of clips) (groups[clip.track] ??= []).push(clip);
    return groups;
  }, [clips]);

  return (
    <main className={`nx-edits-shell text-slate-100 ${photoOnly ? "nx-photo-workspace" : ""}`}>
      <style>{`
        .nx-photo-workspace{grid-template-rows:42px minmax(0,1fr) 54px!important}.nx-photo-workspace .nx-monitor{grid-row:2;grid-template-rows:25px minmax(0,1fr)!important}.nx-photo-workspace .nx-transport{display:none}.nx-edits-shell{position:fixed;inset:0 0 calc(64px + env(safe-area-inset-bottom,0px)) 0;z-index:30;min-height:0;overflow:hidden;background:#090909;display:grid;grid-template-rows:42px minmax(0,1fr) minmax(112px,.45fr) 54px;gap:5px;padding:3px 7px 0;font-size:12px;color:#f5f5f5}
        .nx-edits-header{position:relative;z-index:40;display:flex;align-items:center;gap:8px;min-width:0;border-bottom:1px solid #292929;padding:0 2px 4px}.nx-brand{display:none}.nx-brand-meta{min-width:0;flex:1 1 auto}.nx-header-actions{display:flex;flex:0 1 auto;align-items:center;gap:4px;min-width:0;max-width:calc(100vw - 112px);overflow-x:auto;overflow-y:hidden;flex-wrap:nowrap;white-space:nowrap;scrollbar-width:thin;scrollbar-color:#555 transparent;overscroll-behavior-x:contain;touch-action:pan-x;-webkit-overflow-scrolling:touch;padding:2px 1px}.nx-header-actions button{flex:0 0 auto}.nx-header-actions::-webkit-scrollbar{height:3px}.nx-header-actions::-webkit-scrollbar-thumb{background:#555;border-radius:8px}.nx-brand-meta h1{font-size:13px;line-height:1.1;font-weight:850;white-space:nowrap}.nx-brand-meta p{display:none}
        .nx-hbtn{height:30px;min-width:30px;padding:0 8px;display:inline-flex;align-items:center;justify-content:center;gap:4px;border:1px solid #343434;border-radius:7px;background:#1a1a1a;font-size:10px;font-weight:700;white-space:nowrap}.nx-hprimary{background:#f5f5f5;color:#111;border:0;box-shadow:none}
        .nx-card{min-height:0;overflow:hidden;border:0;border-radius:0;background:#101010}.nx-monitor{display:grid;grid-template-rows:25px minmax(0,1fr) 35px;padding:3px;gap:4px}.nx-monitor-head{display:flex;align-items:center;justify-content:space-between;gap:6px}.nx-ratios{display:flex;gap:2px;padding:2px;border:1px solid #333;border-radius:6px;background:#171717}.nx-ratio{padding:3px 5px;border-radius:4px;font-size:9px;color:#aaa}.nx-ratio.active{background:#292929;color:#fff;border:1px solid #666}
        .nx-stage{position:relative;justify-self:stretch;align-self:stretch;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;border:0;border-radius:2px;background:#050505;display:grid;place-items:center}.nx-stage video,.nx-stage img{width:100%;height:100%;object-fit:cover}.nx-stage-frame{position:relative;flex:none;overflow:hidden;isolation:isolate}.nx-crop-box{position:absolute;z-index:8;border:1.5px solid #fff;box-shadow:0 0 0 9999px #0008;touch-action:none}.nx-crop-handle{position:absolute;z-index:9;display:block;min-width:44px;min-height:44px;padding:0;border:2px solid #fff;border-radius:6px;background:#8b5cf6;box-shadow:0 1px 8px #000b;touch-action:none}.nx-crop-handle[data-edge="n"],.nx-crop-handle[data-edge="s"]{left:50%;width:48px;height:14px;min-height:44px;transform:translateX(-50%);border-radius:99px}.nx-crop-handle[data-edge="e"],.nx-crop-handle[data-edge="w"]{top:50%;width:14px;height:48px;min-width:44px;transform:translateY(-50%);border-radius:99px}.nx-crop-handle[data-edge="nw"],.nx-crop-handle[data-edge="ne"],.nx-crop-handle[data-edge="sw"],.nx-crop-handle[data-edge="se"]{width:44px;height:44px;min-width:44px;min-height:44px}.nx-crop-handle[data-edge="n"]{top:0}.nx-crop-handle[data-edge="s"]{bottom:0}.nx-crop-handle[data-edge="e"]{right:0}.nx-crop-handle[data-edge="w"]{left:0}.nx-crop-handle[data-edge="nw"]{left:0;top:0}.nx-crop-handle[data-edge="ne"]{right:0;top:0}.nx-crop-handle[data-edge="sw"]{left:0;bottom:0}.nx-crop-handle[data-edge="se"]{right:0;bottom:0}.nx-guides{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 33.1%,#ffffff24 33.3%,transparent 33.6%,transparent 66.3%,#ffffff24 66.6%,transparent 66.9%),linear-gradient(0deg,transparent 33.1%,#ffffff24 33.3%,transparent 33.6%,transparent 66.3%,#ffffff24 66.6%,transparent 66.9%)}.nx-hud{position:absolute;bottom:5px;left:5px;border:1px solid #444;border-radius:4px;padding:2px 5px;background:#080808dd;font:9px ui-monospace,monospace}.nx-hud-right{position:absolute;right:5px;bottom:5px;display:flex;gap:3px}.nx-hud-right button{padding:3px 5px;border-radius:4px;background:#080808dd;border:1px solid #444;font-size:8px}
        .nx-transport{display:flex;align-items:center;justify-content:space-between;gap:4px;min-width:0}.nx-transport-group{display:flex;align-items:center;gap:3px}.nx-transport button{height:28px;min-width:28px;padding:0 7px;border-radius:6px;border:1px solid #333;background:#1a1a1a;color:#eee;font-size:10px;display:flex;align-items:center;justify-content:center;gap:3px}.nx-transport button:disabled{opacity:.35}
        .nx-timeline{display:grid;grid-template-rows:23px minmax(0,1fr);padding:4px;gap:3px;background:#141414;border-top:1px solid #292929;border-bottom:1px solid #292929}.nx-timeline-head{display:flex;align-items:center;justify-content:space-between}.nx-track-scroller{min-height:0;overflow:auto hidden;scrollbar-width:thin;scrollbar-color:#555 transparent}.nx-track-grid{position:relative;min-width:500px;display:grid;grid-template-columns:38px minmax(0,1fr);grid-template-rows:15px repeat(6,22px);gap:2px 4px}.nx-ruler{grid-column:2;display:flex;justify-content:space-between;align-items:center;color:#999;font:8px ui-monospace,monospace;border-bottom:1px solid #333}.nx-track-label{display:flex;align-items:center;color:#aaa;font-size:8px;font-weight:800}.nx-track-lane{position:relative;min-width:0;border-radius:3px;background:#202020;overflow:hidden;cursor:crosshair}.nx-track-clip{position:absolute;top:2px;bottom:2px;display:flex;align-items:center;overflow:hidden;border:1px solid;border-radius:3px;padding:0 4px;font-size:8px;white-space:nowrap;touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none}.nx-track-clip:active{cursor:grabbing}.nx-playhead{position:absolute;top:14px;bottom:0;width:1.5px;background:#f7f7f7;box-shadow:0 0 5px #fff;pointer-events:none;z-index:4}
        .nx-inspector{position:absolute;left:7px;right:7px;bottom:58px;z-index:50;height:min(42%,320px);max-height:min(46dvh,320px);min-height:164px;display:grid;grid-template-rows:27px minmax(0,1fr);gap:5px;padding:7px;background:rgba(16,16,16,.99);border:1px solid #666;border-radius:10px;box-shadow:0 14px 38px #000b;pointer-events:auto}.nx-inspector-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px;border-bottom:1px solid #303030;color:#f1f5f9;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}.nx-inspector-head button{min-height:24px;padding:2px 8px;border:1px solid #454545;border-radius:5px;background:#202020;color:#ddd;font-size:9px}.nx-panel{position:relative;z-index:1;min-height:0;overflow-x:hidden;overflow-y:auto;display:grid;align-content:start;gap:7px;padding:1px 3px 8px;overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch}.nx-controls-2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nx-control-label{display:flex;justify-content:space-between;gap:5px;color:#ccc;font-size:9px;margin-bottom:3px}.nx-panel input[type=range]{width:100%;height:4px;accent-color:#eee}.nx-panel select,.nx-panel textarea{width:100%;min-height:27px;padding:4px 7px;border:1px solid #393939;border-radius:5px;background:#1b1b1b;color:#eee;font-size:9px}.nx-panel-foot{display:flex;justify-content:flex-end;gap:5px}.nx-panel-foot button{padding:4px 8px;border:1px solid #393939;border-radius:5px;background:#1b1b1b;font-size:9px}
        .nx-photo-hint{position:absolute;left:10px;right:10px;bottom:57px;z-index:5;text-align:center;color:#94a3b8;font-size:9px;letter-spacing:.08em;pointer-events:none}.nx-edit-tools{position:relative;z-index:40;display:flex;align-items:center;gap:3px;min-width:0;width:100%;overflow-x:auto;overflow-y:hidden;flex-wrap:nowrap;scrollbar-width:thin;scrollbar-color:#555 transparent;overscroll-behavior-x:contain;touch-action:pan-x;-webkit-overflow-scrolling:touch;padding:3px 2px;border-top:1px solid #333;background:#111;pointer-events:auto}.nx-edit-tools::-webkit-scrollbar{height:3px}.nx-edit-tools::-webkit-scrollbar-thumb{background:#555;border-radius:8px}.nx-edit-tools::-webkit-scrollbar{display:none}.nx-edit-tools button{flex:0 0 58px;width:58px;height:46px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border-radius:6px;color:#ddd;font-size:9px;font-weight:650;white-space:nowrap}.nx-edit-tools button:active,.nx-edit-tools button.active{background:#292929;color:#fff}.nx-edit-tools svg{width:18px;height:18px}
        .nx-menu{position:absolute;right:8px;top:42px;z-index:60;width:190px;padding:7px;border:1px solid #444;border-radius:9px;background:#171717;box-shadow:0 14px 35px #0009}.nx-menu button{width:100%;display:flex;align-items:center;gap:9px;padding:10px;border-radius:7px;text-align:left;font-size:11px}
        @media(max-height:700px){.nx-edits-shell{grid-template-rows:36px minmax(0,1fr) minmax(100px,.42fr) 50px;gap:3px;padding-top:2px}.nx-monitor{padding:2px;grid-template-rows:22px minmax(0,1fr) 30px}.nx-timeline{padding:3px;grid-template-rows:20px minmax(0,1fr)}.nx-track-grid{grid-template-rows:13px repeat(6,18px)}.nx-inspector{height:min(42%,250px);min-height:150px;bottom:54px;padding:5px}.nx-inspector-head{font-size:9px}.nx-edit-tools button{height:42px;flex-basis:56px;width:56px}}\n        @media(min-width:768px){.nx-edits-shell{left:80px;bottom:0}}\n        @media(min-width:1024px){.nx-edits-shell{left:240px}}
      `}</style>
      <header className="nx-edits-header">
        <Link to="/hub" aria-label="Back to Forge" title="Back to Forge" className="grid h-8 w-7 shrink-0 place-items-center"><ArrowLeft className="h-5 w-5"/></Link>
        <span className="nx-brand"><Clapperboard className="h-5 w-5"/></span>
        <div className="nx-brand-meta"><h1><span className="bg-gradient-to-r from-fuchsia-400 to-cyan-300 bg-clip-text text-transparent">NEXORA EDITS</span></h1><p>Creator Editing Studio · Studio v2.0</p></div>
        <div className="nx-header-actions">
          <input ref={galleryRef} type="file" accept="image/*,video/*" multiple className="hidden" aria-label="Choose photos and videos from gallery" onChange={importFiles}/>
          <input ref={fileRef} type="file" multiple className="hidden" aria-label="Browse files to import into Nexora Edits" onChange={importFiles}/>
          <input ref={audioRef} type="file" accept="audio/*" className="hidden" aria-label="Import audio track" onChange={importFiles}/>
          <span role="status" title={isOnline ? "Network available. Your project and imported media also save locally." : "Offline editing is available. Local drafts and media stay on this device; AI and cloud sync need internet."} className={`shrink-0 rounded-md border px-2 py-1 text-[8px] font-black tracking-wider ${isOnline ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-amber-300/40 bg-amber-300/10 text-amber-200"}`}>{isOnline ? "ONLINE · LOCAL SAVE" : "OFFLINE · LOCAL MODE"}</span>
          <button className="nx-hbtn" onClick={()=>{setTab("templates");setSecondaryOpen(false)}}><Sparkles className="h-3.5 w-3.5"/>Templates</button>
          <button className="nx-hbtn" disabled={importing} onClick={()=>galleryRef.current?.click()}><ImagePlus className="h-3.5 w-3.5"/>{importing?"Importing…":"Gallery"}</button>
          <button className="nx-hbtn" disabled={importing} onClick={()=>fileRef.current?.click()}><Plus className="h-3.5 w-3.5"/>Files</button>
          <button className="nx-hbtn" disabled={aiBusy} onClick={()=>void runAiAssist()}><Sparkles className="h-3.5 w-3.5"/>{aiBusy?"AI…":"AI Assist"}</button>
          <button className="nx-hbtn" disabled={aiBusy} onClick={()=>void detectScenes()} title="Detect and split visual scene changes">Scenes</button>
          <button className="nx-hbtn" disabled={aiBusy} onClick={()=>void syncToBeats()} title="Align video clips to detected audio beats">Beat sync</button>
          <button className="nx-hbtn" disabled={aiBusy} onClick={()=>void analyzeMotion()} title="Analyse frame-to-frame movement and show motion vectors"><Sparkles className="h-3.5 w-3.5"/>AI Motion</button>
          <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[.03] px-1 py-0.5" aria-label="Offline edit history">
            <button className="nx-hbtn !h-7 !w-7 !px-0" aria-label="Undo" title="Undo (Ctrl/Cmd + Z)" disabled={!historyReady||historyView.busy||historyView.undo===0} onClick={()=>void undoEdit()}><Undo2 className="h-3.5 w-3.5"/></button>
            <button className="nx-hbtn !h-7 !w-7 !px-0" aria-label="Redo" title="Redo (Ctrl/Cmd + Shift + Z)" disabled={!historyReady||historyView.busy||historyView.redo===0} onClick={()=>void redoEdit()}><Redo2 className="h-3.5 w-3.5"/></button>
            <span className="px-1 text-[8px] tabular-nums text-slate-400">{historyView.undo}/{MAX_EDIT_UNDO}</span>
          </div>
          <button className="nx-hbtn !h-7 !px-2" disabled={!historyReady||historyView.busy} title="Create an offline recovery checkpoint" onClick={()=>createRecoveryCheckpoint()}><Save className="h-3 w-3"/>Checkpoint</button>
          <button className="nx-hbtn !h-7 !px-2" disabled={!historyReady||historyView.busy||historyView.checkpoints===0} title="Restore the latest offline recovery checkpoint" onClick={()=>void restoreLatestCheckpoint()}><RotateCcw className="h-3 w-3"/>Recover</button>
          <button className="nx-hbtn !px-2" aria-label="Save draft" title="Save draft" onClick={()=>persist()}><Save className="h-4 w-4"/></button>
          <button className="nx-hbtn nx-hprimary" disabled={exporting} onClick={()=>void renderVideo()}>{exporting?(photoOnly?"Exporting…":"Rendering…"):(photoOnly?"Export photo":"Render video")}</button>
          {renderedBlob&&<><button className="nx-hbtn" onClick={()=>setExportReviewOpen(true)} title="Open save and share preview"><Save className="h-4 w-4"/>Review & save</button><button className="nx-hbtn" onClick={()=>void shareRenderedVideo()} title={photoOnly?"Share edited photo to another app":"Share rendered video to another app"}><Share2 className="h-4 w-4"/>Share</button></>}
          <button className="nx-hbtn !px-2" aria-label="Cloud sync" title="Sync project to cloud" disabled={cloudBusy} onClick={()=>void syncCloudProject()}><Cloud className="h-4 w-4"/></button>
          <button className="nx-hbtn !px-2" aria-label="More studio tools" title="More studio tools" onClick={()=>setSecondaryOpen(v=>!v)}><Menu className="h-4 w-4"/></button>
        </div>
        {analysisNote&&<span className="sr-only" role="status" aria-live="polite">{analysisNote}</span>}
        {secondaryOpen&&<div className="nx-menu"><p className="px-2 py-1 text-[9px] font-black uppercase tracking-widest text-slate-500">Studio tools</p>
          <button onClick={()=>{setTab("templates");setSecondaryOpen(false)}}><Sparkles className="h-4 w-4 text-cyan-300"/>Template deck</button>
          <button onClick={()=>{setTab("ideas");setSecondaryOpen(false)}}><Lightbulb className="h-4 w-4 text-amber-300"/>Ideas & concepts</button>
          <button onClick={()=>{setTab("inspiration");setSecondaryOpen(false)}}><Sparkles className="h-4 w-4 text-cyan-300"/>Inspiration</button>
          <button onClick={()=>{setTab("camera");setSecondaryOpen(false)}}><Camera className="h-4 w-4 text-pink-300"/>Camera studio</button>
          <button onClick={()=>{setTab("insights");setSecondaryOpen(false)}}><Settings2 className="h-4 w-4 text-violet-300"/>Insights</button>
          <button onClick={()=>{void restoreCloudProject();setSecondaryOpen(false)}}><FolderOpen className="h-4 w-4"/>Restore cloud project</button>
          <button onClick={()=>{exportProject();setSecondaryOpen(false)}}><Download className="h-4 w-4"/>Export project data</button>
        </div>}
      </header>
      {tab==="edit"?<>
        <section className="nx-card nx-monitor">
          <div className="nx-monitor-head"><span className="text-[10px] font-black tracking-widest text-slate-300">{photoOnly?"PHOTO CANVAS":"PREVIEW"} · {ratio}</span><div className="nx-ratios">{["9:16","4:5","1:1","16:9"].map(v=><button key={v} className={`nx-ratio ${ratio===v?"active":""}`} onClick={()=>setRatio(v)}>{v}</button>)}</div></div>
          <div ref={stageRef} className="nx-stage" style={{filter:`brightness(${activeAdjustment?.brightness??1}) contrast(${activeAdjustment?.contrast??1}) saturate(${activeAdjustment?.saturation??1})`}}>
            <div ref={stageFrameRef} className="nx-stage-frame relative" style={{aspectRatio:ratio.replace(":"," / "),width:stageBounds.width&&stageBounds.height?Math.min(stageBounds.width,stageBounds.height*(({ "9:16":9/16,"4:5":4/5,"1:1":1,"16:9":16/9 } as Record<string,number>)[ratio]??9/16)):"100%",height:stageBounds.width&&stageBounds.height?Math.min(stageBounds.height,stageBounds.width/(({ "9:16":9/16,"4:5":4/5,"1:1":1,"16:9":16/9 } as Record<string,number>)[ratio]??9/16)):"100%",maxWidth:"100%",maxHeight:"100%",justifySelf:"center"}}>
            {previewVideo?.assetKind==="video"&&previewVideo.assetUrl?<video ref={previewRef} src={previewVideo.previewAssetUrl??previewVideo.assetUrl} playsInline muted className="absolute inset-0 h-full w-full object-cover" style={{width:cropMode?"100%":`${100/(previewVideo.cropW??1)}%`,height:cropMode?"100%":`${100/(previewVideo.cropH??1)}%`,left:cropMode?"0":`${-(previewVideo.cropX??0)/(previewVideo.cropW??1)*100}%`,top:cropMode?"0":`${-(previewVideo.cropY??0)/(previewVideo.cropH??1)*100}%`,maxWidth:"none",objectFit:cropMode?"fill":(previewVideo.fit??"cover"),transform:`scale(${previewKeyframedScale*previewMotionScale}) rotate(${previewKeyframedRotation+(previewVideo.motion==="rotate"?previewProgress*360:0)}deg)`,filter:`brightness(${previewVideo.brightness??1}) contrast(${previewVideo.contrast??1}) saturate(${previewVideo.saturation??1}) sepia(${Math.max(0,previewVideo.temperature??0)/100}) hue-rotate(${previewVideo.tint??0}deg) ${previewEffect}`,clipPath:previewMask}}/>:previewVideo?.assetKind==="image"&&previewVideo.assetUrl?<img src={previewVideo.previewAssetUrl??previewVideo.assetUrl} alt={previewVideo.title} className="absolute inset-0 h-full w-full object-cover" style={{width:cropMode?"100%":`${100/(previewVideo.cropW??1)}%`,height:cropMode?"100%":`${100/(previewVideo.cropH??1)}%`,left:cropMode?"0":`${-(previewVideo.cropX??0)/(previewVideo.cropW??1)*100}%`,top:cropMode?"0":`${-(previewVideo.cropY??0)/(previewVideo.cropH??1)*100}%`,maxWidth:"none",objectFit:cropMode?"fill":(previewVideo.fit??"cover"),transform:`scale(${previewKeyframedScale*previewMotionScale}) rotate(${previewKeyframedRotation+(previewVideo.motion==="rotate"?previewProgress*360:0)}deg)`,filter:`brightness(${previewVideo.brightness??1}) contrast(${previewVideo.contrast??1}) saturate(${previewVideo.saturation??1}) sepia(${Math.max(0,previewVideo.temperature??0)/100}) hue-rotate(${previewVideo.tint??0}deg) ${previewEffect}`,clipPath:previewMask}}/>:<div className="px-4 text-center"><Film className="mx-auto mb-2 h-9 w-9 text-cyan-200"/><p className="text-xs font-bold">{previewVideo?.title??"Your preview appears here"}</p><p className="mt-1 text-[9px] text-slate-500">Import media to begin editing.</p></div>}
            {transitionPair&&previewIncoming?.assetUrl&&<div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" style={{opacity:previewIncomingOpacity}}>{previewIncoming.assetKind==="video"?<video ref={transitionPreviewRef} src={previewIncoming.previewAssetUrl??previewIncoming.assetUrl} playsInline muted preload="auto" className="absolute inset-0 h-full w-full object-cover" style={{width:`${100/(previewIncoming.cropW??1)}%`,height:`${100/(previewIncoming.cropH??1)}%`,left:`${-(previewIncoming.cropX??0)/(previewIncoming.cropW??1)*100}%`,top:`${-(previewIncoming.cropY??0)/(previewIncoming.cropH??1)*100}%`,maxWidth:"none",objectFit:previewIncoming.fit??"cover",transform:transitionOverlayTransform,filter:`brightness(${previewIncoming.brightness??1}) contrast(${previewIncoming.contrast??1}) saturate(${previewIncoming.saturation??1}) sepia(${Math.max(0,previewIncoming.temperature??0)/100}) hue-rotate(${previewIncoming.tint??0}deg) ${previewIncomingEffect} ${transitionOverlayFilter??""}`,clipPath:transitionOverlayClipPath}}/>:<img src={previewIncoming.previewAssetUrl??previewIncoming.assetUrl} alt={previewIncoming.title} className="absolute inset-0 h-full w-full object-cover" style={{width:`${100/(previewIncoming.cropW??1)}%`,height:`${100/(previewIncoming.cropH??1)}%`,left:`${-(previewIncoming.cropX??0)/(previewIncoming.cropW??1)*100}%`,top:`${-(previewIncoming.cropY??0)/(previewIncoming.cropH??1)*100}%`,maxWidth:"none",objectFit:previewIncoming.fit??"cover",transform:transitionOverlayTransform,filter:`brightness(${previewIncoming.brightness??1}) contrast(${previewIncoming.contrast??1}) saturate(${previewIncoming.saturation??1}) sepia(${Math.max(0,previewIncoming.temperature??0)/100}) hue-rotate(${previewIncoming.tint??0}deg) ${previewIncomingEffect} ${transitionOverlayFilter??""}`,clipPath:transitionOverlayClipPath}}/>}</div>}
            {transitionPair?.kind==="flash"&&<div className="pointer-events-none absolute inset-0 z-[6] bg-white" style={{opacity:Math.max(0,1-Math.abs(transitionProgress-.5)*2)*.34}}/>}
            {motionVectors.length>0&&activeVideo&&(activeVideo.id===selectedId||(selected?.track==="motion"&&selected.sourceClipId===activeVideo.id))&&<svg viewBox="0 0 160 90" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 z-[7] h-full w-full" aria-label="AI motion vector overlay">{motionVectors.filter(vector=>vector.confidence>=0.02).map((vector,index)=>{const strength=Math.max(.15,Math.min(1,(selected?.aiStrength??.8)*vector.confidence));const dx=vector.dx*(selected?.aiStrength??.8)*2;const dy=vector.dy*(selected?.aiStrength??.8)*2;return <g key={index} opacity={strength}><circle cx={vector.x} cy={vector.y} r="1.1" fill="#67e8f9"/><path d={"M "+vector.x+" "+vector.y+" l "+dx+" "+dy} stroke="#a78bfa" strokeWidth=".7" strokeLinecap="round"/><path d={"M "+(vector.x+dx)+" "+(vector.y+dy)+" l "+(-dx*.22-dy*.22)+" "+(-dy*.22+dx*.22)+" M "+(vector.x+dx)+" "+(vector.y+dy)+" l "+(-dx*.22+dy*.22)+" "+(-dy*.22-dx*.22)} stroke="#a78bfa" strokeWidth=".7"/></g>})}</svg>}
            {cropMode&&activeVideo&&selectedId===activeVideo.id&&<div className="nx-crop-box" style={{left:`${(activeVideo.cropX??0)*100}%`,top:`${(activeVideo.cropY??0)*100}%`,width:`${(activeVideo.cropW??1)*100}%`,height:`${(activeVideo.cropH??1)*100}%`}}>{["n","s","e","w","nw","ne","sw","se","move"].map(edge=><button key={edge} type="button" aria-label={edge==="move"?"Move crop area":`Adjust crop ${edge}`} data-edge={edge} className="nx-crop-handle" style={edge==="move"?{left:"50%",top:"50%",transform:"translate(-50%,-50%)",width:28,height:28,background:"#0891b2"}:{}} onPointerDown={(event)=>beginCropDrag(event,edge)} />)}</div>}
            {splitPreview&&activeVideo?.assetKind==="video"&&activeVideo.assetUrl&&<video ref={comparePreviewRef} src={activeVideo.assetUrl} playsInline muted className="pointer-events-none absolute inset-0 h-full w-full object-contain" style={{clipPath:"inset(0 0 0 50%)"}} onLoadedMetadata={(event)=>{try{event.currentTarget.currentTime=Math.max(0,playhead-activeVideo.start)}catch{}}}/>}
            {splitPreview&&activeVideo?.assetKind==="image"&&activeVideo.assetUrl&&<img src={activeVideo.assetUrl} alt="Original comparison" className="pointer-events-none absolute inset-0 h-full w-full object-contain" style={{clipPath:"inset(0 0 0 50%)"}}/>}
            {splitPreview&&activeVideo&&<div className="pointer-events-none absolute inset-0"><div className="absolute left-1/2 top-0 bottom-0 border-l border-white/90 shadow-[0_0_6px_#000]"/><span className="absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-[8px] font-bold">EDITED</span><span className="absolute right-2 top-2 rounded bg-black/75 px-2 py-1 text-[8px] font-bold">ORIGINAL</span></div>}
            {activeVideo?.frame&&activeVideo.frame!=="none"&&<div className="pointer-events-none absolute inset-0" style={{border:activeVideo.frame==="neon"?"5px solid #67e8f9":activeVideo.frame==="gold"?"5px solid #fbbf24":activeVideo.frame==="polaroid"?"10px solid #f8fafc":"8px solid #171717",boxShadow:activeVideo.frame==="neon"?"inset 0 0 18px #22d3ee,0 0 14px #22d3ee":"none"}}/>}
            {activeCaption?.text&&(()=>{const anchor=getCaptionAnchor(activeCaption);return <div role="button" tabIndex={0} aria-label="Drag caption to reposition" className="absolute z-20 max-w-[88%] select-none text-center font-black leading-tight" style={{left:`${anchor.x*100}%`,top:`${anchor.y*100}%`,width:"88%",transform:"translate(-50%,-50%)",fontSize:Math.max(12,Math.min(42,(activeCaption.captionSize??42)*.42)),color:activeCaption.captionColor??"#fff",background:activeCaption.captionBackground===false?"transparent":"rgba(0,0,0,.68)",padding:"8px 10px",borderRadius:9,textShadow:"0 2px 5px #000",touchAction:"none",cursor:"grab"}} onPointerDown={event=>beginCaptionDrag(event,activeCaption)} onPointerMove={moveCaptionDrag} onPointerUp={endCaptionDrag} onPointerCancel={endCaptionDrag}>{activeCaption.text}</div>})()}
            {guides&&<div className="nx-guides"/>}
            </div>{!photoOnly&&<span className="nx-hud">{playhead.toFixed(2)}s / {DURATION.toFixed(2)}s</span>}
            <div className="nx-hud-right"><button onClick={()=>activeVideo&&updateClip(activeVideo.id,{fit:activeVideo.fit==="contain"?"cover":"contain"})} disabled={!activeVideo}>{activeVideo?.fit==="contain"?"Fit":"Fill"}</button><button onClick={()=>setCropMode(v=>!v)}>{cropMode?"Done crop":"Crop"}</button><button onClick={()=>{if(activeVideo){updateClip(activeVideo.id,{cropX:0,cropY:0,cropW:1,cropH:1});setCropMode(false)}}} disabled={!activeVideo}>Reset crop</button><button onClick={()=>setSplitPreview(v=>!v)}>{splitPreview?"A/B on":"Split A/B"}</button><button onClick={()=>setGuides(v=>!v)}>{guides?"Guides ✓":"Guides"}</button></div>
          </div>
          <div className="nx-transport"><div className="nx-transport-group">
            <button aria-label="Go to start" title="Go to start" onClick={()=>{setPlayhead(0);setPlaying(false)}}><SkipBack className="h-4 w-4"/></button>
            <button aria-label={playing?"Pause":"Play"} title={playing?"Pause":"Play"} onClick={()=>setPlaying(v=>!v)} className="!bg-white/10">{playing?<Pause className="h-4 w-4"/>:<Play className="h-4 w-4"/>}</button>
            <button aria-label="Go to end" title="Go to end" onClick={()=>{setPlayhead(DURATION);setPlaying(false)}}><SkipForward className="h-4 w-4"/></button>
            <button aria-label="Restart playback" title="Restart playback" onClick={()=>{setPlayhead(0);setPlaying(true)}}><Repeat className="h-4 w-4"/></button>
          </div></div>
        </section>
        {!photoOnly&&<section className="nx-card nx-timeline">
          <div className="nx-timeline-head"><div className="text-[10px] font-black tracking-widest">TIMELINE <span className="font-medium tracking-normal text-slate-400">· 6 tracks · 24 frames/s</span></div><div className="flex items-center gap-1"><button className="nx-hbtn !h-7 !w-7 !px-0" title="Zoom timeline out" aria-label="Zoom timeline out" onClick={()=>setTimelineZoom(value=>Math.max(22,value-8))}>−</button><span className="min-w-8 text-center text-[8px] tabular-nums text-slate-400">{Math.round(timelineZoom/42*100)}%</span><button className="nx-hbtn !h-7 !w-7 !px-0" title="Zoom timeline in" aria-label="Zoom timeline in" onClick={()=>setTimelineZoom(value=>Math.min(120,value+8))}>＋</button><button className="nx-hbtn !h-7" onClick={addTimelineMarker}>＋ Marker</button><button className="nx-hbtn !h-7" onClick={()=>{const clip:Clip={id:uid(),track:"adjustment",title:"FX layer",start:playhead,duration:Math.max(.25,DURATION-playhead)};setClips(v=>[...v,clip]);setSelectedId(clip.id)}}><Plus className="h-3 w-3"/>FX Track</button></div></div>
          <div className="nx-track-scroller"><div className="nx-track-grid" style={{width:`${Math.max(500,DURATION*timelineZoom+44)}px`}}><div className="nx-ruler">{[0,0.25,0.5,0.75,1].map(f=>Math.round(DURATION*f)).filter((n,i,a)=>a.indexOf(n)===i).map(n=><button key={n} onClick={()=>setPlayhead(n)}>{n}s</button>)}</div>
            {tracks.map(track=><Fragment key={track.key}><div className="nx-track-label">{track.key==="adjustment"?"FX":track.key==="caption"?"TEXT":track.label.toUpperCase()}</div><div className="nx-track-lane" onPointerDown={(event)=>{const rect=event.currentTarget.getBoundingClientRect();timelineSeek.current={left:rect.left,width:rect.width,duration:DURATION};const fraction=Math.max(0,Math.min(1,(event.clientX-rect.left)/Math.max(1,rect.width)));setPlayhead(fraction*DURATION)}} title="Drag to scrub timeline">
              {(timelineClipsByTrack[track.key]??[]).map(clip=><button key={clip.id} onPointerDown={(event)=>beginTimelineDrag(event,clip)} onClick={()=>{setSelectedId(clip.id);if(clip.track==="video")setMotionVectors(clip.motionVectors??[])}} title={`${clip.title} · drag to move`} className={`nx-track-clip text-left ${selectedId===clip.id?"ring-2 ring-white":""} ${track.key==="video"?"bg-slate-500/40 border-cyan-200/70":track.key==="motion"?"bg-violet-500/60 border-violet-300":track.key==="adjustment"?"bg-amber-500/40 border-amber-300":track.key==="caption"?"bg-cyan-700/70 border-cyan-300":track.key==="marker"?"bg-amber-500/60 border-amber-300":"bg-emerald-700/60 border-emerald-300"}`} style={{left:`${clip.start/DURATION*100}%`,width:`${Math.max(1,clip.duration/DURATION*100)}%`}}>{clip.track==="video"&&clip.thumbnail?<img src={clip.thumbnail} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-65"/>:null}{clip.track==="video"&&clip.keyframes?.length?<span className="pointer-events-none absolute inset-0 z-[2]">{clip.keyframes.map((key,index)=><i key={index} title={key.property+" keyframe"} className="absolute top-0.5 h-2 w-2 rotate-45 border border-amber-200 bg-amber-400" style={{left:Math.max(0,Math.min(98,key.time/Math.max(.01,clip.duration)*100))+"%"}}/>)}</span>:null}{clip.track==="audio"&&clip.waveform?.length?<span className="pointer-events-none absolute inset-0 flex items-center gap-px overflow-hidden px-1 opacity-80">{clip.waveform.map((peak,index)=><i key={index} className="min-w-[2px] flex-1 rounded-sm bg-emerald-200" style={{height:Math.max(10,peak*90)+"%"}}/>)}</span>:null}<span className="relative z-[1] truncate drop-shadow-[0_1px_2px_#000]">{clip.title}</span></button>)}
            </div></Fragment>)}<div className="nx-playhead" style={{left:`calc(49px + (100% - 49px) * ${playhead/DURATION})`}}/></div></div>
        </section>}
        {inspectorOpen&&<section className="nx-card nx-inspector">
          <div className="nx-inspector-head"><span>{adjustTab === "transform" ? "Transform" : adjustTab === "color" ? "Color" : adjustTab === "mask" ? "Mask" : adjustTab === "caption" ? "Captions" : adjustTab === "audio" ? "Audio" : adjustTab === "fx" ? "Effects" : adjustTab === "decorations" ? "Decorations" : adjustTab === "motion" ? "AI Motion Studio" : "Filters"}</span><button aria-label="Close editing controls" onClick={()=>setInspectorOpen(false)}>Close</button></div>
          <div className="nx-panel">
            {!selected&&<p className="rounded-md border border-white/10 bg-white/[0.04] p-2 text-[10px] text-slate-300">Select a clip or import media.</p>}
            {adjustTab==="transform"&&<><div className="nx-controls-2">{(["scale","rotation"] as const).map(key=><label key={key}><span className="nx-control-label"><span>{key==="scale"?"Scale":"Rotation"}</span><b>{key==="scale"?(selected?.scale??1).toFixed(2)+"×":(selected?.rotation??0)+"°"}</b></span><input disabled={!selected||selected.track!=="video"} type="range" min={key==="scale"?.5:-180} max={key==="scale"?2:180} step={key==="scale"?.01:1} value={selected?.[key]??(key==="scale"?1:0)} onChange={e=>selected&&updateClip(selected.id,{[key]:Number(e.target.value)})}/></label>)}</div>
              <div className="flex flex-wrap items-center gap-2"><button className="nx-hbtn" disabled={!selected||selected.track!=="video"} onClick={()=>addTransformKeyframe("scale")}>＋ Scale keyframe</button><button className="nx-hbtn" disabled={!selected||selected.track!=="video"} onClick={()=>addTransformKeyframe("rotation")}>＋ Rotation keyframe</button><button className="nx-hbtn" disabled={!selected||selected.track!=="video"} onClick={()=>addTransitionKeyframe(0)}>＋ Transition start</button><button className="nx-hbtn" disabled={!selected||selected.track!=="video"} onClick={()=>addTransitionKeyframe(1)}>＋ Transition end</button><span className="text-[9px] text-slate-500">{selected?.keyframes?.length??0} keys</span></div>
              <div className="nx-controls-2"><label className="text-[10px] text-slate-400">Motion Keyframe<select disabled={!selected||selected.track!=="video"} value={selected?.motion??"none"} onChange={e=>selected&&updateClip(selected.id,{motion:e.target.value as Clip["motion"]})}><option value="none">None</option><option value="zoom-in">Zoom In</option><option value="zoom-out">Zoom Out</option><option value="rotate">Rotate</option></select></label><label className="text-[10px] text-slate-400">Transition to next clip<select disabled={!selected||selected.track!=="video"} value={selected?.transition??"none"} onChange={e=>selected&&updateClip(selected.id,{transition:e.target.value as Clip["transition"]})}><option value="none">Hard cut</option><option value="fade">Cross dissolve</option><option value="flash">Flash burst</option><option value="wipe">Directional wipe</option><option value="slide">Slide push</option><option value="zoom">Zoom through</option><option value="blur">Motion blur</option></select></label></div>
              <label className="block text-[10px] text-slate-400"><span className="nx-control-label"><span>Transition duration</span><b>{(selected?.transitionDuration??.45).toFixed(2)}s</b></span><input disabled={!selected||selected.track!=="video"} type="range" min=".16" max="1.5" step=".05" value={selected?.transitionDuration??.45} onChange={e=>selected&&updateClip(selected.id,{transitionDuration:Number(e.target.value)})}/></label>
              <div className="flex flex-wrap gap-2"><button className="nx-hbtn flex-1 !h-8" disabled={!selected||selected.track!=="video"||clips.filter(clip=>clip.track==="video"&&clip.assetUrl).length<2} onClick={applyTransitionToAllCuts}>Apply selected transition to all cuts</button><button className="nx-hbtn !h-8" disabled={!selected||selected.track!=="video"||selected.assetKind!=="video"||!selected.assetKey||!!selected.previewAssetKey||proxyBusy} onClick={()=>void generatePreviewProxy()}>{proxyBusy?"Building proxy…":selected?.previewAssetKey?"Proxy cached":"Build 480p proxy"}</button></div></>}
            {adjustTab==="motion"&&<div className="grid gap-2">
              <div className="flex items-center justify-between rounded-lg border border-violet-400/30 bg-violet-500/10 p-2"><div><b className="text-[10px] text-violet-100">AI Motion Vector Analysis</b><p className="text-[9px] text-slate-400">{motionAnalyzedAt?("Last analysis · "+motionAnalyzedAt):"Analyse a video to calculate movement vectors."}</p></div><button className="nx-hbtn" disabled={aiBusy||!selected||selected.track!=="video"} onClick={()=>void analyzeMotion()}>Reanalyse</button></div>
              <label><span className="nx-control-label"><span>Vector density</span><b>{selected?.motionDensity??8} × {Math.max(3,Math.round((selected?.motionDensity??8)*.62))}</b></span><input disabled={!selected||selected.track!=="video"} type="range" min="4" max="12" step="1" value={selected?.motionDensity??8} onChange={e=>selected&&updateClip(selected.id,{motionDensity:Number(e.target.value)})}/></label>
              <label><span className="nx-control-label"><span>Motion smoothing</span><b>{Math.round((selected?.motionSmoothing??.55)*100)}%</b></span><input disabled={!selected||selected.track!=="video"} type="range" min="0" max=".95" step=".05" value={selected?.motionSmoothing??.55} onChange={e=>selected&&updateClip(selected.id,{motionSmoothing:Number(e.target.value)})}/></label>
              <label><span className="nx-control-label"><span>Direction focus</span><b>{selected?.directionFocus===undefined?"All":selected.directionFocus+"°"}</b></span><input disabled={!selected||selected.track!=="video"} type="range" min="0" max="345" step="15" value={selected?.directionFocus??0} onChange={e=>{if(selected){updateClip(selected.id,{directionFocus:Number(e.target.value)});setMotionVectors(filterMotionDirection(selected.motionVectors??motionVectors,Number(e.target.value),75))}}}/></label>
              <label><span className="nx-control-label"><span>AI vector strength</span><b>{Math.round((selected?.aiStrength??.8)*100)}%</b></span><input disabled={!selected||selected.track!=="video"} type="range" min=".1" max="2" step=".05" value={selected?.aiStrength??.8} onChange={e=>selected&&updateClip(selected.id,{aiStrength:Number(e.target.value)})}/></label>
              <div className="grid grid-cols-3 gap-2"><div className="rounded-lg border border-white/10 p-2"><p className="text-[8px] text-slate-500">VECTORS</p><b className="text-lg text-cyan-200">{motionVectors.length}</b></div><div className="rounded-lg border border-white/10 p-2"><p className="text-[8px] text-slate-500">VISIBLE</p><b className="text-lg text-violet-200">{motionVectors.filter(v=>v.confidence>=.02).length}</b></div><div className="rounded-lg border border-white/10 p-2"><p className="text-[8px] text-slate-500">STATE</p><b className="text-xs text-emerald-200">{motionVectors.length?"READY":"IDLE"}</b></div></div>
              <p className="text-[9px] text-slate-500">Vectors are estimated from decoded frame pairs on this device. Reanalyse after changing density or source media.</p>
            </div>}
            {adjustTab==="color"&&<div className="grid gap-2"><div className="nx-controls-2">{([{key:"brightness",label:"Brightness"},{key:"contrast",label:"Contrast"},{key:"saturation",label:"Saturation"}] as const).map(({key,label})=><label key={key}><span className="nx-control-label"><span>{label}</span><b>{Math.round((selected?.[key]??1)*100)}%</b></span><input disabled={!selected||!(selected.track==="video"||selected.track==="adjustment")} type="range" min="0" max="2" step=".01" value={selected?.[key]??1} onChange={e=>selected&&updateClip(selected.id,{[key]:Number(e.target.value)})}/></label>)}</div><div className="nx-controls-2"><label><span className="nx-control-label"><span>Temperature</span><b>{selected?.temperature??0}</b></span><input disabled={!selected||selected.track!=="video"} type="range" min="0" max="100" value={selected?.temperature??0} onChange={e=>selected&&updateClip(selected.id,{temperature:Number(e.target.value)})}/></label><label><span className="nx-control-label"><span>Tint</span><b>{selected?.tint??0}°</b></span><input disabled={!selected||selected.track!=="video"} type="range" min="-45" max="45" value={selected?.tint??0} onChange={e=>selected&&updateClip(selected.id,{tint:Number(e.target.value)})}/></label></div></div>}
            {adjustTab==="mask"&&<div className="grid gap-2"><div className="nx-controls-2"><label className="text-[10px] text-slate-400">Mask Shape<select disabled={!selected||selected.track!=="video"} value={selected?.mask??"none"} onChange={e=>selected&&updateClip(selected.id,{mask:e.target.value as Clip["mask"]})}><option value="none">None</option><option value="circle">Circle</option><option value="oval">Oval / Portrait</option><option value="diamond">Diamond</option><option value="rounded">Rounded</option><option value="star">Star</option><option value="heart">Heart</option></select></label></div><div className="flex flex-wrap gap-1">{(["none","circle","oval","diamond","star","heart"] as const).map(mask=><button key={mask} disabled={!selected||selected.track!=="video"} className="nx-hbtn" onClick={()=>selected&&updateClip(selected.id,{mask})}>{mask}</button>)}</div></div>}
            {adjustTab==="caption"&&<div className="grid gap-2"><label className="text-[10px] text-slate-400">Caption text<textarea rows={2} value={selected?.track==="caption"?(selected.text??captionText):captionText} onChange={e=>{setCaptionText(e.target.value);if(selected?.track==="caption")updateClip(selected.id,{text:e.target.value,title:e.target.value})}}/></label><div className="nx-controls-2"><label className="text-[10px] text-slate-400">Text size<input type="range" min="18" max="64" value={selected?.captionSize??42} disabled={!selected||selected.track!=="caption"} onChange={e=>selected&&updateClip(selected.id,{captionSize:Number(e.target.value)})}/></label><label className="text-[10px] text-slate-400">Text color<input type="color" className="block h-8 w-full" value={selected?.captionColor??"#ffffff"} disabled={!selected||selected.track!=="caption"} onChange={e=>selected&&updateClip(selected.id,{captionColor:e.target.value})}/></label></div><div className="nx-controls-2"><label className="text-[10px] text-slate-400">Position<select value={selected?.captionPosition??"bottom"} disabled={!selected||selected.track!=="caption"} onChange={e=>selected&&updateClip(selected.id,{captionPosition:e.target.value as Clip["captionPosition"],captionX:undefined,captionY:undefined})}><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option></select></label><label className="flex items-center gap-2 text-[10px] text-slate-300"><input type="checkbox" checked={selected?.captionBackground!==false} disabled={!selected||selected.track!=="caption"} onChange={e=>selected&&updateClip(selected.id,{captionBackground:e.target.checked})}/>Background plate</label></div><button className="nx-hbtn w-fit" onClick={addCaption}><Captions className="h-3.5 w-3.5"/>Add caption to timeline</button></div>}
            {adjustTab==="audio"&&<div className="grid gap-2">{selected?.track!=="audio"&&<div className="rounded-lg border border-white/10 bg-white/[0.04] p-3"><p className="mb-2 text-[10px] text-slate-300">Import an audio track to enable volume automation and fades.</p><button className="nx-hbtn" onClick={()=>audioRef.current?.click()}><AudioLines className="h-3.5 w-3.5"/>Import audio</button></div>}<div className="nx-controls-2"><label><span className="nx-control-label"><span>Base volume</span><b>{Math.round((selected?.volume??.85)*100)}%</b></span><input disabled={!selected||selected.track!=="audio"} type="range" min="0" max="1" step=".01" value={selected?.volume??.85} onChange={e=>selected&&updateClip(selected.id,{volume:Number(e.target.value)})}/></label></div><div className="flex flex-wrap gap-2"><button className="nx-hbtn" disabled={!selected||selected.track!=="audio"} onClick={addAudioAutomationKeyframe}>＋ Volume keyframe</button><button className="nx-hbtn" disabled={!selected||selected.track!=="audio"} onClick={()=>selected&&updateClip(selected.id,{muted:!selected.muted})}>{selected?.muted?"Unmute track":"Mute track"}</button><button className="nx-hbtn" disabled={!selected||selected.track!=="audio"} onClick={()=>selected&&updateClip(selected.id,{solo:!selected.solo})}>{selected?.solo?"Unsolo track":"Solo track"}</button></div><p className="text-[9px] text-slate-500">{selected?.keyframes?.filter(key=>key.property==="volume").length??0} automation points · set the playhead, adjust volume, add a keyframe.</p><div className="nx-controls-2">{(["fadeIn","fadeOut"] as const).map(key=><label key={key}><span className="nx-control-label"><span>{key==="fadeIn"?"Fade in":"Fade out"}</span><b>{(selected?.[key]??0).toFixed(1)}s</b></span><input disabled={!selected||selected.track!=="audio"} type="range" min="0" max="5" step=".1" value={selected?.[key]??0} onChange={e=>selected&&updateClip(selected.id,{[key]:Number(e.target.value)})}/></label>)}</div><p className="text-[10px] text-slate-400">Mute/solo and volume automation are reflected in playback and export.</p></div>}
            {adjustTab==="fx"&&<div className="grid gap-2"><label className="text-[10px] text-slate-400">Base look<select disabled={!selected||selected.track!=="video"} value={selected?.effect??"none"} onChange={e=>selected&&updateClip(selected.id,{effect:e.target.value as Clip["effect"]})}><option value="none">Original</option><option value="mono">Black & White</option><option value="sepia">Sepia film</option><option value="blur">Soft focus</option><option value="vivid">Vivid</option><option value="glow">Neon glow</option><option value="vintage">Vintage film</option><option value="cool">Arctic cool</option><option value="warm">Golden hour</option><option value="dream">Dream haze</option></select></label><div className="flex flex-wrap gap-1">{(["cinematic","neon","holographic","prism","glow","light-leak","chromatic","film","vignette","grain","vivid","mono","sepia","blur"] as const).map(kind=><button key={kind} disabled={!selected||selected.track!=="video"} className="nx-hbtn" onClick={()=>addAuroraEffect(kind)}>＋ {kind}</button>)}</div><div className="rounded-xl border border-white/10 bg-black/20 p-2"><div className="mb-2 flex items-center justify-between"><b className="text-[10px] tracking-widest text-cyan-200">AURORA EFFECT STACK</b><span className="text-[9px] text-slate-500">{selected?.effects?.length??0} layers</span></div>{(selected?.effects??[]).length===0?<p className="text-[10px] text-slate-500">Add a layer above. Stack order is preserved in preview and render.</p>:(selected?.effects??[]).map((layer,index)=><div key={layer.id} className="mb-2 rounded-lg border border-white/10 p-2 last:mb-0"><div className="flex items-center gap-2"><input aria-label={`Enable ${layer.name}`} type="checkbox" checked={layer.enabled} onChange={e=>updateAuroraEffect(layer.id,{enabled:e.target.checked})}/><b className="min-w-0 flex-1 truncate text-[10px]">{layer.name}</b><button className="nx-hbtn !min-h-7 !px-2" disabled={index===0} onClick={()=>moveAuroraEffect(layer.id,-1)}>↑</button><button className="nx-hbtn !min-h-7 !px-2" disabled={index===(selected?.effects?.length??0)-1} onClick={()=>moveAuroraEffect(layer.id,1)}>↓</button><button className="nx-hbtn !min-h-7 !px-2" onClick={()=>updateClip(selected!.id,{effects:(selected!.effects??[]).filter(item=>item.id!==layer.id)})}>×</button></div><div className="mt-2 grid grid-cols-2 gap-2"><label className="text-[9px] text-slate-400">Intensity <b>{layer.intensity.toFixed(2)}</b><input className="block w-full" type="range" min="0" max="2" step=".01" value={layer.intensity} onChange={e=>updateAuroraEffect(layer.id,{intensity:Number(e.target.value)})}/></label><label className="text-[9px] text-slate-400">Opacity <b>{Math.round(layer.opacity*100)}%</b><input className="block w-full" type="range" min="0" max="1" step=".01" value={layer.opacity} onChange={e=>updateAuroraEffect(layer.id,{opacity:Number(e.target.value)})}/></label></div></div>)}</div></div>}
            {adjustTab==="decorations"&&<div className="grid gap-2"><p className="text-[10px] text-slate-400">Add a sticker to the canvas</p><div className="grid grid-cols-4 gap-2">{["✨","🌟","💫","🔥","❤️","🎉","🌈","⚡","🎄","💎","🎬","👑"].map(symbol=><button key={symbol} className="rounded-xl border border-white/10 bg-white/[0.05] p-3 text-2xl" onClick={()=>addDecoration(symbol)}>{symbol}</button>)}</div><p className="text-[10px] text-slate-500">Stickers are editable text-track layers. Select them to change size, color and position.</p><p className="pt-2 text-[10px] font-bold text-slate-300">Decorative frames</p><div className="grid grid-cols-2 gap-2">{[{label:"No frame",value:"none"},{label:"Neon glow",value:"neon"},{label:"Gold edge",value:"gold"},{label:"Film border",value:"film"},{label:"Polaroid",value:"polaroid"}].map(item=><button key={item.value} disabled={!selected||selected.track!=="video"} className="nx-hbtn" onClick={()=>selected&&updateClip(selected.id,{frame:item.value as Clip["frame"]})}>{item.label}</button>)}</div></div>}
            {adjustTab==="presets"&&<div className="grid gap-2"><p className="text-[10px] text-slate-400">Creative looks</p><div className="grid grid-cols-2 gap-1">{([{label:"Cinematic",patch:{contrast:1.18,saturation:1.08,brightness:.96,effect:"warm" as const}},{label:"Vivid",patch:{contrast:1.12,saturation:1.35,effect:"vivid" as const}},{label:"Noir",patch:{contrast:1.3,saturation:.1,effect:"mono" as const}},{label:"Dreamscape",patch:{brightness:1.08,saturation:1.18,effect:"dream" as const}},{label:"Neon night",patch:{contrast:1.2,saturation:1.3,effect:"glow" as const}},{label:"Vintage 90s",patch:{contrast:1.12,saturation:.82,effect:"vintage" as const}},{label:"Arctic",patch:{contrast:1.08,saturation:1.1,effect:"cool" as const}}]).map(p=><button key={p.label} className="nx-hbtn" disabled={!selected||selected.track!=="video"} onClick={()=>selected&&updateClip(selected.id,p.patch)}>{p.label}</button>)}</div></div>}
            <div className="nx-panel-foot"><button onClick={()=>selected&&updateClip(selected.id,{scale:1,rotation:0,brightness:1,contrast:1,saturation:1,effect:"none",mask:"none",motion:"none",transition:"none"})}><RotateCcw className="mr-1 inline h-3 w-3"/>Reset</button><button onClick={()=>{if(selected)setClips(v=>v.map(clip=>clip.track===selected.track?{...clip,...selected}:clip))}}>Apply to All ✓</button></div>
          </div>
        </section>}
      </>:<section className="nx-card min-h-0 overflow-auto p-4"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-black">{tab==="templates"?"Template deck":tab==="ideas"?"Ideas & concepts":tab==="inspiration"?"Creative inspiration":tab==="camera"?"Camera studio":"Studio insights"}</h2><p className="text-[10px] text-slate-500">Fast-start looks · locally applied · fully editable</p></div><button className="nx-hbtn" onClick={()=>setTab("edit")}><ArrowLeft className="h-3 w-3"/>Editor</button></div>
        {tab==="templates"&&<div className="grid gap-3"><div className="rounded-xl border border-violet-300/20 bg-gradient-to-br from-violet-950/55 via-slate-950/60 to-cyan-950/40 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[9px] font-black tracking-[.2em] text-violet-200">MY OFFLINE TEMPLATE VAULT</p><h3 className="mt-1 text-xs font-black">Save your signature look</h3><p className="mt-1 text-[10px] text-slate-400">Save the selected clip's color, motion, frame, transitions, caption style and Aurora layers.</p></div><span className="rounded-full border border-white/15 px-2 py-1 text-[8px] font-bold">{savedTemplates.length}/24</span></div><input ref={templateFileRef} type="file" accept=".json,application/json" className="hidden" onChange={(event)=>void importTemplatePack(event)}/><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input value={templateName} onChange={(event)=>setTemplateName(event.target.value)} maxLength={36} placeholder="Name your look (optional)" aria-label="Personal template name" className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-[11px] text-white outline-none placeholder:text-slate-500 focus:border-violet-300/60"/><button className="nx-hbtn nx-hprimary !h-9" disabled={!templatesReady||templateBusy||savedTemplates.length>=24||!clips.some(clip=>clip.track==="video"&&clip.assetUrl)} onClick={()=>void saveCurrentTemplate()}><Save className="h-3.5 w-3.5"/>{!templatesReady?"Loading vault…":templateBusy?"Saving…":"Save selected clip look"}</button></div><div className="mt-2 flex flex-wrap gap-2"><button className="nx-hbtn !h-8" disabled={!templatesReady||templateBusy||savedTemplates.length===0} onClick={exportTemplatePack}><Download className="h-3 w-3"/>Export pack</button><button className="nx-hbtn !h-8" disabled={!templatesReady||templateBusy||savedTemplates.length>=24} onClick={()=>templateFileRef.current?.click()}><FolderOpen className="h-3 w-3"/>Import pack</button><span className="self-center text-[9px] text-slate-500">{savedTemplates.length===24?"Vault full · delete a look before importing more.":"JSON backup · no media files included"}</span></div><p className="mt-2 text-[9px] text-slate-500">{isOnline?"Saved presets stay on this device and are available offline.":"Offline vault active · personal templates save directly to this device."} {savedTemplates.length===24?"Vault full · delete a saved look to add another.":""}</p></div><div className="rounded-xl border border-cyan-300/20 bg-gradient-to-r from-cyan-950/70 via-violet-950/50 to-fuchsia-950/40 p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-[9px] font-black tracking-[.22em] text-cyan-200">NEXORA · CREATIVE DECK</p><h3 className="mt-1 text-base font-black">Make the first cut legendary.</h3><p className="mt-1 text-[10px] text-slate-300">One tap applies color, motion, transitions, frames and timed title cards to your imported clips.</p></div><span className="rounded-full border border-white/15 px-2 py-1 text-[9px] font-bold">{EDIT_TEMPLATES.length + savedTemplates.length} LOOKS · {savedTemplates.length} SAVED</span></div><p className="mt-2 text-[9px] text-slate-400">{isOnline?"Templates work on this device and can be used without cloud sync.":"Offline ready · templates, local media and drafts work on this device. AI Assist and cloud sync need internet."}</p></div><div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{[...savedTemplates,...EDIT_TEMPLATES].map((template,index)=><article key={template.id} className="overflow-hidden rounded-xl border border-white/10 bg-[#14141b]"><div className="relative flex h-24 items-end p-3" style={{background:template.gradient}}><span className="rounded-md border border-white/25 bg-black/35 px-2 py-1 text-[8px] font-black tracking-[.18em]">{template.category}</span><span className="absolute right-3 top-3 text-2xl font-black text-white/45">{String(index+1).padStart(2,"0")}</span><div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/40 to-transparent"/></div><div className="p-3"><h3 className="text-xs font-black">{template.name}</h3><p className="mt-1 min-h-8 text-[10px] leading-relaxed text-slate-400">{template.description}</p><div className="mt-2 flex flex-wrap gap-1"><span className="rounded bg-white/[.06] px-2 py-1 text-[8px] text-slate-300">{template.effect}</span><span className="rounded bg-white/[.06] px-2 py-1 text-[8px] text-slate-300">{template.motion}</span><span className="rounded bg-white/[.06] px-2 py-1 text-[8px] text-slate-300">{template.transition}</span>{template.effectLayers?.length ? <span className="rounded bg-cyan-400/10 px-2 py-1 text-[8px] text-cyan-200">{template.effectLayers.length} FX LAYERS</span> : null}</div><div className="mt-3 flex gap-2"><button className="nx-hbtn nx-hprimary min-w-0 flex-1 !h-9" onClick={()=>applyEditTemplate(template)}><Sparkles className="h-3.5 w-3.5"/>Apply</button>{template.custom&&<button className="nx-hbtn !h-9" disabled={templateBusy} title="Delete saved template" aria-label={"Delete "+template.name} onClick={()=>void deleteSavedTemplate(template.id)}><Trash2 className="h-3.5 w-3.5"/></button>}</div></div></article>)}</div><p className="text-[9px] text-slate-500">Templates do not download stock media or require an account. Your imported footage stays on the timeline; you can change every applied setting afterwards. Personal presets are stored in IndexedDB on this device and are not automatically synced to other devices.</p></div>}
        {tab==="ideas"&&<div className="grid gap-2">{ideas.map((idea,i)=><article key={i} className="rounded-xl border border-white/10 p-3"><b>{idea.title}</b><p className="mt-1 text-xs text-slate-400">{idea.note}</p></article>)}<button className="nx-hbtn w-fit" onClick={()=>setIdeas(v=>[{title:"New Reel concept",note:"Hook · story · payoff · call to action."},...v])}><Plus className="h-3 w-3"/>New idea</button></div>}
        {tab==="inspiration"&&<div className="grid grid-cols-2 gap-2">{["Fast-cut story opener","Split-screen comparison","Beat-synced montage","Minimal product showcase"].map(name=><button key={name} className="rounded-xl border border-white/10 p-3 text-left" onClick={()=>{setTab("edit");setCaptionText(name);setAdjustTab("caption")}}><Sparkles className="mb-2 h-4 w-4 text-cyan-300"/><b className="text-xs">{name}</b></button>)}</div>}
        {tab==="camera"&&<div className="grid gap-2"><video ref={cameraRef} autoPlay muted playsInline className="max-h-[55dvh] w-full rounded-xl bg-black object-contain"/><p className="text-xs text-slate-400">{cameraStatus}</p><div className="flex flex-wrap gap-2"><button className="nx-hbtn" onClick={enableCamera}><Camera className="h-3 w-3"/>Enable camera</button><button className="nx-hbtn" disabled={!cameraStream} onClick={recordCamera}>Record / stop</button><button className="nx-hbtn" disabled={!cameraStream} onClick={()=>{cameraStream?.getTracks().forEach(t=>t.stop());setCameraStream(null);setCameraStatus("Camera is off")}}>Turn off</button></div></div>}
        {tab==="insights"&&<div className="grid grid-cols-3 gap-2">{[{label:"Clips",value:clips.length},{label:"Slides",value:slides.length},{label:"Duration",value:DURATION+"s"}].map(item=><article key={item.label} className="rounded-xl border border-white/10 p-3"><p className="text-[9px] text-slate-500">{item.label}</p><b className="text-xl text-cyan-200">{item.value}</b></article>)}</div>}
      </section>}
      {exportReviewOpen&&renderedBlob&&<section className="fixed inset-0 z-[120] flex flex-col bg-[#07070b] p-4 text-white" aria-label="Save rendered content"><header className="flex items-center justify-between border-b border-white/10 pb-3"><button className="nx-hbtn" onClick={()=>setExportReviewOpen(false)}><ArrowLeft className="h-4 w-4"/>Back to editor</button><div className="text-right"><b className="text-sm">Save your creation</b><p className="text-[10px] text-slate-400">{ratio} · {renderedName}</p></div></header><div className="flex min-h-0 flex-1 items-center justify-center py-3"><div className="relative flex h-full w-full max-w-md items-center justify-center overflow-hidden rounded-2xl border-2 border-cyan-300/70 bg-black p-2" style={{aspectRatio:ratio.replace(":"," / ")}}>{renderedBlob.type.startsWith("image/")?<img src={renderedPreviewUrl??undefined} alt="Rendered photo preview" className="max-h-full max-w-full object-contain"/>:<video src={renderedPreviewUrl??undefined} controls playsInline className="max-h-full max-w-full object-contain"/>}</div></div><div className="grid w-full max-w-md grid-cols-2 gap-2 self-center pb-[env(safe-area-inset-bottom)]"><button className="nx-hbtn !h-12" onClick={()=>void shareRenderedVideo()}><Share2 className="h-4 w-4"/>Share to apps</button><button className="nx-hbtn nx-hprimary !h-12" onClick={()=>{saveRenderedToDevice();setExportReviewOpen(false);setRenderedBlob(null);setRenderedName("nexora-edits-render.webm");for(const url of new Set(Object.values(assets.current)))URL.revokeObjectURL(url);assets.current={};void clearProjectSnapshot().catch(()=>undefined);setClips([]);setSelectedId(null);setPlayhead(0);setPlaying(false);setCropMode(false);setInspectorOpen(false);try{localStorage.removeItem(STORE)}catch{/* Project data has already been cleared from IndexedDB. */}}}><Download className="h-4 w-4"/>Save to device</button></div><p className="mt-2 text-center text-[10px] text-slate-500">Share opens your device share sheet for compatible apps including WhatsApp, TikTok, Instagram, Facebook, YouTube and email.</p></section>}
      <nav className="nx-edit-tools" aria-label="Editing tools">
        <button onClick={splitSelected} disabled={!selected}><Scissors/><span>Split</span></button>
        <button onClick={()=>{if(selected?.track==="video"){setPlayhead(selected.start);setCropMode(v=>!v);setInspectorOpen(false)}else if(activeVideo){setCropMode(v=>!v);setInspectorOpen(false)}else toast.info("Select a photo or video clip first.")}} className={cropMode?"active":""}><Crop/><span>Crop</span></button>
        <button onClick={()=>openInspector("transform")} className={inspectorOpen&&adjustTab==="transform"?"active":""}><Settings2/><span>Transform</span></button>
        <button onClick={()=>openInspector("motion")} className={inspectorOpen&&adjustTab==="motion"?"active":""}><Sparkles/><span>AI Motion</span></button>
        <button onClick={()=>openInspector("color")} className={inspectorOpen&&adjustTab==="color"?"active":""}><Settings2/><span>Color</span></button>
        <button onClick={()=>openInspector("mask")} className={inspectorOpen&&adjustTab==="mask"?"active":""}><Clapperboard/><span>Mask</span></button>
        <button onClick={()=>openInspector("caption")} className={inspectorOpen&&adjustTab==="caption"?"active":""}><Captions/><span>Captions</span></button>
        <button onClick={()=>openInspector("audio")} className={inspectorOpen&&adjustTab==="audio"?"active":""}><AudioLines/><span>Audio</span></button>
        <button onClick={()=>openInspector("fx")} className={inspectorOpen&&adjustTab==="fx"?"active":""}><WandSparkles/><span>Effects</span></button>
        <button onClick={()=>openInspector("presets")} className={inspectorOpen&&adjustTab==="presets"?"active":""}><Sparkles/><span>Filters</span></button>
        <button onClick={()=>openInspector("decorations")} className={inspectorOpen&&adjustTab==="decorations"?"active":""}><Sticker/><span>Decor</span></button>
        <button onClick={duplicateSelected} disabled={!selected}><Copy/><span>Duplicate</span></button>
        <button onClick={deleteSelected} disabled={!selected}><Trash2/><span>Delete</span></button>
      </nav>
    </main>
  );
}