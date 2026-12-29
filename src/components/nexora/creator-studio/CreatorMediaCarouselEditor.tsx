import { useEffect, useMemo, useRef, useState } from "react";
import type { MediaFrameRatio } from "@/lib/media-framing";
import type { SlideImageAdjustments } from "@/lib/create-media-effects";
import type { ContentType } from "@/lib/post-types";
import { CoverPicker } from "@/components/nexora/src/components/nexora/src/components/nexora/CoverPicker";
import AdvancedVideoStudioEditor from "@/components/nexora/AdvancedVideoStudioEditor";
import { CreatorForgeTimeline } from "./CreatorForgeTimeline";

type Props = {
  files: Blob[];
  onFilesChange: (files: Blob[]) => void;
  onReplaceFile: (file: File, index: number) => void;
  onVideoCoverChange: (cover: Blob | null) => void;
  coverIndex: number;
  onCoverIndexChange: (index: number) => void;
  frameRatios: MediaFrameRatio[];
  onFrameRatiosChange: (ratios: MediaFrameRatio[]) => void;
  focalPoints: { x: number; y: number }[];
  onFocalPointsChange: (points: { x: number; y: number }[]) => void;
  zooms: number[];
  onZoomsChange: (zooms: number[]) => void;
  slideAdjustments: Record<number, SlideImageAdjustments>;
  onSlideAdjustmentsChange: (adjustments: Record<number, SlideImageAdjustments>) => void;
  onVideoExported?: (file: Blob, index: number) => void;
  tier?: "free" | "pro" | "studio";
  maxSlides?: number;
  contentType?: ContentType;
  onExtractReel?: () => void;
};

const ratios: MediaFrameRatio[] = ["original", "1:1", "4:5", "16:9", "9:16"];
const ratioValue = (ratio: MediaFrameRatio) => ratio === "original" ? "4 / 5" : ratio.replace(":", " / ");

