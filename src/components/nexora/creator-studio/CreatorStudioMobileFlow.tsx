import { CreatorPublishProgress } from "./CreatorPublishProgress";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Camera, ImagePlus, Plus, Sparkles, Upload, Radio, Layers, WandSparkles, Megaphone, Film, Video, Image as ImageIcon, ArrowLeft, ArrowRight, Home, Clapperboard, MessageCircle, Wallet, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudioCapture } from "@/components/nexora/StudioCapture";
import type { MediaFrameRatio } from "@/lib/media-framing";
import type { ContentType } from "@/lib/post-types";
import { CaptionField } from "@/components/nexora/CaptionExperience";
import { CollabInvitePicker } from "@/components/nexora/CollabInvitePicker";
import { useCreatorPreviewSettings } from "@/lib/creator-preview-settings";

type Step = "launch" | "lens" | "publish";
type DraftItem = { id: string; caption: string };
type Props = {
  userPlan: "free" | "pro" | "studio";
  media?: string; mediaType?: string; selectedMediaCount: number;
  frameRatio: MediaFrameRatio; onFrameRatioChange: (value: MediaFrameRatio) => void;
  filter: string; onFilterChange: (value: string) => void;
  filterIntensity: number; onFilterIntensityChange: (value: number) => void;
  previewFilter: string; contentType: ContentType; onContentTypeChange: (value: ContentType) => void;
  userId?: string; selectedCollaboratorIds: string[]; onCollaboratorsChange: (ids: string[]) => void;
  drafts: DraftItem[]; onRestoreDraft: (id: string) => void;
  onCapture: (url: string, type: string) => void; onCaptureError: (message: string) => void;
  onUploadFiles: (files: File[]) => void; onAppendFiles: (files: File[]) => void; accept: string;
  onNewComposition: () => void; onRemoveMedia: () => void;
  caption: string; onCaptionChange: (value: string) => void;
  tags: string; onTagsChange: (value: string) => void;
  audience: "public" | "private"; onAudienceChange: (value: "public" | "private") => void;
  shareToAcademicHub: boolean; onShareToAcademicHubChange: (value: boolean) => void;
  uploadLimits: string; error: string; note: string;
  uploadProgress: number | null; uploadStatus: string;
  publishDisabled: boolean; saveDraftDisabled: boolean;
  onPublish: () => void; onSaveDraft: () => void; onCancel: () => void;
  advancedEditor?: ReactNode;
};

const FRAME_OPTIONS: { value: MediaFrameRatio; label: string }[] = [
  { value: "original", label: "Original" }, { value: "1:1", label: "Square" }, { value: "4:5", label: "Portrait" }, { value: "16:9", label: "Landscape" },
];

const PLAN_CAPABILITIES = {
  free: { collaborators: 1, hotspots: 1, hashtags: 5, schedule: false, geoFence: false, filterCommit: false, audioBalance: false, multiStem: false, branching: false, label: "FREE" },
  pro: { collaborators: 5, hotspots: 5, hashtags: 15, schedule: true, geoFence: true, filterCommit: true, audioBalance: true, multiStem: false, branching: false, label: "PRO" },
  studio: { collaborators: Number.POSITIVE_INFINITY, hotspots: Number.POSITIVE_INFINITY, hashtags: 30, schedule: true, geoFence: true, filterCommit: true, audioBalance: true, multiStem: true, branching: true, label: "STUDIO" },
} as const;

const TILE_META = [
  { label: "Reel", icon: Film, type: "reel" as ContentType, hint: "9:16", tier: "free" },
  { label: "Video", icon: Video, type: "video" as ContentType, hint: "16:9", tier: "free" },
  { label: "Post", icon: ImageIcon, type: "post" as ContentType, hint: "Lens", tier: "free" },
  { label: "Story", icon: Sparkles, type: "story" as ContentType, hint: "24h", tier: "free" },
  { label: "Live", icon: Radio, type: "live" as ContentType, hint: "On air", tier: "free" },
  { label: "Edits", icon: WandSparkles, type: "reel" as ContentType, hint: "Remix", tier: "pro" },
  { label: "Channel", icon: Layers, type: "video" as ContentType, hint: "Premiere", tier: "studio" },
  { label: "Ad", icon: Megaphone, type: "ad" as ContentType, hint: "Campaign", tier: "studio" },
];

