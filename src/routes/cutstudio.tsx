import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Download, Film, Pause, Play, Scissors, Gauge, Captions,
  Sparkles, Palette, Ratio, Volume2, VolumeX, X,
} from "lucide-react";
import { toast } from "sonner";

type Tool = "trim" | "speed" | "captions" | "effects" | "filters" | "ratio";
type Ratio = "9:16" | "1:1" | "16:9";
type Effect = "none" | "zoom" | "glitch" | "shake" | "blur";
type Filter = "none" | "vivid" | "cinema" | "bw" | "retro" | "cool";
const FILTERS: Record<Filter, string> = {
  none: "none",
  vivid: "contrast(1.18) saturate(1.35) brightness(1.05)",
  cinema: "contrast(1.22) saturate(.85) sepia(.22)",
  bw: "grayscale(1) contrast(1.25)",
  retro: "sepia(.45) contrast(1.05) brightness(1.08)",
  cool: "saturate(1.1) hue-rotate(-14deg) contrast(1.08)",
};
const ratioSize: Record<Ratio, [number, number]> = {
  "9:16": [720, 1280], "1:1": [1080, 1080], "16:9": [1280, 720],
};
const fmt = (value: number) => {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return String(Math.floor(safe / 60)).padStart(2, "0") + ":" + String(Math.floor(safe % 60)).padStart(2, "0");
};

export const Route = createFileRoute("/cutstudio")({
  head: () => ({ meta: [
    { title: "NEXORA CutStudio — Video Editor" },
    { name: "description", content: "A mobile-first video editor for trimming, captions, speed, effects, filters and export." },
  ] }),
  component: CutStudio,
});