export function CreatorMediaCarouselEditor(p: Props) {
  const tier = p.tier ?? "free";
  const maxSlides = p.maxSlides ?? (tier === "studio" ? 30 : tier === "pro" ? 15 : 6);
  const [active, setActive] = useState(0);
  const [chronoOpen, setChronoOpen] = useState(true);
  const [beatSnap, setBeatSnap] = useState(false);
  const [transition, setTransition] = useState<"Cut" | "Crossfade" | "Seam bridge">("Crossfade");
  const [duckMusic, setDuckMusic] = useState(tier !== "free");
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [reviewGridOpen, setReviewGridOpen] = useState(true);
  const replaceInput = useRef<HTMLInputElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ pointerId: number; x: number; y: number; focalX: number; focalY: number; width: number; height: number } | null>(null);
  const scrollDeckTo = (index: number) => {
    const deck = deckRef.current;
    if (!deck) return;
    const left = index * deck.clientWidth;
    if (typeof deck.scrollTo === "function") deck.scrollTo({ left, behavior: "smooth" });
    else deck.scrollLeft = left;
  };
  const urls = useMemo(() => p.files.map((file) => URL.createObjectURL(file)), [p.files]);
  useEffect(() => () => urls.forEach(URL.revokeObjectURL), [urls]);
  useEffect(() => setActive((index) => Math.min(index, Math.max(0, p.files.length - 1))), [p.files.length]);
  useEffect(() => { if (tier === "free") { setBeatSnap(false); setDuckMusic(false); } }, [tier]);
  useEffect(() => {
    const deck = deckRef.current;
    if (!deck || !deck.clientWidth) return;
    const left = active * deck.clientWidth;
    if (typeof deck.scrollTo === "function") deck.scrollTo({ left, behavior: "smooth" });
    else deck.scrollLeft = left;
  }, [active, p.files.length]);
  if (!p.files.length) return null;

  const move = (delta: number) => {
    const to = active + delta;
    if (to < 0 || to >= p.files.length) return;
    const files = [...p.files];
    const frames = [...p.frameRatios];
    const points = [...p.focalPoints];
    const zooms = [...p.zooms];
    [files[active], files[to]] = [files[to], files[active]];
    [frames[active], frames[to]] = [frames[to] ?? "original", frames[active] ?? "original"];
    [points[active], points[to]] = [points[to] ?? { x: 50, y: 50 }, points[active] ?? { x: 50, y: 50 }];
    [zooms[active], zooms[to]] = [zooms[to] ?? 1, zooms[active] ?? 1];
    p.onFilesChange(files);
    p.onFrameRatiosChange(frames);
    p.onFocalPointsChange(points);
    p.onZoomsChange(zooms);
    const nextAdjustments = { ...p.slideAdjustments };
    const activeAdjustment = nextAdjustments[active];
    const targetAdjustment = nextAdjustments[to];
    if (targetAdjustment) nextAdjustments[active] = targetAdjustment; else delete nextAdjustments[active];
    if (activeAdjustment) nextAdjustments[to] = activeAdjustment; else delete nextAdjustments[to];
    p.onSlideAdjustmentsChange(nextAdjustments);
    p.onCoverIndexChange(p.coverIndex === active ? to : p.coverIndex === to ? active : p.coverIndex);
    setActive(to);
  };

  const remove = () => {
    const files = p.files.filter((_, index) => index !== active);
    p.onFilesChange(files);
    p.onFrameRatiosChange(p.frameRatios.filter((_, index) => index !== active));
    p.onFocalPointsChange(p.focalPoints.filter((_, index) => index !== active));
    p.onZoomsChange(p.zooms.filter((_, index) => index !== active));
    p.onSlideAdjustmentsChange(Object.fromEntries(Object.entries(p.slideAdjustments)
      .filter(([index]) => Number(index) !== active)
      .map(([index, value]) => [Number(index) > active ? Number(index) - 1 : Number(index), value])));
    p.onCoverIndexChange(Math.max(0, p.coverIndex > active ? p.coverIndex - 1 : Math.min(active, files.length - 1)));
    setActive(Math.max(0, Math.min(active, files.length - 1)));
  };

  const duplicate = () => {
    const files = [...p.files];
    const frames = [...p.frameRatios];
    const points = [...p.focalPoints];
    const zooms = [...p.zooms];
    if (p.files.length >= maxSlides) return;
    files.splice(active + 1, 0, files[active]);
    frames.splice(active + 1, 0, frames[active] ?? "original");
    points.splice(active + 1, 0, points[active] ?? { x: 50, y: 50 });
    zooms.splice(active + 1, 0, zooms[active] ?? 1);
    p.onFilesChange(files);
    p.onFrameRatiosChange(frames);
    p.onFocalPointsChange(points);
    p.onZoomsChange(zooms);
    p.onSlideAdjustmentsChange(p.slideAdjustments[active] ? { ...p.slideAdjustments, [active + 1]: { ...p.slideAdjustments[active] } } : p.slideAdjustments);
    p.onCoverIndexChange(p.coverIndex > active ? p.coverIndex + 1 : p.coverIndex);
    setActive(active + 1);
  };

  const file = p.files[active];
  const url = urls[active];
  const point = p.focalPoints[active] ?? { x: 50, y: 50 };
  const frameRatio = p.frameRatios[active] ?? "original";
  const zoom = p.zooms[active] ?? 1;
  const adjustment = p.slideAdjustments[active] ?? { brightness: 100, contrast: 100, saturation: 100, warmth: 0 };
  const previewFilter = `brightness(${adjustment.brightness}%) contrast(${adjustment.contrast}%) saturate(${adjustment.saturation}%) sepia(${Math.max(0, adjustment.warmth) / 200}) hue-rotate(${adjustment.warmth < 0 ? adjustment.warmth * 0.25 : 0}deg)`;
  const isVideo = file.type.startsWith("video/");
  const motionSlides = p.files.map((item, index) => ({ item, index })).filter(({ item }) => item.type.startsWith("video/"));
  const labelFor = (item: Blob) => item.type.startsWith("video/") ? "VID" : "IMG";
  const durationLabel = (index: number) => p.files[index].type.startsWith("video/") ? (durations[urls[index]] ? `${durations[urls[index]].toFixed(1)}s` : "VIDEO") : (p.frameRatios[index] && p.frameRatios[index] !== "original" ? p.frameRatios[index] : "AUTO");

  return (
    <section aria-label="Mixed media carousel editor" className="rounded-xl border border-cyan-300/20 bg-slate-950/60 p-2.5 text-white">
      <header className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0"><b className="text-xs">Hybrid Deck · {p.files.length} slides</b><p className="text-[8px] text-slate-400">{tier.toUpperCase()} · {p.files.length}/{maxSlides} slots · cover lock</p></div>
        <div className="flex items-center gap-1"><button type="button" onClick={() => p.onExtractReel?.()} disabled={!p.onExtractReel || motionSlides.length === 0} className="rounded-full border border-pink-300/30 bg-pink-300/10 px-2 py-1 text-[8px] font-bold text-pink-100 disabled:opacity-40">Extract Reel</button><span className="text-xs tabular-nums text-cyan-200">{active + 1}/{p.files.length}</span></div>
      </header>

      <div
        ref={deckRef}
        data-testid="spatial-slide-deck"
        aria-label="Swipe through carousel slides"
        className="mb-2 flex w-full snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain rounded-xl border border-cyan-300/15 bg-black/30 p-1"
        style={{ scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}
        onScroll={(event) => {
          const element = event.currentTarget;
          if (!element.clientWidth) return;
          const next = Math.max(0, Math.min(p.files.length - 1, Math.round(element.scrollLeft / element.clientWidth)));
          setActive((current) => current === next ? current : next);
        }}
      >
        {p.files.map((item, index) => (
          <article key={index} data-testid="spatial-slide" aria-label={`Slide ${index + 1}${p.coverIndex === index ? ", post cover" : ""}`} className="relative flex h-28 min-w-full snap-start items-center justify-center overflow-hidden rounded-lg bg-slate-950" style={{ scrollSnapAlign: "start" }}>
            {item.type.startsWith("video/") ? <video src={urls[index]} muted playsInline preload="metadata" onLoadedMetadata={(event) => setDurations((current) => ({ ...current, [urls[index]]: event.currentTarget.duration }))} className="h-full w-full object-contain" /> : <img src={urls[index]} alt={`Spatial slide ${index + 1}`} className="h-full w-full object-contain" /> }
            <span className="absolute left-2 top-2 rounded-full border border-white/20 bg-black/65 px-2 py-1 text-[9px] font-semibold text-white">{String(index + 1).padStart(2, "0")} / {String(p.files.length).padStart(2, "0")} · {labelFor(item)}</span>
            <span className="absolute right-2 top-2 rounded-full bg-black/70 px-1.5 py-1 text-[8px] font-bold text-cyan-100">{durationLabel(index)}</span>
            {p.coverIndex === index && <span className="absolute bottom-2 left-2 rounded-full bg-cyan-300 px-2 py-1 text-[8px] font-black text-slate-950">COVER LOCK</span>}
            <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-1 text-[8px] text-cyan-100">SAFE-ZONE FRAME</span>
          </article>
        ))}
      </div>
      <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1" aria-label="Deck strip with seam continuity">
        {p.files.map((item, index) => (
          <div key={index} className="flex shrink-0 items-center gap-1">
            <button type="button" aria-label={`Select slide ${index + 1}`} aria-pressed={active === index} onClick={() => { setActive(index); scrollDeckTo(index); }} className={`relative h-12 w-11 shrink-0 overflow-hidden rounded-lg border ${active === index ? "border-cyan-300 ring-1 ring-cyan-300/40" : "border-white/20"}`}>
              {item.type.startsWith("video/") ? <video src={urls[index]} muted className="h-full w-full object-cover" /> : <img src={urls[index]} alt={`Slide ${index + 1}`} className="h-full w-full object-cover" />}
              <small className="absolute left-0.5 top-0.5 rounded bg-black/75 px-1 py-0.5 text-[6px] font-black text-cyan-100">{p.contentType === "reel" && item.type.startsWith("video/") ? "RL" : labelFor(item)}</small>
              <small className="absolute right-0.5 top-0.5 rounded bg-black/75 px-1 py-0.5 text-[6px] font-bold text-white">{durationLabel(index)}</small>
              {p.coverIndex === index && <small className="absolute inset-x-0 bottom-0 bg-cyan-300 py-0.5 text-[7px] font-bold text-slate-950">COVER</small>}
            </button>
            {index < p.files.length - 1 && <span aria-hidden="true" className="px-0.5 text-[10px] font-black text-cyan-300 drop-shadow-[0_0_5px_rgba(34,211,238,.7)]">{item.type.startsWith("video/") && p.files[index + 1].type.startsWith("video/") ? "⇄" : item.type.startsWith("image/") && p.files[index + 1].type.startsWith("image/") ? "◫" : "·"}</span>}
          </div>
        ))}
      </div>
      <section data-testid="creator-forge-review-grid" aria-label="Selected content review grid" className="mb-2 rounded-xl border border-white/10 bg-black/25 p-2">
        <div className="mb-2 flex items-center justify-between gap-2"><div><b className="text-[10px] text-white">Selected content · review & edit</b><p className="text-[8px] text-slate-400">Tap any tile to open it in the editor</p></div><button type="button" aria-expanded={reviewGridOpen} onClick={() => setReviewGridOpen((value) => !value)} className="rounded-lg border border-cyan-300/25 px-2 py-1 text-[8px] text-cyan-100">{reviewGridOpen ? "Hide grid" : "Show grid"}</button></div>
        {reviewGridOpen && <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {p.files.map((item, index) => <button key={index} type="button" aria-label={`Review and edit selected content ${index + 1}`} aria-pressed={active === index} onClick={() => { setActive(index); scrollDeckTo(index); }} className={`relative aspect-square min-w-0 overflow-hidden rounded-lg border bg-slate-900 ${active === index ? "border-cyan-300 ring-2 ring-cyan-300/40" : "border-white/15"}`}>
            {item.type.startsWith("video/") ? <video src={urls[index]} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={urls[index]} alt={`Review item ${index + 1}`} className="h-full w-full object-cover" />}
            <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[7px] font-bold text-white">{index + 1}</span>
            <span className="absolute right-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[7px] font-bold text-cyan-100">{labelFor(item)}</span>
            {p.coverIndex === index && <span className="absolute inset-x-0 bottom-0 bg-cyan-300 py-1 text-[7px] font-black text-slate-950">POST COVER</span>}
            {active === index && <span className="absolute bottom-1 right-1 rounded-full bg-cyan-300 px-1.5 py-0.5 text-[7px] font-black text-slate-950">EDITING</span>}
          </button>)}
        </div>}
      </section>
      <CreatorForgeTimeline files={p.files} activeIndex={active} onSelect={(index) => { setActive(index); scrollDeckTo(index); }} onMove={(index, delta) => { if (index === active) move(delta); }} />
      {motionSlides.length > 1 && <section data-testid="chrono-suite-timeline" aria-label="Chrono Suite multi-video timeline" className="mb-2 rounded-lg border border-violet-300/25 bg-violet-950/20 p-2">
        <div className="mb-1 flex items-center justify-between gap-2">
          <button type="button" aria-expanded={chronoOpen} onClick={() => setChronoOpen((value) => !value)} className="text-left text-[9px] font-black tracking-wider text-violet-100">CHRONO SUITE · {motionSlides.length} MOTION TRACKS {chronoOpen ? "▾" : "▸"}</button>
          <span className="text-[8px] text-cyan-200">MULTI-VIDEO WORKSPACE</span>
        </div>
        {chronoOpen && <>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {motionSlides.map(({ item, index }, trackIndex) => <button key={index} type="button" aria-label={"Select Chrono track " + (trackIndex + 1)} aria-pressed={active === index} onClick={() => { setActive(index); scrollDeckTo(index); }} className={"min-w-[112px] flex-1 rounded-md border p-1.5 text-left " + (active === index ? "border-cyan-300 bg-cyan-300/10" : "border-white/10 bg-black/20")}>
            <span className="block text-[8px] font-bold text-violet-100">TRACK {trackIndex + 1} · SLIDE {index + 1}</span>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full w-2/3 rounded-full bg-gradient-to-r from-violet-400 to-cyan-300" /></span>
            <span className="mt-1 block text-[7px] text-slate-400">{item.type || "Video clip"}</span>
          </button>)}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <label className="flex items-center gap-1.5 rounded-md border border-white/10 p-1.5 text-[8px] text-slate-200"><input type="checkbox" checked={beatSnap} disabled={tier === "free"} onChange={(event) => setBeatSnap(event.target.checked)} /> Beat-grid snap {tier === "free" ? "· Pro" : "· On"}</label>
          <label className="flex items-center gap-1.5 rounded-md border border-white/10 p-1.5 text-[8px] text-slate-200"><input type="checkbox" checked={duckMusic} disabled={tier === "free"} onChange={(event) => setDuckMusic(event.target.checked)} /> Voice/music ducking {tier === "studio" ? "· Studio" : tier === "pro" ? "· Pro" : "· Pro"}</label>
          <label className="col-span-2 block text-[8px] text-slate-300">Scene bridge <select aria-label="Scene bridge transition" value={transition} onChange={(event) => setTransition(event.target.value as typeof transition)} className="ml-2 rounded border border-white/10 bg-slate-900 px-2 py-1"><option>Cut</option><option>Crossfade</option><option>Seam bridge</option></select></label>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2"><span className="text-[8px] text-slate-400">Safe-zone ghost rail · title top / action dock bottom</span><span className="text-[8px] text-cyan-200">{beatSnap && tier !== "free" ? "BEAT LOCK" : "FRAME LOCK"}</span></div>
        </>}
        <p className="text-[8px] text-slate-400">Choose a track to open its trim, speed, filter, audio and export controls below. Existing clips remain in deck order. Timeline toggles are session controls; export settings remain governed by the active video editor.</p>
      </section>}

      <div className="grid grid-cols-[minmax(76px,.62fr)_minmax(0,1.38fr)] items-start gap-2">
        <div data-testid="slide-preview-frame" className="relative w-full overflow-hidden rounded-lg border border-white/10 bg-black" style={{ aspectRatio: ratioValue(frameRatio), maxHeight: 138, touchAction: "none" }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest("button,input,video")) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, focalX: point.x, focalY: point.y, width: bounds.width, height: bounds.height };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const start = dragStart.current;
            if (!start || start.pointerId !== event.pointerId) return;
            const next = [...p.focalPoints];
            next[active] = { x: Math.max(0, Math.min(100, start.focalX - ((event.clientX - start.x) / Math.max(1, start.width)) * 100)), y: Math.max(0, Math.min(100, start.focalY - ((event.clientY - start.y) / Math.max(1, start.height)) * 100)) };
            p.onFocalPointsChange(next);
          }}
          onPointerUp={() => { dragStart.current = null; }}
          onPointerCancel={() => { dragStart.current = null; }}>
          {isVideo
            ? <video src={url} controls muted playsInline className="h-full w-full" style={{ objectFit: frameRatio === "original" ? "contain" : "cover", objectPosition: point.x + "% " + point.y + "%", transform: "scale(" + zoom + ")", filter: previewFilter }} />
            : <img src={url} alt="Slide preview" className="h-full w-full" style={{ objectFit: frameRatio === "original" ? "contain" : "cover", objectPosition: point.x + "% " + point.y + "%", transform: "scale(" + zoom + ")", filter: previewFilter }} />}
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-1 top-1 flex justify-between"><span className="rounded bg-black/65 px-1.5 py-1 text-[7px] font-bold text-cyan-100">TITLE SAFE</span><span className="rounded bg-black/65 px-1.5 py-1 text-[7px] font-bold text-cyan-100">HUD RAIL</span></div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-1 bottom-1 flex justify-between"><span className="rounded bg-black/65 px-1.5 py-1 text-[7px] font-bold text-cyan-100">AUDIO STEM CLEAR</span><span className="rounded bg-black/65 px-1.5 py-1 text-[7px] font-bold text-cyan-100">DOCK CLEARANCE</span></div>
        </div>

        <div className="min-w-0 space-y-1.5">
          {isVideo && <CoverPicker key={url} videoSrc={url} onCoverChange={(selected) => p.onVideoCoverChange(selected?.blob ?? null)} />}
          <label className="block text-[9px] font-semibold text-slate-300">Slide framing
            <select aria-label="Slide framing" value={frameRatio} onChange={(event) => { const next = [...p.frameRatios]; next[active] = event.target.value as MediaFrameRatio; p.onFrameRatiosChange(next); }} className="mt-0.5 w-full rounded-lg border border-white/10 bg-slate-900 p-1.5 text-[10px]">
              {ratios.map((ratio) => <option key={ratio} value={ratio}>{ratio === "original" ? "Original" : ratio}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => p.onCoverIndexChange(active)} aria-pressed={p.coverIndex === active} className="w-full rounded-lg border border-cyan-300/30 p-1.5 text-[9px]"> {p.coverIndex === active ? "✓ Post cover selected" : "Set post cover"} </button>
          <label className="block text-[8px] text-slate-300">Horizontal · {point.x}%
            <input aria-label="Horizontal position" type="range" min="0" max="100" value={point.x} onChange={(event) => { const next = [...p.focalPoints]; next[active] = { ...point, x: Number(event.target.value) }; p.onFocalPointsChange(next); }} className="w-full" />
          </label>
          <label className="block text-[8px] text-slate-300">Vertical · {point.y}%
            <input aria-label="Vertical position" type="range" min="0" max="100" value={point.y} onChange={(event) => { const next = [...p.focalPoints]; next[active] = { ...point, y: Number(event.target.value) }; p.onFocalPointsChange(next); }} className="w-full" />
          </label>
          <div className="rounded-lg border border-cyan-300/20 bg-cyan-300/[.04] p-2"><div className="mb-1 flex items-center justify-between"><b className="text-[9px] text-cyan-100">Crop & adjust</b><button type="button" onClick={() => { const nextFrames = [...p.frameRatios]; nextFrames[active] = "original"; p.onFrameRatiosChange(nextFrames); const nextPoints = [...p.focalPoints]; nextPoints[active] = { x: 50, y: 50 }; p.onFocalPointsChange(nextPoints); const nextZooms = [...p.zooms]; nextZooms[active] = 1; p.onZoomsChange(nextZooms); p.onSlideAdjustmentsChange({ ...p.slideAdjustments, [active]: { brightness: 100, contrast: 100, saturation: 100, warmth: 0 } }); }} className="text-[8px] text-cyan-200 underline">Reset</button></div><p className="text-[7px] text-slate-400">Crop ratio, position and zoom above; live image adjustments below.</p></div>
          {([["Brightness","brightness",50,150,1],["Contrast","contrast",50,150,1],["Saturation","saturation",0,200,1],["Warmth","warmth",-100,100,1]] as const).map(([label, key, min, max, step]) => <label key={key} className="block text-[8px] text-slate-300">{label} · {adjustment[key]}{key === "warmth" ? "" : "%"}<input aria-label={label} type="range" min={min} max={max} step={step} value={adjustment[key]} onChange={(event) => p.onSlideAdjustmentsChange({ ...p.slideAdjustments, [active]: { ...adjustment, [key]: Number(event.target.value) } })} className="w-full accent-cyan-300" /></label>)}
          <label className="block text-[8px] text-slate-300">Zoom · {zoom.toFixed(2)}×
            <input aria-label="Slide zoom" type="range" min="1" max="3" step="0.05" value={zoom} onChange={(event) => { const next = [...p.zooms]; next[active] = Number(event.target.value); p.onZoomsChange(next); }} className="w-full" />
          </label>
        </div>
      </div>

      <input ref={replaceInput} type="file" accept="image/*,video/*" className="hidden" onChange={(event) => { const selected = event.target.files?.[0]; if (selected) p.onReplaceFile(selected, active); event.currentTarget.value = ""; }} />
      <div className="mt-2 grid grid-cols-5 gap-1">
        <button type="button" onClick={() => replaceInput.current?.click()} className="rounded-lg border border-cyan-300/30 p-1.5 text-[8px]">Replace</button>
        <button type="button" aria-label="Move slide left" disabled={!active} onClick={() => move(-1)} className="rounded-lg border border-white/10 p-1.5 text-xs disabled:opacity-30">←</button>
        <button type="button" aria-label="Move slide right" disabled={active === p.files.length - 1} onClick={() => move(1)} className="rounded-lg border border-white/10 p-1.5 text-xs disabled:opacity-30">→</button>
        <button type="button" aria-label="Duplicate slide" title={p.files.length >= maxSlides ? `Deck limit reached (${maxSlides})` : "Duplicate slide"} disabled={p.files.length >= maxSlides} onClick={duplicate} className="rounded-lg border border-white/10 p-1.5 text-xs disabled:opacity-30">＋</button>
        <button type="button" aria-label="Remove slide" disabled={p.files.length === 1} onClick={remove} className="rounded-lg border border-white/10 p-1.5 text-xs disabled:opacity-30">×</button>
      </div>
      {p.files.length > 1 && isVideo && p.onVideoExported && (
        <div data-testid="multi-video-advanced-editor" className="mt-3 space-y-2 rounded-xl border border-violet-300/25 bg-violet-950/20 p-2">
          <div className="flex items-center justify-between gap-2">
            <b className="text-[10px] text-violet-100">Advanced video studio · slide {active + 1}</b>
            <span className="text-[8px] text-cyan-200">TRIM · FILTERS · AUDIO · BRANDING</span>
          </div>
          <AdvancedVideoStudioEditor key={url} videoSrc={url} beatSnapEnabled={beatSnap} onBeatSnapEnabledChange={setBeatSnap} duckMusicUnderVoiceover={duckMusic} onDuckMusicUnderVoiceoverChange={setDuckMusic} canBeatSnap={tier !== "free"} canDuckMusic={tier !== "free"} onExported={(editedFile) => p.onVideoExported?.(editedFile, active)} />
        </div>
      )}
    </section>
  );
}
