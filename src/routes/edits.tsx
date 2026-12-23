import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  ArrowLeft, AudioLines, Camera, Captions, Clapperboard, Copy, Download,
  Film, FolderOpen, Lightbulb, Pause, Play, Plus, Scissors, Settings2,
  Sparkles, Trash2, WandSparkles, X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { uploadAccountStorageFile } from "@/lib/account-storage-upload";

export const Route = createFileRoute("/edits")({
  head: () => ({
    meta: [
      { title: "NEXORA Edits — Creator Studio" },
      { name: "description", content: "Create and edit Reels, videos and carousels in NEXORA Edits." },
    ],
  }),
  component: EditsMiniApp,
});

type Track = "video" | "adjustment" | "caption" | "audio";
type Clip = {
  id: string; track: Track; title: string; start: number; duration: number;
  assetUrl?: string; assetKind?: "video" | "image" | "audio";
  brightness?: number; contrast?: number; saturation?: number; volume?: number;
  text?: string; scale?: number; rotation?: number; assetKey?: string;
  effect?: "none" | "mono" | "sepia" | "blur" | "vivid";
  mask?: "none" | "circle" | "diamond" | "rounded";
  motion?: "none" | "zoom-in" | "zoom-out" | "rotate";
  transition?: "none" | "fade" | "flash";
};
type Slide = { id: string; title: string; note: string };

const DURATION = 30;
const STORE = "nexora-edits-mini-v1";
const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const MEDIA_DB = "nexora-edits-media-v1";
const CLOUD_PROJECT_KEY = "nexora-edits-cloud-project-id";
function mediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEDIA_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("assets");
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
const initialClips: Clip[] = [
  { id: "clip-intro", track: "video", title: "Your first clip", start: 0, duration: 8, brightness: 1, contrast: 1, saturation: 1, scale: 1, rotation: 0 },
  { id: "clip-caption", track: "caption", title: "Opening caption", start: 0.5, duration: 4, text: "Your story starts here" },
];
const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] px-3 text-[11px] font-bold text-slate-100 transition hover:border-cyan-300/40 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";
const primary = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 via-violet-500 to-fuchsia-500 px-3 text-[11px] font-extrabold text-white shadow-lg shadow-violet-950/30 transition hover:brightness-110 disabled:opacity-40";