export default function CreatorStudioMobileFlow(props: Props) {
  const [step, setStep] = useState<Step>("launch");
  const [tab, setTab] = useState<"filters" | "audio" | "studio">("filters");
  const [cameraRequest, setCameraRequest] = useState(0);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [hotspots, setHotspots] = useState<Array<{ x: number; y: number }>>([]);
  const [ghostIntensity, setGhostIntensity] = useState(props.filterIntensity);
  const [ghostVoice, setGhostVoice] = useState(80);
  const [scheduled, setScheduled] = useState(false);
  const [geoFence, setGeoFence] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const pinchStart = useRef<{ distance: number; zoom: number } | null>(null);
  const navigate = useNavigate();
  const previewSettings = useCreatorPreviewSettings();
  const isPro = props.userPlan === "pro" || props.userPlan === "studio";
  const isStudio = props.userPlan === "studio";
  const hotspotLimit = isStudio ? Number.POSITIVE_INFINITY : isPro ? 5 : 1;
  const collaboratorLimit = PLAN_CAPABILITIES[props.userPlan].collaborators;
  const planCaps = PLAN_CAPABILITIES[props.userPlan];

  useEffect(() => { setPreviewZoom(1); pinchStart.current = null; }, [props.media]);
  useEffect(() => { setGhostIntensity(props.filterIntensity); }, [props.filterIntensity]);

  const distance = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) pinchStart.current = { distance: distance(event.touches), zoom: previewZoom };
  };
  const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 2 || !pinchStart.current) return;
    event.preventDefault();
    setPreviewZoom(Math.min(3, Math.max(.5, pinchStart.current.zoom * distance(event.touches) / pinchStart.current.distance)));
  };
  const goNext = () => {
    if (step === "launch") {
      // Surface the composition tools immediately when a multi-item selection
      // is ready, instead of hiding the carousel editor behind another tab.
      if (props.selectedMediaCount < 1) return;
      if (props.advancedEditor) setTab("studio");
      setStep("lens");
    } else if (step === "lens") setStep("publish");
    else props.onPublish();
  };
  const goBack = () => {
    if (step === "publish") setStep("lens");
    else if (step === "lens") setStep("launch");
    else props.onCancel();
  };
  const chooseFormat = (type: ContentType) => {
    props.onContentTypeChange(type);
    if (type === "live") void navigate({ to: "/live" });
    // Keep creators in Launch Matrix while they choose a format and add media.
    // The forward action is the only path into Lens Canvas, and it is disabled
    // until a valid media item has been selected.
  };
  const pinHotspot = (event: MouseEvent<HTMLDivElement>) => {
    if (hotspots.length >= hotspotLimit) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setHotspots((current) => [...current, { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }]);
  };
  const updateCollaborators = (ids: string[]) => {
    if (ids.length > collaboratorLimit) return;
    props.onCollaboratorsChange(ids);
  };
  const tagCount = props.tags.split(",").map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean).length;
  const updateTagsWithinLimit = (value: string) => {
    const count = value.split(",").map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean).length;
    if (count <= planCaps.hashtags) props.onTagsChange(value);
  };
  const ghostPreviewFilter =
    props.filter === "original" ? "none" :
    props.filter === "vivid" ? `saturate(${0.5 + ghostIntensity / 100 * 1.5})` :
    props.filter === "mono" ? `grayscale(${ghostIntensity / 100})` :
    props.filter === "cinema" ? `contrast(${0.9 + ghostIntensity / 100 * 0.4}) saturate(${0.8 + ghostIntensity / 100 * 0.4})` :
    `brightness(${0.9 + ghostIntensity / 100 * 0.15}) saturate(${0.85 + ghostIntensity / 100 * 0.3})`;
  const stageTitle = step === "launch" ? "Launch Matrix" : step === "lens" ? "Lens Canvas" : "Publish Deck";

  return (
    <div className="nx-forge fixed inset-0 z-40 flex h-[100dvh] flex-col overflow-hidden text-white lg:hidden">
      <style>{`
        .nx-forge{--nx-bg:#060711;--nx-panel:#0c1022;--nx-line:rgba(148,175,255,.2);--nx-cyan:#22d3ee;--nx-vio:#8b5cf6;--nx-pink:#ec4899;--nx-mut:#9aa5c4;background:radial-gradient(circle at 85% 0%,rgba(34,211,238,.16),transparent 45%),radial-gradient(circle at 15% 12%,rgba(139,92,246,.2),transparent 42%),var(--nx-bg);color:#eef2ff;font:500 12px/1.35 system-ui,sans-serif}
        .nx-forge button,.nx-forge input,.nx-forge textarea{font:inherit}.nx-glass{background:rgba(7,9,20,.84);border:1px solid var(--nx-line);backdrop-filter:blur(12px)}
        .nx-card{background:var(--nx-panel);border:1px solid var(--nx-line);border-radius:16px}
        .nx-tile{display:grid;place-items:center;gap:4px;min-width:0;padding:9px 3px;border-radius:14px;background:var(--nx-panel);border:1px solid var(--nx-line);color:#eef2ff}
        .nx-tile.active{border-color:rgba(236,72,153,.65);box-shadow:0 0 15px rgba(236,72,153,.17)}
        .nx-tile:disabled{opacity:.58}.nx-small{font-size:9px;color:var(--nx-mut)}
        .nx-action{border-radius:999px;background:linear-gradient(135deg,var(--nx-vio),var(--nx-cyan));color:#041018;font-weight:800;padding:9px 16px}
        .nx-chip{border:1px solid var(--nx-line);border-radius:999px;padding:5px 10px;background:rgba(255,255,255,.045);color:#cbd5e1;font-size:10px}
        .nx-chip.active{border-color:var(--nx-cyan);color:var(--nx-cyan);background:rgba(34,211,238,.1)}
        .nx-stage{position:relative;min-height:0;flex:1;border:1px solid rgba(34,211,238,.34);border-radius:18px;overflow:hidden;background:radial-gradient(circle at 50% 45%,#222044,#0d1228 62%,#080b18)}
        .nx-stage:before{content:"";position:absolute;inset:9px;border:1px dashed rgba(34,211,238,.38);border-radius:12px;pointer-events:none;z-index:2}
        .nx-bracket{position:absolute;width:18px;height:18px;border-color:rgba(34,211,238,.8);border-style:solid;z-index:3;pointer-events:none}
        .nx-bracket.tl{top:13px;left:13px;border-width:1px 0 0 1px}.nx-bracket.tr{top:13px;right:13px;border-width:1px 1px 0 0}.nx-bracket.bl{bottom:13px;left:13px;border-width:0 0 1px 1px}.nx-bracket.br{bottom:13px;right:13px;border-width:0 1px 1px 0}
        .nx-forge input[type=range]{width:100%;accent-color:var(--nx-cyan)}.nx-forge textarea,.nx-forge input[type=text]{background:rgba(255,255,255,.045);border:1px solid var(--nx-line);border-radius:11px;padding:9px;color:#eef2ff;width:100%;outline:none}
        .nx-aurora{border:1px solid transparent;background:linear-gradient(var(--nx-panel),var(--nx-panel)) padding-box,conic-gradient(from var(--nx-angle,0deg),#22d3ee,#8b5cf6,#ec4899,#22d3ee) border-box}
        .nx-forge .nx-scroll{min-height:0;overflow:hidden;scrollbar-width:none}
        .nx-forge .nx-lens-tools{max-height:35dvh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(34,211,238,.35) transparent}
        .nx-forge .nx-lens-tools::-webkit-scrollbar{width:4px}.nx-forge .nx-lens-tools::-webkit-scrollbar-thumb{background:rgba(34,211,238,.35);border-radius:8px}
        .nx-forge .nx-lens-stage{height:min(24dvh,205px);min-height:150px;flex:none}
        .nx-forge .nx-canvas-frame{height:100%;max-width:100%;flex:0 1 auto;overflow:hidden;position:relative;border:1px solid rgba(34,211,238,.45);border-radius:12px;background:#050711}
        .nx-forge .nx-canvas-frame img,.nx-forge .nx-canvas-frame video{display:block;width:100%;height:100%}
        .nx-forge .nx-lens-zoom{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:9px}
        @media(max-height:700px){.nx-forge .nx-lens-stage{height:20dvh;min-height:125px}.nx-forge .nx-lens-tools{max-height:31dvh}}.nx-forge .nx-scroll::-webkit-scrollbar{display:none}.nx-zone-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;font-size:9px;font-weight:800;letter-spacing:.12em;color:#9aa5c4;text-transform:uppercase}.nx-zone{border:1px solid var(--nx-line);border-radius:15px;padding:7px;background:rgba(12,16,34,.78)}.nx-forge .nx-tile{min-height:58px;padding:6px 2px}.nx-forge .nx-tile svg{height:15px;width:15px}.nx-forge .nx-mini{font-size:8px;line-height:1.15}.nx-forge .nx-publish-grid{display:grid;grid-template-columns:minmax(104px,.72fr) minmax(0,1.5fr);gap:7px;min-height:0;flex:1}.nx-forge .nx-publish-fields{display:grid;grid-template-columns:1fr 1fr;align-content:start;gap:5px}.nx-forge .nx-publish-fields details{min-width:0;padding:7px}.nx-forge .nx-publish-fields summary{font-size:9px}.nx-forge .nx-publish-fields .nx-wide{grid-column:1/-1}.nx-forge .nx-compact-caption textarea{min-height:54px!important;padding:6px!important;font-size:10px!important}.nx-forge .nx-compact-check{padding:6px;font-size:9px}.nx-forge .nx-compact-checklist{display:grid;grid-template-columns:1fr 1fr;gap:3px;font-size:8px}.nx-forge .nx-publish-layout{display:flex;min-height:0;flex:1;flex-direction:column;gap:7px}.nx-forge .nx-publish-preview{display:grid;grid-template-columns:68px minmax(0,1fr);gap:9px;align-items:center;padding:8px}.nx-forge .nx-publish-preview-media{height:68px;width:68px;border-radius:11px;overflow:hidden;background:#050711;display:flex;align-items:center;justify-content:center}.nx-forge .nx-publish-caption{padding:8px}.nx-forge .nx-publish-caption textarea{min-height:52px!important;font-size:11px!important}.nx-forge .nx-publish-options{display:grid;grid-template-columns:1fr 1fr;gap:6px;min-height:0}.nx-forge .nx-publish-options details{min-width:0;padding:8px}.nx-forge .nx-publish-options summary{display:flex;align-items:center;justify-content:space-between;gap:5px;list-style:none;cursor:pointer;font-size:10px;font-weight:750}.nx-forge .nx-publish-options summary::-webkit-details-marker{display:none}.nx-forge .nx-publish-options summary span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nx-forge .nx-publish-options details[open]{grid-column:1/-1}.nx-forge .nx-publish-options input[type=text]{font-size:10px;padding:7px}.nx-forge .nx-publish-options .nx-limit-line{display:flex;justify-content:space-between;gap:8px;font-size:9px;color:#cbd5e1}.nx-forge .nx-publish-options .nx-limit-line b{color:#67e8f9}.nx-forge .nx-forward{display:flex;align-items:center;gap:7px;padding:9px 15px;border-radius:999px;background:linear-gradient(110deg,#8b5cf6,#22d3ee);color:#06111c;font-size:11px;font-weight:850;box-shadow:0 0 18px rgba(34,211,238,.2)}
        @media(prefers-reduced-motion:no-preference){.nx-aurora{animation:nx-turn 7s linear infinite}@keyframes nx-turn{to{--nx-angle:360deg}}}
      `}</style>

      <header className="nx-glass flex h-12 shrink-0 items-center gap-2 px-3">
        <button type="button" aria-label="Back" onClick={goBack} className="rounded-full px-2 py-1 text-lg">{step === "launch" ? "×" : "←"}</button>
        <div className="min-w-0"><p className="text-xs font-bold tracking-wide">NEXORA · CREATOR FORGE</p><p className="text-[10px] text-slate-400">{stageTitle} · Stage {step === "launch" ? "01" : step === "lens" ? "02" : "03"}</p></div>
        <span className="ml-auto rounded-full border border-cyan-300/30 bg-cyan-300/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-cyan-300">{props.userPlan} tier</span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
            {(["launch","lens","publish"] as Step[]).map((item,index)=><button key={item} type="button" onClick={()=>setStep(item)} disabled={item!=="launch"&&props.selectedMediaCount<1} className={"rounded-xl border px-1.5 py-1.5 text-[10px] font-semibold disabled:opacity-30 "+(step===item?"border-cyan-300/60 bg-cyan-300/10 text-cyan-200":"border-white/10 bg-white/[.03] text-slate-500")}>{String(index+1).padStart(2,"0")} · {item==="launch"?"Launch":item==="lens"?"Lens":"Publish"}</button>)}
          </div>
        </div>
        <input ref={fileInput} type="file" accept={props.accept} multiple className="sr-only" aria-label="Add carousel slides" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";if(files.length){if(step==="lens")props.onAppendFiles(files);else props.onUploadFiles(files);}}}/>

        {step === "launch" && <section className="flex min-h-0 flex-1 flex-col gap-2.5">
          <div className="flex items-center justify-between"><div><p className="text-sm font-bold">Choose your launch vector</p><p className="text-[10px] text-slate-400">Primary formats · Streams & growth</p></div><span className="text-[9px] text-cyan-300">ORBITAL GRID</span></div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="nx-zone"><div className="nx-zone-title"><span>Primary formats</span><span className="text-cyan-300">01</span></div><div className="grid grid-cols-4 gap-1">{TILE_META.slice(0,4).map((item,index)=>{const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>chooseFormat(item.type)} className={`nx-tile ${props.contentType===item.type?"active":""}`}><Icon className="text-cyan-300"/><span className="nx-mini font-semibold">{item.label}</span><small className="nx-small">{item.hint}</small></button>})}</div></div>
            <div className="nx-zone"><div className="nx-zone-title"><span>Streams & growth</span><span className="text-violet-300">02</span></div><div className="grid grid-cols-4 gap-1">{TILE_META.slice(4).map(item=>{const locked=(item.tier==="pro"&&!isPro)||(item.tier==="studio"&&!isStudio);const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>locked?void navigate({to:"/subscriptions"}):chooseFormat(item.type)} className="nx-tile"><Icon className="text-violet-300"/><span className="nx-mini font-semibold">{item.label}</span><small className="nx-small">{locked?"Upgrade":item.hint}</small></button>})}</div></div>
          </div>
          <div className="nx-card flex items-center gap-3 p-2">
            <svg viewBox="0 0 44 44" className="h-10 w-10 shrink-0 -rotate-90"><circle cx="22" cy="22" r="17" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="4"/><circle cx="22" cy="22" r="17" fill="none" stroke="#22d3ee" strokeWidth="4" strokeDasharray="107" strokeDashoffset="80" strokeLinecap="round"/></svg>
            <div className="min-w-0 flex-1"><p className="text-[11px] font-semibold">Vault & upload allowance</p><p className="text-[9px] text-slate-400">Your active plan limits · tap to review</p></div><span className="rounded-full bg-cyan-300/10 px-2 py-1 text-[9px] text-cyan-200">LIVE</span>
          </div>
          <div className="nx-card min-h-0 flex-1 overflow-hidden p-3">
            <div className="flex items-center justify-between"><p className="text-xs font-semibold">Media intake</p><span className="text-[9px] text-slate-400">{props.media?"MEDIA READY":"AWAITING MEDIA"}</span></div>
            <div className={`mt-2 flex h-[min(22dvh,150px)] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-300/30 bg-cyan-300/[.035] ${props.media?"nx-aurora":""}`}>
              {props.media ? (props.mediaType?.startsWith("video/")?<video src={props.media} muted playsInline preload={previewSettings.videoPreload} className="h-full max-w-full object-contain"/>:<img src={props.media} alt="Selected upload" className="h-full max-w-full object-contain"/>) : <><ImagePlus className="h-7 w-7 text-cyan-300"/><span className="text-[10px] text-slate-400">Capture or select media</span></>}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <Button type="button" variant="outline" size="sm" className="h-8 text-[10px]" onClick={()=>setCameraRequest(n=>n+1)}><Camera className="mr-1 h-3 w-3"/>Camera</Button>
              <Button type="button" variant="outline" size="sm" className="h-8 text-[10px]" onClick={()=>fileInput.current?.click()}><Upload className="mr-1 h-3 w-3"/>Select content for Lens</Button>
              <Button type="button" variant="outline" size="sm" className="h-8 text-[10px]" onClick={props.onNewComposition}><Plus className="mr-1 h-3 w-3"/>New</Button>
            </div>
            <StudioCapture onCapture={props.onCapture} onError={props.onCaptureError} openRequest={cameraRequest} hiddenWhenIdle/>
            <div className="mt-2 flex gap-2 overflow-x-auto">{props.drafts.slice(0,4).map(draft=><button key={draft.id} type="button" onClick={()=>props.onRestoreDraft(draft.id)} className="nx-chip shrink-0">{draft.caption||"Untitled draft"}</button>)}</div>
          </div>
        </section>}

        {step === "lens" && <section className="flex min-h-0 flex-1 flex-col gap-2 pb-1">
          <div className="flex shrink-0 items-center justify-between"><div><p className="text-sm font-bold">Lens Canvas</p><p className="text-[10px] text-slate-400">Frame · focus · inspect</p></div><span className="text-[9px] text-cyan-300">SAFE-ZONE HUD</span></div>
          <div ref={canvasRef} onClick={pinHotspot} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={e=>{if(e.touches.length<2)pinchStart.current=null}} onTouchCancel={()=>{pinchStart.current=null}} className="nx-stage nx-lens-stage nx-aurora flex items-center justify-center touch-none p-2">
            <div className="nx-canvas-frame" style={{aspectRatio:props.frameRatio==="original"?"4 / 5":props.frameRatio.replace(":"," / ")}}>
              {props.media?(props.mediaType?.startsWith("video/")?<video src={props.media} controls playsInline preload={previewSettings.videoPreload} style={{filter:ghostPreviewFilter,transform:"scale("+previewZoom+")",objectFit:props.frameRatio==="original"?"contain":"cover",objectPosition:"center"}}/>:<img src={props.media} alt="Lens canvas preview" style={{filter:ghostPreviewFilter,transform:"scale("+previewZoom+")",objectFit:props.frameRatio==="original"?"contain":"cover",objectPosition:"center"}}/>):<div className="flex h-full items-center justify-center text-center text-slate-400"><ImagePlus className="mx-auto mb-2 h-8 w-8"/><p className="text-xs">Your media preview appears here</p></div>}
              <div className="nx-bracket tl"/><div className="nx-bracket tr"/><div className="nx-bracket bl"/><div className="nx-bracket br"/>
              <span className="absolute bottom-2 left-2 z-10 rounded-full bg-black/65 px-2 py-1 text-[8px] text-cyan-100">NEXORA HUD SAFE AREA</span>
              {hotspots.map((point,index)=><button key={index} type="button" onClick={e=>e.stopPropagation()} style={{left:(point.x*100)+"%",top:(point.y*100)+"%"}} className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-cyan-300 text-[10px] font-black text-slate-950 shadow-[0_0_14px_#22d3ee]">{index+1}</button>)}
            </div>
          </div>
          <div className="nx-zone shrink-0">
            <div className="flex items-center justify-between gap-2"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Output frame</span><span className="text-[9px] text-cyan-200">{props.frameRatio==="original"?"Original size":props.frameRatio==="1:1"?"Square · 1:1":props.frameRatio==="4:5"?"Portrait · 4:5":"Landscape · 16:9"}</span></div>
            <div className="mt-1 flex gap-1 overflow-x-auto">{FRAME_OPTIONS.map(frame=><button key={frame.value} type="button" onClick={()=>props.onFrameRatioChange(frame.value)} aria-pressed={props.frameRatio===frame.value} className={"nx-chip shrink-0 "+(props.frameRatio===frame.value?"active":"")}>{frame.label}</button>)}</div>
            <div className="nx-lens-zoom mt-2"><span className="text-[9px] text-slate-300">Zoom</span><input aria-label="Lens preview zoom" type="range" min="0.5" max="3" step="0.05" value={previewZoom} onChange={e=>setPreviewZoom(Number(e.target.value))}/><button type="button" className="nx-chip" onClick={()=>setPreviewZoom(1)}>{Math.round(previewZoom*100)}% · Reset</button></div>
          </div>
          <div className="nx-card flex shrink-0 items-center justify-between gap-2 p-2"><span className="text-[9px] text-slate-300">⌕ Pinch or slider to zoom</span><span className="text-[9px] text-cyan-300">{hotspots.length}/{hotspotLimit===Infinity?"∞":hotspotLimit} hotspots</span><button type="button" className="nx-chip" onClick={()=>setHotspots([])}>Clear</button></div>
          <div className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#0c1022] p-1">{(["filters","audio","studio"] as const).map(item=><button key={item} type="button" onClick={()=>setTab(item)} aria-pressed={tab===item} className={"rounded-lg py-2 text-[10px] font-semibold capitalize "+(tab===item?"bg-violet-500/25 text-white":"text-slate-400")}>{item}</button>)}</div>
          <div className="nx-card nx-lens-tools min-h-0 shrink-0 p-2.5">
            {tab==="filters"&&<><div className="mb-1 flex justify-between text-[10px]"><span>Ghost filter preview · {props.filter}</span><b>{ghostIntensity}%</b></div><input aria-label="Filter intensity preview" type="range" min="0" max="100" value={ghostIntensity} onChange={e=>setGhostIntensity(Number(e.target.value))}/><div className="mt-1 flex gap-1 overflow-x-auto">{["original","vivid","mono","cinema","soft"].map(value=><button key={value} type="button" onClick={()=>props.onFilterChange(value)} className={"nx-chip shrink-0 capitalize "+(props.filter===value?"active":"")}>{value}</button>)}</div><button type="button" className="nx-chip mt-2 w-full" onClick={()=>planCaps.filterCommit?props.onFilterIntensityChange(ghostIntensity):void navigate({to:"/subscriptions"})}>Commit filter{planCaps.filterCommit?"":" · Pro unlock"}</button></>}
            {tab==="audio"&&<><div className="mb-1 flex justify-between text-[10px]"><span>Ghost audio balance</span><b>{ghostVoice}%</b></div><input aria-label="Audio mix preview" type="range" min="0" max="100" value={ghostVoice} onChange={e=>setGhostVoice(Number(e.target.value))}/><p className="mt-1 text-[9px] text-slate-400">Preview voice / soundtrack balance. Multi-stem export is available on Studio.</p><button type="button" className="nx-chip mt-2 w-full" onClick={()=>planCaps.audioBalance?undefined:void navigate({to:"/subscriptions"})}>Commit audio balance{planCaps.audioBalance?" · Pro+":" · Pro unlock"}</button><p className="mt-1 text-[9px] text-slate-400">{planCaps.multiStem?"Studio multi-stem tools enabled.":"Multi-stem separation and ducking · Studio."}</p></>}
            {tab==="studio"&&<><p className="text-[10px]">Carousel composition · Branching takes · Beat-snap · Provenance seal</p><p className="mt-1 text-[9px] text-slate-400">{isStudio?"Studio tools ready for this project.":"Carousel editing is available; premium export tools unlock with Studio."}</p>{props.media&&<button type="button" className="nx-chip mt-2 w-full border-cyan-300/40 text-cyan-200" onClick={()=>fileInput.current?.click()}>＋ Add slide</button>}<div className="mt-2">{props.advancedEditor??<button type="button" className="nx-chip w-full" onClick={()=>void navigate({to:"/subscriptions"})}>Open Studio tools</button>}</div></>}
          </div>
        </section>}

        {step === "publish" && <section className="nx-publish-layout">
          <div className="flex shrink-0 items-center justify-between"><div><p className="text-sm font-bold">Publish your creation</p><p className="text-[10px] text-slate-400">A clean final check before it goes live.</p></div><span className="rounded-full border border-cyan-300/25 bg-cyan-300/10 px-2.5 py-1 text-[9px] font-bold text-cyan-200">{planCaps.label} PLAN</span></div>
          <div className="nx-card nx-publish-preview shrink-0">
            <div className="nx-publish-preview-media">{props.media?(props.mediaType?.startsWith("video/")?<video src={props.media} muted playsInline preload="none" className="h-full w-full object-cover"/>:<img src={props.media} alt="Publish preview" className="h-full w-full object-cover"/>):<ImagePlus className="h-6 w-6 text-slate-500"/>}</div>
            <div className="min-w-0"><div className="flex items-center gap-1.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-300 text-[9px] font-black text-slate-950">N</span><span className="truncate text-[10px] font-bold">Your NEXORA profile</span><span className="ml-auto text-[8px] text-emerald-300">● PREVIEW</span></div><p className="mt-1 line-clamp-2 text-[10px] text-slate-300">{props.caption||"Your caption will appear here."}</p>{props.shareToAcademicHub&&<span className="mt-1 inline-flex rounded-full bg-violet-400/15 px-2 py-0.5 text-[8px] text-violet-200">Academic Hub</span>}</div>
          </div>
          <label className="nx-card nx-publish-caption block shrink-0 text-[10px] font-bold">Caption<CaptionField value={props.caption} onChange={props.onCaptionChange} rows={2} placeholder="Write a short, engaging caption…" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-white/[.04] p-2 text-xs font-normal text-white outline-none"/></label>
          <div className="nx-publish-options">
            <details className="nx-card"><summary><span>＃ Hashtags</span><b className="text-cyan-300">{tagCount}/{planCaps.hashtags}</b></summary><input type="text" className="mt-2" value={props.tags} onChange={e=>updateTagsWithinLimit(e.target.value)} aria-label="Hashtags" placeholder="creators, nexora"/></details>
            <details className="nx-card"><summary><span>＋ Collaborators</span><b className="text-cyan-300">{props.selectedCollaboratorIds.length}/{collaboratorLimit===Infinity?"∞":collaboratorLimit}</b></summary>{props.userId&&<div className="mt-2"><CollabInvitePicker userId={props.userId} selectedIds={props.selectedCollaboratorIds} onChange={updateCollaborators} maxSelected={collaboratorLimit}/></div>}<p className="mt-1 text-[8px] text-slate-500">Your {planCaps.label.toLowerCase()} collaborator allowance.</p></details>
            <details className="nx-card"><summary><span>◷ Timing & location</span><b className="text-cyan-300">{scheduled||geoFence?"SET":"NOW"}</b></summary><label className="mt-2 flex items-center justify-between gap-2 text-[9px]"><span>Schedule drop{!planCaps.schedule?" · Pro":""}</span><input type="checkbox" checked={scheduled} disabled={!planCaps.schedule} onChange={e=>setScheduled(e.target.checked)}/></label><label className="mt-2 flex items-center justify-between gap-2 text-[9px]"><span>Geo-fence{!planCaps.geoFence?" · Pro":""}</span><input type="checkbox" checked={geoFence} disabled={!planCaps.geoFence} onChange={e=>setGeoFence(e.target.checked)}/></label></details>
            <details className="nx-card"><summary><span>◉ Audience</span><b className="text-cyan-300">{props.audience==="public"?"PUBLIC":"PRIVATE"}</b></summary><select value={props.audience} onChange={e=>props.onAudienceChange(e.target.value==="private"?"private":"public")} className="mt-2 w-full rounded-lg border border-white/10 bg-[#10152a] p-2 text-[10px]"><option value="public">Public</option><option value="private">Only me</option></select><p className="mt-1 text-[8px] text-slate-500">{props.uploadLimits}</p></details>
            <label className="nx-card flex min-w-0 items-center gap-2 p-2 text-[9px]"><input type="checkbox" checked={props.shareToAcademicHub} onChange={e=>props.onShareToAcademicHubChange(e.target.checked)}/><span className="min-w-0">Academic Hub</span></label>
            <details className="nx-card"><summary><span>Plan features</span><b className="text-cyan-300">{planCaps.label}</b></summary><div className="mt-2 grid gap-1.5"><div className="nx-limit-line"><span>Hotspots</span><b>{planCaps.hotspots===Infinity?"Unlimited":planCaps.hotspots}</b></div><div className="nx-limit-line"><span>Hashtags</span><b>{planCaps.hashtags}</b></div><div className="nx-limit-line"><span>Collaborators</span><b>{planCaps.collaborators===Infinity?"Unlimited":planCaps.collaborators}</b></div><div className="nx-limit-line"><span>Schedule / Geo-fence</span><b>{planCaps.schedule?"Included":"Pro"}</b></div><div className="nx-limit-line"><span>Multi-stem / Branching</span><b>{planCaps.multiStem?"Included":"Studio"}</b></div></div><p className="mt-2 text-[8px] text-slate-500">Storage and upload allowances follow your live account policy.</p></details>
          </div>
          <div className="nx-card shrink-0 p-2">
            <div className="flex items-center justify-between text-[9px]"><span className="font-bold">Pre-flight check</span><span className={props.caption.trim().length>=10&&!!props.media?"text-emerald-300":"text-amber-300"}>{props.caption.trim().length>=10&&props.media?"● READY":"● NEEDS REVIEW"}</span></div><div className="nx-compact-checklist mt-1 text-slate-400"><span>{props.caption.trim().length>=10?"✓":"○"} Caption</span><span>{props.media?"✓":"○"} Media</span><span>✓ Safe-zone</span><span>{hotspots.length} hotspot{hotspots.length===1?"":"s"}</span></div>
          </div>
        </section>}

        {(props.error||props.note)&&<p role={props.error?"alert":"status"} className="shrink-0 truncate text-[10px] text-rose-300">{props.error||props.note}</p>}
      </main>

      {props.uploadProgress!==null&&<div className="nx-glass shrink-0 px-3 pt-2"><CreatorPublishProgress progress={props.uploadProgress} status={props.uploadStatus||"Publishing content..."} className="border-white/10 bg-white/[0.04] text-white"/></div>}
      <footer className="nx-glass flex h-14 shrink-0 items-center justify-between gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
        <div className="flex gap-2 text-[9px] text-slate-400"><span>{step==="launch"?"01 / 03":step==="lens"?"02 / 03":"03 / 03"}</span><span>·</span><span>{props.selectedMediaCount>0?`${props.selectedMediaCount} item${props.selectedMediaCount===1?"":"s"} selected`:"No content selected"}</span></div>
        <div className="flex items-center gap-2"><button type="button" aria-label="Previous stage" onClick={goBack} disabled={step==="launch"} className="nx-chip grid h-9 w-9 shrink-0 place-items-center disabled:opacity-30"><ArrowLeft className="h-4 w-4"/></button><Button type="button" variant="ghost" size="sm" className="text-[10px]" onClick={props.onSaveDraft} disabled={props.saveDraftDisabled}>Save</Button><button type="button" aria-label={step==="launch"?"Move selected content from Matrix to Lens":step==="lens"?"Move to Publish Deck":"Publish creation"} className="nx-forward" disabled={step==="publish"?props.publishDisabled:step==="launch"&&props.selectedMediaCount<1} onClick={goNext}><span>{step==="launch"?"Move to Lens":step==="lens"?"Open Publish":"Publish"}</span>{step==="publish"?<Sparkles className="h-4 w-4"/>:<ArrowRight className="h-4 w-4"/>}</button></div>
      </footer>

      <nav aria-label="NEXORA main navigation" className="nx-glass grid h-[58px] shrink-0 grid-cols-7 items-center border-t border-white/10 px-1 pb-[env(safe-area-inset-bottom)]">
        <button type="button" onClick={() => void navigate({ to: "/" })} className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold text-slate-400" aria-label="Home">
          <Home className="h-[17px] w-[17px]" /><span>Home</span>
        </button>
        <button type="button" onClick={() => { if (props.selectedMediaCount > 0) setStep("lens"); }} disabled={props.selectedMediaCount < 1} className={`flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold ${step === "lens" ? "text-cyan-300" : "text-slate-400"} disabled:opacity-30`} aria-label="Lens">
          <Compass className="h-[17px] w-[17px]" /><span>Lens</span>
        </button>
        <button type="button" onClick={() => void navigate({ to: "/reels" })} className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold text-slate-400" aria-label="Reels">
          <Film className="h-[17px] w-[17px]" /><span>Reels</span>
        </button>
        <button type="button" onClick={() => setStep("launch")} className="mx-auto grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-violet-500 via-pink-500 to-cyan-400 text-xl font-black text-white shadow-lg shadow-cyan-500/20" aria-label="Create">
          <Plus className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => void navigate({ to: "/videos" })} className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold text-slate-400" aria-label="Videos">
          <Clapperboard className="h-[17px] w-[17px]" /><span>Videos</span>
        </button>
        <button type="button" onClick={() => void navigate({ to: "/messages" })} className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold text-slate-400" aria-label="Inbox">
          <MessageCircle className="h-[17px] w-[17px]" /><span>Inbox</span>
        </button>
        <button type="button" onClick={() => void navigate({ to: "/wallet" })} className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-[9px] font-semibold text-slate-400" aria-label="Vault">
          <Wallet className="h-[17px] w-[17px]" /><span>Vault</span>
        </button>
      </nav>
    </div>
  );
}