function CutStudio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const [fileName, setFileName] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [filter, setFilter] = useState<Filter>("none");
  const [effect, setEffect] = useState<Effect>("none");
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [caption, setCaption] = useState("");
  const [captionStyle, setCaptionStyle] = useState<"pop" | "box" | "clean">("pop");
  const [captionStart, setCaptionStart] = useState(0);
  const [captionEnd, setCaptionEnd] = useState(0);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [activeTool, setActiveTool] = useState<Tool | null>(null);
  const [exporting, setExporting] = useState(false);

  const updateCanvasRatio = useCallback((next: Ratio) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const [width, height] = ratioSize[next];
    canvas.width = width;
    canvas.height = height;
  }, []);

  useEffect(() => {
    updateCanvasRatio(ratio);
  }, [ratio, updateCanvasRatio]);

  useEffect(() => () => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    if (exportTimerRef.current) window.clearTimeout(exportTimerRef.current);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let frame = 0;
    let lastUiUpdate = 0;
    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#050509";
        ctx.fillRect(0, 0, w, h);
        if (loaded && video.readyState >= 2) {
          const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
          const scale = Math.max(w / vw, h / vh);
          const dw = vw * scale, dh = vh * scale;
          const t = video.currentTime || 0;
          ctx.save();
          ctx.filter = FILTERS[filter];
          if (effect === "zoom") {
            const pulse = 1 + .08 * (.5 + .5 * Math.sin(t * 4));
            ctx.translate(w / 2, h / 2); ctx.scale(pulse, pulse); ctx.translate(-w / 2, -h / 2);
          } else if (effect === "shake") {
            ctx.translate(Math.sin(t * 40) * 6, Math.cos(t * 35) * 6);
          } else if (effect === "blur") ctx.filter += " blur(4px)";
          ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
          if (effect === "glitch" && Math.floor(t * 10) % 2 === 0) {
            ctx.globalAlpha = .22;
            ctx.drawImage(video, (w - dw) / 2 + 10, (h - dh) / 2, dw, dh);
            ctx.fillStyle = "rgba(0,229,255,.2)";
            ctx.fillRect(0, (t * 240) % h, w, 24);
          }
          ctx.restore();
          if (caption.trim() && t >= captionStart && t <= captionEnd) {
            ctx.save();
            const fontSize = Math.round(w * .052);
            ctx.font = `900 ${fontSize}px system-ui,sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            const text = caption.toUpperCase(), x = w / 2, y = h * .79;
            if (captionStyle === "box") {
              const metrics = ctx.measureText(text), px = 24, py = 14;
              ctx.fillStyle = "#00e5ff";
              ctx.fillRect(x - metrics.width / 2 - px, y - fontSize / 2 - py, metrics.width + px * 2, fontSize + py * 2);
              ctx.fillStyle = "#050509";
            } else if (captionStyle === "pop") {
              ctx.lineWidth = 9; ctx.strokeStyle = "#000"; ctx.strokeText(text, x, y); ctx.fillStyle = "#fffb00";
            } else {
              ctx.shadowColor = "rgba(0,0,0,.9)"; ctx.shadowBlur = 12; ctx.fillStyle = "#fff";
            }
            ctx.fillText(text, x, y);
            ctx.restore();
          }
          if (!video.paused && video.currentTime >= trimEnd - .04) {
            video.pause(); video.currentTime = trimStart; setPlaying(false);
          }
          const now = performance.now();
          if (now - lastUiUpdate > 100) { lastUiUpdate = now; setPlayhead(video.currentTime || 0); }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [loaded, trimStart, trimEnd, filter, effect, caption, captionStyle, captionStart, captionEnd, ratio]);

  const importVideo = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) { toast.error("Choose a video file."); return; }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setFileName(file.name);
    setLoaded(false);
    const video = videoRef.current;
    if (video) { video.src = url; video.load(); }
  };

  const onMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    setDuration(length); setTrimStart(0); setTrimEnd(length);
    setCaptionStart(0); setCaptionEnd(length); setPlayhead(0); setLoaded(length > 0);
    toast.success("Video imported");
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video || !loaded) return;
    if (video.paused) {
      if (video.currentTime < trimStart || video.currentTime >= trimEnd) video.currentTime = trimStart;
      video.playbackRate = speed;
      try { await video.play(); setPlaying(true); } catch { toast.error("Playback could not start."); }
    } else { video.pause(); setPlaying(false); }
  };

  const exportVideo = async () => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas || !loaded || exporting) return;
    if (!("MediaRecorder" in window) || !canvas.captureStream) {
      toast.error("Video export is not supported by this browser."); return;
    }
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) { toast.error("No supported export format was found on this device."); return; }
    setExporting(true);
    const canvasStream = canvas.captureStream(30);
    const audioStream = typeof video.captureStream === "function" ? video.captureStream() : null;
    const stream = new MediaStream([...canvasStream.getVideoTracks(), ...(audioStream?.getAudioTracks() ?? [])]);
    const chunks: BlobPart[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { setExporting(false); toast.error("Export failed. Your source video is unchanged."); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = (fileName.replace(/\.[^.]+$/, "") || "nexora-cutstudio") + "-export.webm";
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        canvasStream.getTracks().forEach((track) => track.stop());
        audioStream?.getTracks().forEach((track) => track.stop());
        setExporting(false); setPlaying(false); toast.success("Export file prepared");
      };
      video.pause(); video.currentTime = trimStart; video.playbackRate = speed; video.muted = muted;
      await new Promise<void>((resolve) => {
        if (Math.abs(video.currentTime - trimStart) < .03) resolve();
        else video.addEventListener("seeked", () => resolve(), { once: true });
      });
      await video.play();
      recorder.start(200);
      exportTimerRef.current = window.setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
        video.pause(); setPlaying(false);
      }, Math.max(100, ((trimEnd - trimStart) / speed) * 1000));
    } catch {
      canvasStream.getTracks().forEach((track) => track.stop());
      audioStream?.getTracks().forEach((track) => track.stop());
      setExporting(false); toast.error("Could not start export on this device.");
    }
  };

  const tools: Array<{ id: Tool; label: string; Icon: typeof Scissors }> = [
    { id: "trim", label: "Trim", Icon: Scissors }, { id: "speed", label: "Speed", Icon: Gauge },
    { id: "captions", label: "Captions", Icon: Captions }, { id: "effects", label: "Effects", Icon: Sparkles },
    { id: "filters", label: "Filters", Icon: Palette }, { id: "ratio", label: "Ratio", Icon: Ratio },
  ];
  const timePct = duration ? (playhead / duration) * 100 : 0;
  const pill = "shrink-0 rounded-xl border border-white/10 bg-white/[.06] px-3 py-2 text-[11px] font-bold text-slate-100";
  const activePill = "border-cyan-300/50 bg-cyan-300 text-slate-950";

  return (
    <main data-testid="nexora-cutstudio" className="mx-auto flex h-[calc(100dvh-4rem)] min-h-0 w-full max-w-6xl flex-col overflow-hidden bg-[#08090f] pb-[58px] text-white sm:rounded-2xl sm:border sm:border-white/10">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#12131b] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/editor" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[.06]" aria-label="Back to NEXORA Editor"><ArrowLeft size={17}/></Link>
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-white text-black"><Film size={16}/></span>
          <div className="min-w-0"><b className="block text-xs font-black">NEXORA CutStudio</b><span className="block truncate text-[9px] text-slate-500">{fileName || "Video editing workspace"}</span></div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="cursor-pointer rounded-lg border border-white/10 bg-white/[.06] px-2.5 py-1.5 text-[10px] font-bold">+ Media<input className="hidden" type="file" accept="video/*" onChange={(e) => { importVideo(e.target.files?.[0]); e.currentTarget.value = ""; }}/></label>
          <button type="button" disabled={!loaded || exporting} onClick={() => void exportVideo()} className="inline-flex items-center gap-1 rounded-lg bg-cyan-300 px-3 py-1.5 text-[10px] font-black text-black disabled:opacity-40"><Download size={13}/>{exporting ? "Exporting" : "Export"}</button>
        </div>
      </header>

      <section className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#050509] p-2">
        <div className="relative flex h-full max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl" style={{ aspectRatio: ratio.replace(":", " / "), width: ratio === "16:9" ? "min(100%, 680px)" : ratio === "1:1" ? "min(100%, 420px)" : undefined, height: ratio === "9:16" ? "100%" : ratio === "1:1" ? "min(100%, 420px)" : undefined }}>
          <canvas ref={canvasRef} className="block h-full w-full object-contain" aria-label="Video preview"/>
          {!loaded && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#12131a] px-5 text-center"><Film className="h-9 w-9 text-cyan-200"/><b className="text-sm">Start a new project</b><p className="max-w-xs text-xs text-slate-400">Import a clip to trim, add timed captions, adjust speed, apply effects and export.</p><label className="cursor-pointer rounded-xl bg-cyan-300 px-5 py-3 text-xs font-black text-black">+ New project<input className="hidden" type="file" accept="video/*" onChange={(e) => { importVideo(e.target.files?.[0]); e.currentTarget.value = ""; }}/></label></div>}
          {exporting && <span className="absolute bottom-3 rounded-full border border-cyan-300/20 bg-black/75 px-3 py-1 text-[10px] font-bold text-cyan-100">Rendering video…</span>}
        </div>
      </section>

      <video ref={videoRef} className="pointer-events-none absolute h-px w-px opacity-0" playsInline onLoadedMetadata={onMetadata} onEnded={() => setPlaying(false)} />
      <section className="flex h-10 shrink-0 items-center justify-between border-y border-white/10 bg-[#12131b] px-3">
        <span className="text-[10px] font-semibold tabular-nums text-slate-400"><b className="text-white">{fmt(playhead)}</b> / {fmt(duration)}</span>
        <button type="button" disabled={!loaded} onClick={() => void togglePlayback()} className="grid h-7 w-9 place-items-center rounded-lg bg-white/[.08] disabled:opacity-40" aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={15}/> : <Play size={15}/>}</button>
        <button type="button" disabled={!loaded} onClick={() => { const next = !muted; setMuted(next); if (videoRef.current) videoRef.current.muted = next; }} className="inline-flex items-center gap-1 rounded-lg bg-white/[.06] px-2 py-1 text-[10px] disabled:opacity-40">{muted ? <VolumeX size={13}/> : <Volume2 size={13}/>} {muted ? "Muted" : "Sound on"}</button>
      </section>

      <section className="shrink-0 border-t border-white/10 bg-[#0e0f16] px-3 py-2">
        <div className="mb-1 flex justify-between text-[9px] font-semibold tabular-nums text-slate-500"><span>0.0s</span><span>{(duration / 4).toFixed(1)}s</span><span>{(duration / 2).toFixed(1)}s</span><span>{(duration * .75).toFixed(1)}s</span><span>{duration.toFixed(1)}s</span></div>
        <div className="relative space-y-1.5">
          <div className="relative h-8 overflow-hidden rounded-md border border-cyan-300/30 bg-[#19212b]">
            <div className="absolute inset-y-0 rounded-md border-2 border-cyan-300 bg-gradient-to-r from-cyan-900 to-slate-800 px-2 text-[10px] font-bold leading-7 text-white" style={{ left: duration ? trimStart / duration * 100 + "%" : 0, width: duration ? Math.max(3, (trimEnd-trimStart) / duration * 100) + "%" : "100%" }}>Video · {speed}×</div>
          </div>
          <div className="relative h-7 overflow-hidden rounded-md border border-orange-300/20 bg-[#1a1718]">
            {caption ? <div className="absolute inset-y-0 truncate rounded border border-orange-300 bg-orange-900/60 px-2 text-[9px] font-bold leading-6" style={{ left: duration ? captionStart / duration * 100 + "%" : 0, width: duration ? Math.max(4, (captionEnd-captionStart) / duration * 100) + "%" : "100%" }}>{caption}</div> : <span className="px-2 text-[9px] leading-7 text-slate-500">Caption / overlay track</span>}
          </div>
          <input aria-label="Timeline playhead" disabled={!loaded} type="range" min={0} max={Math.max(duration, .1)} step={.05} value={Math.min(playhead, duration || 0)} onChange={(e) => { const t = Number(e.target.value); if (videoRef.current) videoRef.current.currentTime = t; setPlayhead(t); }} className="w-full accent-cyan-300 disabled:opacity-30"/>
          <div className="pointer-events-none absolute top-0 h-[68px] w-px bg-white/80" style={{ left: timePct + "%" }}/>
        </div>
      </section>

      {activeTool && <section className="shrink-0 overflow-hidden border-t border-white/10 bg-[#14151e] px-3 py-1.5">
        <div className="mb-2 flex items-center justify-between"><b className="text-[11px]">{tools.find((tool) => tool.id === activeTool)?.label}</b><button type="button" onClick={() => setActiveTool(null)} className="rounded-lg p-1 text-cyan-200" aria-label="Close tool panel"><X size={16}/></button></div>
        <div className="space-y-2 overflow-hidden">
          {activeTool === "trim" && <><label className="flex items-center gap-2 text-[10px] text-slate-400">Start <input type="range" min={0} max={Math.max(0, trimEnd-.2)} step={.1} value={trimStart} onChange={(e) => { const value = Number(e.target.value); setTrimStart(value); if (videoRef.current) videoRef.current.currentTime = value; }} className="min-w-0 flex-1 accent-cyan-300"/><span className="w-10 text-right">{trimStart.toFixed(1)}s</span></label><label className="flex items-center gap-2 text-[10px] text-slate-400">End <input type="range" min={Math.min(duration, trimStart+.2)} max={duration} step={.1} value={trimEnd} onChange={(e) => setTrimEnd(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/><span className="w-10 text-right">{trimEnd.toFixed(1)}s</span></label></>}
          {activeTool === "speed" && <div className="flex gap-2 overflow-x-auto">{[.25,.5,1,1.5,2,3].map((value) => <button key={value} type="button" onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value; }} className={pill + (speed === value ? " " + activePill : "")}>{value}×</button>)}</div>}
          {activeTool === "captions" && <div className="space-y-2"><input aria-label="Caption text" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Type your caption…" className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none focus:border-cyan-300/50"/><div className="flex gap-2 overflow-x-auto">{(["pop","box","clean"] as const).map((style) => <button key={style} type="button" onClick={() => setCaptionStyle(style)} className={pill + (captionStyle === style ? " " + activePill : "")}>{style === "pop" ? "Pop yellow" : style === "box" ? "Cyan box" : "Clean white"}</button>)}</div><label className="flex items-center gap-2 text-[10px] text-slate-400">From <input type="range" min={0} max={Math.max(0,duration)} value={captionStart} onChange={(e) => setCaptionStart(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/>{captionStart.toFixed(1)}s</label><label className="flex items-center gap-2 text-[10px] text-slate-400">To <input type="range" min={Math.min(duration,captionStart)} max={duration} value={captionEnd} onChange={(e) => setCaptionEnd(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/>{captionEnd.toFixed(1)}s</label></div>}
          {activeTool === "effects" && <div className="flex gap-2 overflow-x-auto">{(["none","zoom","glitch","shake","blur"] as const).map((value) => <button key={value} type="button" onClick={() => setEffect(value)} className={pill + (effect === value ? " " + activePill : "")}>{value === "none" ? "None" : value === "zoom" ? "Pulse zoom" : value[0].toUpperCase()+value.slice(1)}</button>)}</div>}
          {activeTool === "filters" && <div className="flex gap-2 overflow-x-auto">{(Object.keys(FILTERS) as Filter[]).map((value) => <button key={value} type="button" onClick={() => setFilter(value)} className={pill + (filter === value ? " " + activePill : "")}>{value.toUpperCase()}</button>)}</div>}
          {activeTool === "ratio" && <div className="flex gap-2 overflow-x-auto">{(["9:16","1:1","16:9"] as const).map((value) => <button key={value} type="button" onClick={() => { setRatio(value); updateCanvasRatio(value); }} className={pill + (ratio === value ? " " + activePill : "")}>{value}</button>)}</div>}
        </div>
      </section>}

      <nav aria-label="Editing tools" className="fixed inset-x-0 bottom-16 z-50 mx-auto flex h-[58px] w-full max-w-6xl items-center justify-around gap-1 overflow-x-auto border-t border-white/10 bg-[#101117]/95 px-1 shadow-[0_-12px_30px_rgba(0,0,0,.35)] backdrop-blur-xl">
        {tools.map(({ id, label, Icon }) => <button key={id} type="button" disabled={!loaded} aria-pressed={activeTool === id} onClick={() => setActiveTool(activeTool === id ? null : id)} className={"flex shrink-0 flex-col items-center gap-1 rounded-lg px-3 py-2 text-[9px] font-bold disabled:opacity-30 " + (activeTool === id ? "text-cyan-200" : "text-slate-200")}><Icon size={18}/>{label}</button>)}
      </nav>
    </main>
  );
}