function EditsMiniApp() {
  const [tab, setTab] = useState<"edit" | "ideas" | "inspiration" | "camera" | "insights">("edit");
  const [clips, setClips] = useState<Clip[]>(initialClips);
  const [selectedId, setSelectedId] = useState<string | null>("clip-intro");
  const [playhead, setPlayhead] = useState(0);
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
  const [adjustTab, setAdjustTab] = useState<"transform" | "color" | "caption" | "audio">("transform");
  const trimDrag = useRef<{ id: string; edge: "start" | "end"; x: number; start: number; duration: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<string | null>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRecorder = useRef<MediaRecorder | null>(null);
  const cameraChunks = useRef<Blob[]>([]);
  const assets = useRef<Record<string, string>>({});
  const selected = clips.find((clip) => clip.id === selectedId) ?? null;
  const activeVideo = useMemo(() => clips.find((clip) => clip.track === "video" && playhead >= clip.start && playhead <= clip.start + clip.duration && clip.assetUrl), [clips, playhead]);
  const activeCaption = clips.find((clip) => clip.track === "caption" && playhead >= clip.start && playhead <= clip.start + clip.duration);
  const activeAdjustment = clips.find((clip) => clip.track === "adjustment" && playhead >= clip.start && playhead <= clip.start + clip.duration);

  useEffect(() => {
    void (async () => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const parsed = JSON.parse(raw) as { clips?: Clip[]; ratio?: string; slides?: Slide[]; ideas?: typeof ideas };
        if (parsed.clips?.length) {
          const restored = await Promise.all(parsed.clips.map(async (clip) => {
            if (!clip.assetKey) return { ...clip, assetUrl: undefined };
            try { const blob = await readMedia(clip.assetKey); if (!blob) return { ...clip, assetUrl: undefined };
              const url = URL.createObjectURL(blob); assets.current[clip.id] = url; return { ...clip, assetUrl: url };
            } catch { return { ...clip, assetUrl: undefined }; }
          }));
          setClips(restored);
        }
        if (parsed.ratio) setRatio(parsed.ratio);
        if (parsed.slides) setSlides(parsed.slides);
        if (parsed.ideas) setIdeas(parsed.ideas);
      }
    } catch { /* keep a clean starter project */ }
    })();
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const drag = trimDrag.current; if (!drag) return;
      const delta = (event.clientX - drag.x) / 560 * DURATION;
      setClips((current) => current.map((clip) => {
        if (clip.id !== drag.id) return clip;
        if (drag.edge === "start") { const start = Math.max(0, Math.min(drag.start + drag.duration - 0.25, drag.start + delta)); return { ...clip, start, duration: drag.start + drag.duration - start }; }
        return { ...clip, duration: Math.max(0.25, Math.min(DURATION - drag.start, drag.duration + delta)) };
      }));
    };
    const stop = () => { trimDrag.current = null; };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setPlayhead((time) => time >= DURATION ? 0 : Math.min(DURATION, time + 0.1)), 100);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    const video = previewRef.current;
    if (!video || !activeVideo?.assetUrl) return;
    const localTime = Math.max(0, playhead - activeVideo.start);
    if (Number.isFinite(video.duration) && Math.abs(video.currentTime - localTime) > 0.45) {
      try { video.currentTime = Math.min(localTime, video.duration || localTime); } catch { /* metadata not ready */ }
    }
    if (playing) void video.play().catch(() => setPlaying(false));
    else video.pause();
  }, [activeVideo, playhead, playing]);

  useEffect(() => {
    if (cameraRef.current && cameraStream) cameraRef.current.srcObject = cameraStream;
  }, [cameraStream, tab]);

  useEffect(() => () => {
    Object.values(assets.current).forEach((url) => URL.revokeObjectURL(url));
    cameraStream?.getTracks().forEach((track) => track.stop());
  }, [cameraStream]);

  const persist = (nextClips = clips) => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ clips: nextClips.map(({ assetUrl: _url, ...clip }) => clip), ratio, slides, ideas, savedAt: new Date().toISOString() }));
      setSavedAt(new Date().toLocaleTimeString());
    } catch { toast.error("Could not save this draft on the device."); }
  };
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
      localStorage.setItem(CLOUD_PROJECT_KEY, data.id);
      localStorage.setItem(STORE, JSON.stringify({ clips: restored.map(({ assetUrl: _url, ...clip }) => clip), ratio: project.ratio ?? ratio, slides: project.slides ?? slides, ideas: project.ideas ?? ideas, savedAt: data.updated_at }));
      setCloudStatus("Restored from cloud");
      toast.success("Cloud project restored with its available source media.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cloud restore failed.");
    } finally { setCloudBusy(false); }
  };
  const updateClip = (id: string, patch: Partial<Clip>) => setClips((current) => current.map((clip) => clip.id === id ? { ...clip, ...patch } : clip));
  const importFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    const additions: Clip[] = [];
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const id = uid();
      assets.current[id] = url;
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : null;
      if (!kind) { URL.revokeObjectURL(url); delete assets.current[id]; continue; }
      void storeMedia(id, file).catch(() => toast.error("Media is available this session, but browser storage could not save it."));
      additions.push({
        id, assetKey: id, track: kind === "audio" ? "audio" : "video", title: file.name,
        start: playhead, duration: kind === "image" ? 5 : 8,
        assetUrl: url, assetKind: kind, volume: 0.85, brightness: 1, contrast: 1, saturation: 1, scale: 1, rotation: 0,
      });
    }
    if (additions.length) {
      setClips((current) => [...current, ...additions]);
      setSelectedId(additions[0].id);
      toast.success(`Imported ${additions.length} media item(s)`);
    } else toast.error("Choose an image, video or audio file.");
    event.target.value = "";
  };
  const deleteSelected = () => {
    if (!selected) return;
    const next = clips.filter((clip) => clip.id !== selected.id);
    setClips(next); setSelectedId(next[0]?.id ?? null); persist(next);
    toast.success("Clip removed from timeline");
  };
  const splitSelected = () => {
    if (!selected || selected.track === "caption" || selected.track === "audio") return toast.error("Select a video or adjustment clip to split.");
    const offset = playhead - selected.start;
    if (offset < 0.25 || offset > selected.duration - 0.25) return toast.error("Move the playhead inside the selected clip.");
    const right: Clip = { ...selected, id: uid(), title: selected.title + " · split", start: playhead, duration: selected.duration - offset };
    const next = clips.map((clip) => clip.id === selected.id ? { ...clip, duration: offset } : clip).concat(right);
    setClips(next); setSelectedId(right.id); persist(next); toast.success("Clip split at the playhead");
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const copy = { ...selected, id: uid(), title: selected.title + " copy", start: Math.min(DURATION - 0.5, selected.start + selected.duration) };
    const next = [...clips, copy]; setClips(next); setSelectedId(copy.id); persist(next); toast.success("Clip duplicated");
  };
  const newProject = () => {
    setPlaying(false); setPlayhead(0); setClips([]); setSelectedId(null); setSlides([]);
    localStorage.removeItem(STORE); setSavedAt(null); toast.success("New empty project created");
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
  const renderVideo = async () => {
    if (exporting) return;
    const videoClips = clips.filter((clip) => clip.track === "video" && clip.assetUrl);
    if (!videoClips.length) return toast.error("Import at least one video or image before rendering.");
    if (!HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) return toast.error("This browser does not support rendered video export.");
    setExporting(true);
    try {
      const canvas = document.createElement("canvas"); canvas.width = 720; canvas.height = 1280;
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Canvas rendering is unavailable.");
      const stream = canvas.captureStream(30);
      const audioContext = new AudioContext();
      const audioDestination = audioContext.createMediaStreamDestination();
      stream.addTrack(audioDestination.stream.getAudioTracks()[0]);
      const audioSources: AudioBufferSourceNode[] = [];
      try {
        const audioClips = clips.filter((item) => item.track === "audio" && item.assetUrl);
        for (const audioClip of audioClips) {
          const response = await fetch(audioClip.assetUrl!);
          const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
          const source = audioContext.createBufferSource();
          const gain = audioContext.createGain();
          source.buffer = buffer;
          gain.gain.value = Math.max(0, Math.min(1, audioClip.volume ?? 0.85));
          source.connect(gain).connect(audioDestination);
          const available = Math.max(0, Math.min(audioClip.duration, buffer.duration));
          if (available > 0 && audioClip.start < DURATION) { source.start(audioContext.currentTime + 0.12 + Math.max(0, audioClip.start), 0, Math.min(available, DURATION - audioClip.start)); audioSources.push(source); }
        }
      } catch (audioError) {
        await audioContext.close();
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("Could not decode one of the timeline audio clips. Try WAV, MP3 or AAC.");
      }
      const mimeCandidates = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp9", "video/webm"];
      const mime = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
      if (!mime) { await audioContext.close(); stream.getTracks().forEach((track) => track.stop()); throw new Error("This browser has no supported MP4 or WebM recording format."); }
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5000000 });
      const chunks: Blob[] = []; recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const done = new Promise<Blob>((resolve, reject) => { recorder.onstop = () => resolve(new Blob(chunks, { type: mime })); recorder.onerror = () => reject(new Error("The browser stopped the render unexpectedly.")); });
      const sources = new Map<string, HTMLImageElement | HTMLVideoElement>();
      for (const clip of videoClips) {
        if (!clip.assetUrl) continue;
        if (clip.assetKind === "image") { const image = new Image(); image.src = clip.assetUrl; await new Promise<void>((resolve) => { image.onload = () => resolve(); image.onerror = () => resolve(); }); sources.set(clip.id, image); }
        else { const video = document.createElement("video"); video.src = clip.assetUrl; video.muted = true; video.playsInline = true; video.preload = "auto"; await new Promise<void>((resolve) => { video.onloadedmetadata = () => resolve(); video.onerror = () => resolve(); }); sources.set(clip.id, video); }
      }
      recorder.start(); const started = performance.now();
      await new Promise<void>((resolve) => {
        const draw = () => {
          const time = Math.min(DURATION, (performance.now() - started) / 1000);
          const clip = videoClips.find((item) => time >= item.start && time < item.start + item.duration);
          const fx = clips.find((item) => item.track === "adjustment" && time >= item.start && time < item.start + item.duration);
          const caption = clips.find((item) => item.track === "caption" && time >= item.start && time < item.start + item.duration);
          ctx.save(); ctx.fillStyle = "#05040a"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          const effect = clip?.effect ?? "none";
          const effectFilter = effect === "mono" ? " grayscale(1)" : effect === "sepia" ? " sepia(1)" : effect === "blur" ? " blur(5px)" : effect === "vivid" ? " saturate(1.7)" : "";
          ctx.filter = "brightness(" + (fx?.brightness ?? 1) + ") contrast(" + (fx?.contrast ?? 1) + ") saturate(" + (fx?.saturation ?? 1) + ")" + effectFilter;
          const source = clip ? sources.get(clip.id) : undefined;
          if (source) {
            const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
            const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
            if (sw > 0 && sh > 0) {
              if (source instanceof HTMLVideoElement) { const local = Math.max(0, time - clip!.start); if (Math.abs(source.currentTime - local) > 0.3 && local < (source.duration || local + 1)) source.currentTime = local; if (source.paused) void source.play().catch(() => undefined); }
              const progress = clip ? Math.max(0, Math.min(1, (time - clip.start) / Math.max(0.25, clip.duration))) : 0;
              const motionScale = clip?.motion === "zoom-in" ? 1 + progress * 0.35 : clip?.motion === "zoom-out" ? 1.35 - progress * 0.35 : 1;
              const motionRotation = clip?.motion === "rotate" ? progress * 360 : 0;
              const fit = Math.min(canvas.width / sw, canvas.height / sh) * (clip?.scale ?? 1) * motionScale;
              const fade = clip?.transition === "fade" ? Math.min(1, progress / 0.6) : clip?.transition === "flash" && progress < 0.12 ? 0.35 : 1;
              ctx.globalAlpha = fade;
              ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(((clip?.rotation ?? 0) + motionRotation) * Math.PI / 180);
              if (clip?.mask === "circle") { ctx.beginPath(); ctx.arc(0, 0, Math.min(canvas.width, canvas.height) * 0.48, 0, Math.PI * 2); ctx.clip(); }
              else if (clip?.mask === "diamond") { ctx.beginPath(); ctx.moveTo(0, -canvas.height * 0.48); ctx.lineTo(canvas.width * 0.48, 0); ctx.lineTo(0, canvas.height * 0.48); ctx.lineTo(-canvas.width * 0.48, 0); ctx.closePath(); ctx.clip(); }
              else if (clip?.mask === "rounded") { const w = canvas.width * 0.92, h = canvas.height * 0.92; ctx.beginPath(); ctx.roundRect(-w/2, -h/2, w, h, 70); ctx.clip(); }
              ctx.drawImage(source, -sw * fit / 2, -sh * fit / 2, sw * fit, sh * fit);
            }
          }
          ctx.restore();
          if (caption?.text) { ctx.fillStyle = "rgba(0,0,0,.72)"; ctx.fillRect(35, 1050, 650, 120); ctx.fillStyle = "#fff"; ctx.font = "bold 42px system-ui"; ctx.textAlign = "center"; ctx.fillText(caption.text.slice(0, 48), 360, 1120, 620); }
          if (time >= DURATION) resolve(); else requestAnimationFrame(draw);
        }; requestAnimationFrame(draw);
      });
      recorder.stop(); const blob = await done; const url = URL.createObjectURL(blob);
      const extension = mime.startsWith("video/mp4") ? "mp4" : "webm";
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `nexora-edits-render.${extension}`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000); stream.getTracks().forEach((track) => track.stop());
      audioSources.forEach((source) => { try { source.stop(); } catch { /* already ended */ } });
      await audioContext.close();
      toast.success(`Rendered video exported as ${extension.toUpperCase()} with timeline audio.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Video render failed."); }
    finally { setExporting(false); }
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
      setClips((current) => [...current, { id, track: "video", title: "Camera recording.webm", start: playhead, duration: 8, assetUrl: url, assetKind: "video", scale: 1, rotation: 0 }]);
      setSelectedId(id); setCameraStatus("Recording added to timeline"); toast.success("Camera recording added");
    };
    cameraRecorder.current = recorder; recorder.start(); setCameraStatus("Recording…");
  };
  const addSlide = () => setSlides((current) => [...current, { id: uid(), title: `Slide ${current.length + 1}`, note: "Tap to select" }]);

  const tracks: { key: Track; label: string; color: string }[] = [
    { key: "video", label: "VIDEO", color: "bg-cyan-500/20 border-cyan-300/40" },
    { key: "adjustment", label: "FX", color: "bg-amber-500/20 border-amber-300/40" },
    { key: "caption", label: "TEXT", color: "bg-violet-500/20 border-violet-300/40" },
    { key: "audio", label: "AUDIO", color: "bg-emerald-500/20 border-emerald-300/40" },
  ];

  return (
    <main className="min-h-[100dvh] bg-[#07050f] text-slate-100">
      <div className="mx-auto max-w-[1440px]">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-violet-300/15 bg-[#0b0815]/95 px-3 py-2.5 backdrop-blur-xl sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/hub" aria-label="Back to Tools and Services" className={button}><ArrowLeft className="h-4 w-4" /></Link>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 via-pink-500 to-violet-600"><Clapperboard className="h-5 w-5 text-white" /></span>
            <div className="min-w-0"><h1 className="truncate text-sm font-black tracking-wide">NEXORA <span className="text-cyan-300">EDITS</span></h1><p className="text-[9px] text-slate-500">Creator editing studio · independent mini-app</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input ref={fileRef} type="file" accept="video/*,image/*,audio/*" multiple className="hidden" onChange={importFiles} />
            <button className={button} onClick={() => fileRef.current?.click()}><Plus className="h-3.5 w-3.5" /> Import</button>
            <button className={button} onClick={() => persist()}><FolderOpen className="h-3.5 w-3.5" /> Save draft</button>
            <button className={button} disabled={cloudBusy} onClick={() => void syncCloudProject()}>{cloudBusy ? "Syncing…" : "Sync cloud"}</button>
            <button className={button} disabled={cloudBusy} onClick={() => void restoreCloudProject()}>Restore cloud</button>
            <button className={button} onClick={exportProject}><Download className="h-3.5 w-3.5" /> Project JSON</button><button className={primary} disabled={exporting} onClick={() => void renderVideo()}><Film className="h-3.5 w-3.5" /> {exporting ? "Rendering…" : "Render video"}</button>
          </div>
        </header>

        <nav className="flex gap-1.5 overflow-x-auto border-b border-white/10 bg-[#100b1d] px-3 py-2 scrollbar-none">
          {([{ id: "edit", label: "Editor", icon: Film }, { id: "ideas", label: "Ideas", icon: Lightbulb }, { id: "inspiration", label: "Inspiration", icon: Sparkles }, { id: "camera", label: "Camera", icon: Camera }, { id: "insights", label: "Insights", icon: Settings2 }] as const).map((item) => {
            const Icon = item.icon; return <button key={item.id} onClick={() => setTab(item.id)} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[11px] font-bold ${tab === item.id ? "border-cyan-300/40 bg-violet-400/20 text-white" : "border-white/10 bg-white/[0.03] text-slate-400"}`}><Icon className="h-3.5 w-3.5" />{item.label}</button>;
          })}
        </nav>

        {tab === "edit" && <div className="grid gap-3 p-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,.75fr)] sm:p-5">
          <section className="min-w-0 space-y-3">
            <div className="rounded-2xl border border-violet-300/15 bg-[#110c21] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Preview · {ratio}</span>
                <div className="flex gap-1">{["9:16", "4:5", "1:1", "16:9"].map((value) => <button key={value} onClick={() => setRatio(value)} className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${ratio === value ? "border-cyan-300/50 bg-cyan-400/15 text-white" : "border-white/10 text-slate-500"}`}>{value}</button>)}</div>
              </div>
              <div className="mx-auto grid max-h-[min(58vh,620px)] min-h-[260px] w-full max-w-[440px] place-items-center overflow-hidden rounded-xl border border-white/10 bg-black" style={{ aspectRatio: ratio.replace(":", " / "), filter: `brightness(${activeAdjustment?.brightness ?? 1}) contrast(${activeAdjustment?.contrast ?? 1}) saturate(${activeAdjustment?.saturation ?? 1})` }}>
                {activeVideo?.assetKind === "video" && activeVideo.assetUrl ? <video ref={previewRef} src={activeVideo.assetUrl} playsInline muted className="h-full w-full object-contain" /> : activeVideo?.assetKind === "image" && activeVideo.assetUrl ? <img src={activeVideo.assetUrl} alt={activeVideo.title} className="h-full w-full object-contain" /> : <div className="px-6 text-center"><div className="mx-auto mb-3 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-violet-500/30 to-cyan-500/20"><Film className="h-8 w-8 text-cyan-200" /></div><p className="text-sm font-bold">{activeVideo?.title ?? "Your preview appears here"}</p><p className="mt-1 text-[10px] text-slate-500">Import a video or image to begin editing.</p></div>}
                {activeCaption?.text && <div className="absolute bottom-8 left-4 right-4 rounded-lg bg-black/70 px-3 py-2 text-center text-sm font-black text-white">{activeCaption.text}</div>}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <button className={primary} onClick={() => setPlaying((value) => !value)}>{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{playing ? "Pause" : "Play"}</button>
                  <button className={button} onClick={splitSelected} disabled={!selected}><Scissors className="h-3.5 w-3.5" />Split</button>
                  <button className={button} onClick={duplicateSelected} disabled={!selected}><Copy className="h-3.5 w-3.5" />Duplicate</button>
                  <button className={button} onClick={deleteSelected} disabled={!selected}><Trash2 className="h-3.5 w-3.5" />Delete</button>
                </div>
                <span className="font-mono text-[10px] text-cyan-200">{playhead.toFixed(1)}s / {DURATION}s</span>
              </div>
              <input aria-label="Timeline playhead" type="range" min="0" max={DURATION} step="0.1" value={playhead} onChange={(event) => setPlayhead(Number(event.target.value))} className="mt-3 w-full accent-cyan-400" />
            </div>

            <div className="overflow-hidden rounded-2xl border border-violet-300/15 bg-[#0d0919] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xs font-extrabold">Timeline</h2><p className="text-[9px] text-slate-500">Select a clip, then position the playhead to split.</p></div><button className={button} onClick={newProject}><Plus className="h-3 w-3" /> New project</button></div>
              <div className="mb-2 flex min-w-[560px] justify-between border-b border-white/10 pb-1 pl-12 pr-1 font-mono text-[9px] text-slate-500">{[0, 5, 10, 15, 20, 25, 30].map((n) => <button key={n} onClick={() => setPlayhead(n)}>{n}s</button>)}</div>
              <div className="space-y-1.5 overflow-x-auto">
                {tracks.map((track) => <div key={track.key} className="flex min-w-[560px] items-center gap-2"><span className="w-10 shrink-0 text-[8px] font-black tracking-wide text-slate-500">{track.label}</span><div className="relative h-10 min-w-0 flex-1 rounded-lg border border-white/[0.05] bg-white/[0.025]">
                  {clips.filter((clip) => clip.track === track.key).map((clip) => <div key={clip.id} className={`absolute inset-y-1 flex overflow-hidden rounded-md border ${track.color} ${selectedId === clip.id ? "ring-2 ring-white" : ""}`} style={{ left: `${clip.start / DURATION * 100}%`, width: `${Math.max(3, clip.duration / DURATION * 100)}%` }}><button aria-label={`Trim start of ${clip.title}`} title="Drag to trim start" className="z-10 w-3 shrink-0 touch-none cursor-ew-resize border-r border-white/40 bg-white/20" onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); trimDrag.current = { id: clip.id, edge: "start", x: event.clientX, start: clip.start, duration: clip.duration }; setSelectedId(clip.id); }} /><button onClick={() => setSelectedId(clip.id)} title={clip.title} className="min-w-0 flex-1 overflow-hidden px-1 text-left text-[9px] font-bold"><span className="block truncate">{clip.title}</span></button><button aria-label={`Trim end of ${clip.title}`} title="Drag to trim end" className="z-10 w-3 shrink-0 touch-none cursor-ew-resize border-l border-white/40 bg-white/20" onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); trimDrag.current = { id: clip.id, edge: "end", x: event.clientX, start: clip.start, duration: clip.duration }; setSelectedId(clip.id); }} /></div>)}
                  <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-cyan-300 shadow-[0_0_8px_#67e8f9]" style={{ left: `${playhead / DURATION * 100}%` }} />
                </div></div>)}
              </div>
            </div>
            <div className="rounded-2xl border border-violet-300/15 bg-[#110c21] p-3">
              <div className="mb-2 flex items-center justify-between"><h2 className="text-xs font-extrabold">Carousel slides</h2><button className={button} onClick={addSlide}><Plus className="h-3 w-3" /> Slide</button></div>
              <div className="flex gap-2 overflow-x-auto pb-1">{slides.map((slide) => <button key={slide.id} onClick={() => setSelectedSlide(slide.id)} className={`min-w-28 rounded-xl border p-2 text-left ${selectedSlide === slide.id ? "border-cyan-300/50 bg-cyan-400/10" : "border-white/10 bg-white/[0.03]"}`}><span className="block text-[10px] font-bold">{slide.title}</span><span className="mt-1 block text-[9px] text-slate-500">{slide.note}</span></button>)}</div>
            </div>
          </section>

          <aside className="min-w-0 rounded-2xl border border-violet-300/15 bg-[#110c21] p-3">
            <div className="mb-3 flex flex-wrap gap-1">{([{ id: "transform", label: "Transform" }, { id: "color", label: "Color" }, { id: "caption", label: "Captions" }, { id: "audio", label: "Audio" }] as const).map((item) => <button key={item.id} onClick={() => setAdjustTab(item.id)} className={`rounded-lg border px-2.5 py-2 text-[10px] font-bold ${adjustTab === item.id ? "border-cyan-300/40 bg-cyan-400/10 text-white" : "border-white/10 text-slate-500"}`}>{item.label}</button>)}</div>
            <div className="mb-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"><p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Selected clip</p><p className="mt-1 truncate text-xs font-extrabold">{selected?.title ?? "Nothing selected"}</p><p className="mt-1 text-[9px] text-slate-500">{selected ? `${selected.track} · ${selected.start.toFixed(1)}s · ${selected.duration.toFixed(1)}s` : "Choose a clip in the timeline."}</p></div>
            {adjustTab === "transform" && <div className="space-y-4">{(["scale", "rotation"] as const).map((key) => <label key={key} className="block text-[10px] text-slate-400"><span className="mb-1 flex justify-between font-bold"><span>{key === "scale" ? "Scale" : "Rotation"}</span><span>{key === "scale" ? (selected?.scale ?? 1).toFixed(2) + "×" : (selected?.rotation ?? 0) + "°"}</span></span><input disabled={!selected || selected.track !== "video"} type="range" min={key === "scale" ? 0.5 : -180} max={key === "scale" ? 2 : 180} step={key === "scale" ? 0.01 : 1} value={selected?.[key] ?? (key === "scale" ? 1 : 0)} onChange={(event) => selected && updateClip(selected.id, { [key]: Number(event.target.value) })} className="w-full accent-cyan-400" /></label>)}<label className="block text-[10px] text-slate-400">Motion keyframe<select disabled={!selected || selected.track !== "video"} value={selected?.motion ?? "none"} onChange={(event) => selected && updateClip(selected.id, { motion: event.target.value as Clip["motion"] })} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090611] p-2"><option value="none">None</option><option value="zoom-in">Animated zoom in</option><option value="zoom-out">Animated zoom out</option><option value="rotate">Animated rotation</option></select></label><label className="block text-[10px] text-slate-400">Clip transition<select disabled={!selected || selected.track !== "video"} value={selected?.transition ?? "none"} onChange={(event) => selected && updateClip(selected.id, { transition: event.target.value as Clip["transition"] })} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090611] p-2"><option value="none">None</option><option value="fade">Fade in</option><option value="flash">Flash in</option></select></label><label className="block text-[10px] text-slate-400">Mask shape<select disabled={!selected || selected.track !== "video"} value={selected?.mask ?? "none"} onChange={(event) => selected && updateClip(selected.id, { mask: event.target.value as Clip["mask"] })} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090611] p-2"><option value="none">None</option><option value="circle">Circle</option><option value="diamond">Diamond</option><option value="rounded">Rounded rectangle</option></select></label><label className="block text-[10px] text-slate-400">Visual effect<select disabled={!selected || selected.track !== "video"} value={selected?.effect ?? "none"} onChange={(event) => selected && updateClip(selected.id, { effect: event.target.value as Clip["effect"] })} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090611] p-2"><option value="none">Original</option><option value="mono">Black & white</option><option value="sepia">Sepia</option><option value="blur">Soft blur</option><option value="vivid">Vivid</option></select></label></div>}
            {adjustTab === "color" && <div className="space-y-4">{([{ key: "brightness", label: "Brightness" }, { key: "contrast", label: "Contrast" }, { key: "saturation", label: "Saturation" }] as const).map(({ key, label }) => <label key={key} className="block text-[10px] text-slate-400"><span className="mb-1 flex justify-between font-bold"><span>{label}</span><span>{Math.round((selected?.[key] ?? 1) * 100)}%</span></span><input disabled={!selected || selected.track !== "adjustment"} type="range" min="0" max="2" step="0.01" value={selected?.[key] ?? 1} onChange={(event) => selected && updateClip(selected.id, { [key]: Number(event.target.value) })} className="w-full accent-cyan-400" /></label>)}<button className={button} onClick={() => { const clip: Clip = { id: uid(), track: "adjustment", title: "Color adjustment", start: playhead, duration: 8, brightness: 1, contrast: 1, saturation: 1 }; setClips((current) => [...current, clip]); setSelectedId(clip.id); }}>Add adjustment layer</button></div>}
            {adjustTab === "caption" && <div className="space-y-2"><label className="block text-[10px] font-bold text-slate-400">Caption text</label><textarea value={captionText} onChange={(event) => setCaptionText(event.target.value)} rows={3} className="w-full rounded-xl border border-white/10 bg-black/20 p-3 text-xs outline-none focus:border-cyan-300/40" /><button className={primary} onClick={addCaption}><Captions className="h-3.5 w-3.5" /> Add caption to timeline</button></div>}
            {adjustTab === "audio" && <div className="space-y-3"><p className="text-[10px] text-slate-400">Import an audio file to create an audio track. Select an audio clip to adjust its volume.</p><label className="block text-[10px] text-slate-400">Volume · {Math.round((selected?.volume ?? 0.85) * 100)}%<input disabled={!selected || selected.track !== "audio"} type="range" min="0" max="1" step="0.01" value={selected?.volume ?? 0.85} onChange={(event) => selected && updateClip(selected.id, { volume: Number(event.target.value) })} className="mt-2 w-full accent-cyan-400" /></label><button className={button} onClick={() => fileRef.current?.click()}><AudioLines className="h-3.5 w-3.5" /> Import audio</button></div>}
            <div className="mt-5 border-t border-white/[0.08] pt-3"><p className="text-[9px] text-slate-500">{savedAt ? `Saved locally at ${savedAt}` : "Draft changes are held in this editor until saved."} {cloudStatus ? ` · ${cloudStatus}` : ""}</p><p className="mt-2 text-[9px] leading-relaxed text-slate-600">Imported media is stored in this browser using IndexedDB. Rendered video mixes timeline audio and chooses MP4 when the browser supports it, otherwise WebM. Effects, masks and motion presets are rendered into the video.</p></div>
          </aside>
        </div>}

        {tab === "ideas" && <section className="p-4 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-black">Ideas & concepts</h2><p className="text-xs text-slate-500">Keep your next Reel idea close.</p></div><button className={primary} onClick={() => setIdeas((current) => [{ title: "New Reel concept", note: "Hook · story · payoff · call to action." }, ...current])}><Plus className="h-3.5 w-3.5" /> New idea</button></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{ideas.map((idea, index) => <article key={index} className="rounded-2xl border border-violet-300/15 bg-[#151027] p-4"><Lightbulb className="h-5 w-5 text-amber-300" /><h3 className="mt-3 text-sm font-extrabold">{idea.title}</h3><p className="mt-1 text-xs text-slate-400">{idea.note}</p></article>)}</div></section>}
        {tab === "inspiration" && <section className="p-4 sm:p-6"><h2 className="text-lg font-black">Creative inspiration</h2><p className="mb-4 text-xs text-slate-500">Starter prompts for your next edit.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{["Fast-cut story opener", "Split-screen comparison", "Beat-synced montage", "Minimal product showcase"].map((name) => <article key={name} className="rounded-2xl border border-violet-300/15 bg-[#151027] p-4"><WandSparkles className="h-5 w-5 text-cyan-300" /><h3 className="mt-3 text-sm font-extrabold">{name}</h3><button className={button + " mt-3"} onClick={() => { setTab("edit"); setCaptionText(name); setAdjustTab("caption"); }}>Use in editor</button></article>)}</div></section>}
        {tab === "camera" && <section className="grid gap-3 p-4 lg:grid-cols-[1.4fr_.6fr] sm:p-6"><div className="rounded-2xl border border-violet-300/15 bg-[#110c21] p-3"><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-extrabold">Camera studio</h2><span className="text-[10px] text-cyan-200">{cameraStatus}</span></div><video ref={cameraRef} autoPlay muted playsInline className="max-h-[65vh] w-full rounded-xl bg-black object-contain" /><div className="mt-3 flex flex-wrap gap-2"><button className={primary} onClick={enableCamera}><Camera className="h-3.5 w-3.5" /> Enable camera</button><button className={button} disabled={!cameraStream} onClick={recordCamera}><span className="text-rose-400">●</span> Record / stop</button><button className={button} disabled={!cameraStream} onClick={() => { cameraStream?.getTracks().forEach((track) => track.stop()); setCameraStream(null); setCameraStatus("Camera is off"); }}>Turn off</button></div></div><aside className="rounded-2xl border border-violet-300/15 bg-[#110c21] p-4"><h3 className="text-sm font-extrabold">Capture tips</h3><p className="mt-2 text-xs leading-relaxed text-slate-400">Use a stable phone position, face a light source and record a short take. Your recording is added to the video timeline.</p></aside></section>}
        {tab === "insights" && <section className="grid gap-3 p-4 sm:grid-cols-3 sm:p-6">{[{ label: "Timeline clips", value: clips.length }, { label: "Carousel slides", value: slides.length }, { label: "Project duration", value: DURATION + "s" }].map((item) => <article key={item.label} className="rounded-2xl border border-violet-300/15 bg-[#151027] p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{item.label}</p><p className="mt-2 text-3xl font-black text-cyan-200">{item.value}</p></article>)}</section>}
      </div>
    </main>
  );
}
