import { useEffect, useMemo, useRef, useState } from "react";
import { getCreateMediaFilterCss } from "@/lib/create-media-effects";
import { CollabInvitePicker } from "@/components/nexora/CollabInvitePicker";
import { ArrowLeft, ChevronDown, ImagePlus, Layers, MapPin, Music2, Send, SlidersHorizontal, Users, X, Crop, ZoomIn, AudioLines, Type, Image as ImageIcon, Ratio, Clapperboard, Radio, Video } from "lucide-react";

type Mode = "post" | "story" | "reel";
type ProductTag = { name: string; price: string; currency: "KES" | "USD"; url: string };
type ChannelOption = { id: string; name: string };
type Props = {
  media?: string;
  mediaType?: string;
  mediaItems?: Blob[];
  caption: string;
  onCaptionChange: (value: string) => void;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onFilterChange: (filter: string) => void;
  onRatioChange: (ratio: "square" | "portrait" | "reel") => void;
  onFiles: (files: File[]) => void;
  onAppendFiles: (files: File[]) => void;
  onPublish: () => void;
  onSaveDraft: () => void;
  onBack: () => void;
  onLive: () => void;
  error?: string;
  note?: string;
  userId?: string;
  selectedCollaboratorIds?: string[];
  onCollaboratorsChange?: (ids: string[]) => void;
  maxCollaborators?: number;
  audience?: "public" | "private";
  onAudienceChange?: (audience: "public" | "private") => void;
  boostAfterPublish?: boolean;
  onBoostAfterPublishChange?: (enabled: boolean) => void;
  partnershipLabelEnabled?: boolean;
  onPartnershipLabelChange?: (enabled: boolean) => void;
  productTags?: ProductTag[];
  onProductTagsChange?: (products: ProductTag[]) => void;
  channels?: ChannelOption[];
  selectedChannelId?: string;
  onChannelChange?: (channelId: string) => void;
};

const filters = [
  { name: "Normal", id: "original" },
  { name: "Clarendon", id: "vivid" },
  { name: "Gingham", id: "cinema" },
  { name: "Moon", id: "mono" },
  { name: "Lark", id: "vivid" },
  { name: "Reyes", id: "soft" },
];

export function InstagramCreateUploadFlow({
  media, mediaType, mediaItems = [], caption, onCaptionChange, mode, onModeChange, onFilterChange, onRatioChange, onFiles, onAppendFiles,
  onPublish, onSaveDraft, onBack, onLive, error, note,
  userId, selectedCollaboratorIds = [], onCollaboratorsChange, maxCollaborators = 5,
  audience: publishAudience = "public", onAudienceChange,
  boostAfterPublish = false, onBoostAfterPublishChange, partnershipLabelEnabled = false, onPartnershipLabelChange,
  productTags = [], onProductTagsChange, channels = [], selectedChannelId = "", onChannelChange,
}: Props) {
  const [step, setStep] = useState<"picker" | "edit" | "share">("picker");
  const [activeIndex, setActiveIndex] = useState(0);
  const previewItems = useMemo(() => mediaItems.map((file) => ({ url: URL.createObjectURL(file), type: file.type })), [mediaItems]);
  useEffect(() => () => previewItems.forEach((item) => URL.revokeObjectURL(item.url)), [previewItems]);
  const activeMedia = previewItems[activeIndex]?.url ?? media;
  const activeMediaType = previewItems[activeIndex]?.type ?? mediaType;
  const [filter, setFilter] = useState(filters[0]);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [cropPosition, setCropPosition] = useState({ x: 50, y: 50 });
  const cropDragRef = useRef<{ x: number; y: number; cropX: number; cropY: number } | null>(null);
  const [ratio, setRatio] = useState<"square" | "portrait" | "reel">(mode === "reel" || mode === "story" ? "reel" : "square");
  const [allowComments, setAllowComments] = useState(true);
  const [location, setLocation] = useState("");
  const [tag, setTag] = useState("");
  const [music, setMusic] = useState("");
  const [modal, setModal] = useState<"location" | "tag" | "music" | null>(null);
  const [modalValue, setModalValue] = useState("");
  const [multi, setMulti] = useState(false);
  const [overlayText, setOverlayText] = useState("");
  const [showTextInput, setShowTextInput] = useState(false);
  const [productPanelOpen, setProductPanelOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const isVideo = !!activeMediaType?.startsWith("video/");
  const filterCss = useMemo(() => {
    return [getCreateMediaFilterCss(filter.id, 80), `brightness(${1 + brightness / 100})`, `contrast(${1 + contrast / 100})`, `saturate(${1 + saturation / 100})`].filter((v) => v !== "none").join(" ");
  }, [filter, brightness, contrast, saturation]);

  const pickFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const picked = Array.from(files);
    if (multi) onAppendFiles(picked);
    else onFiles(picked);
    if (fileRef.current) fileRef.current.value = "";
  };
  const chooseMode = (next: Mode) => {
    onModeChange(next);
    const nextRatio = next === "reel" || next === "story" ? "reel" : "square";
    setRatio(nextRatio);
    onRatioChange(nextRatio);
  };
  const openModal = (kind: "location" | "tag" | "music") => {
    setModal(kind);
    setModalValue(kind === "location" ? location : kind === "tag" ? tag : music);
  };
  const saveModal = () => {
    if (modal === "location") setLocation(modalValue);
    if (modal === "tag") setTag(modalValue);
    if (modal === "music") setMusic(modalValue);
    setModal(null);
  };
  const goPublish = () => {
    onPublish();
  };
  const emptyProductTag: ProductTag = { name: "", price: "", currency: "KES", url: "" };
  const productTagDrafts = productTags.length ? productTags : [emptyProductTag];
  const updateProductTag = (index: number, patch: Partial<ProductTag>) => {
    const next = productTags.length ? [...productTags] : [emptyProductTag];
    next[index] = { ...(next[index] ?? emptyProductTag), ...patch };
    onProductTagsChange?.(next.slice(0, 10));
  };
  const addProductTag = () => {
    const next = productTags.length ? [...productTags] : [emptyProductTag];
    if (next.length < 10) onProductTagsChange?.([...next, emptyProductTag]);
  };
  const removeProductTag = (index: number) => {
    onProductTagsChange?.(productTags.filter((_, itemIndex) => itemIndex !== index));
  };

  return (
    <main data-testid="nexora-instagram-create-flow" className="relative mx-auto flex h-[calc(100dvh-4rem)] min-h-0 w-full max-w-[560px] flex-col overflow-hidden border-x border-white/10 bg-black text-white">
      <header className="z-10 flex h-[50px] shrink-0 items-center justify-between border-b border-white/10 bg-black px-3.5">
        {step === "picker" ? (
          <button type="button" onClick={onBack} aria-label="Close create" className="grid h-9 w-8 place-items-center text-lg"><X size={19}/></button>
        ) : (
          <button type="button" onClick={() => setStep(step === "share" ? "edit" : "picker")} aria-label="Go back" className="grid h-9 w-8 place-items-center"><ArrowLeft size={20}/></button>
        )}
        <b className="text-[15px] font-bold">{step === "picker" ? mode === "reel" ? "New reel" : mode === "story" ? "Add to story" : "New post" : step === "edit" ? mode === "story" ? "Story" : "Edit" : mode === "reel" ? "New reel" : "New post"}</b>
        {step === "picker" ? (
          <button type="button" onClick={() => setStep("edit")} disabled={!media} className="px-1 text-sm font-bold text-sky-400 disabled:opacity-40">Next</button>
        ) : step === "edit" ? (
          <button type="button" onClick={() => setStep("share")} disabled={!media || mode === "story"} className="px-1 text-sm font-bold text-sky-400 disabled:opacity-40">Next</button>
        ) : <span className="w-7"/>}
      </header>

      {step === "picker" && <>
        <div className={`relative flex w-full shrink-0 items-center justify-center overflow-hidden bg-[#0c0c0c] ${ratio === "reel" ? "aspect-[9/13] max-h-[47dvh]" : ratio === "portrait" ? "aspect-[4/5] max-h-[48dvh]" : "aspect-square"}`}>
          {activeMedia ? isVideo ? <video src={activeMedia} muted playsInline loop autoPlay className="h-full w-full object-cover"/> : <img src={activeMedia} alt="Selected upload preview" className="h-full w-full object-cover"/> : <div className="flex flex-col items-center gap-3 text-white/45"><ImagePlus size={38}/><span className="text-xs">Select photos or videos to get started</span><button type="button" onClick={() => fileRef.current?.click()} className="rounded-full bg-sky-500 px-4 py-2 text-xs font-bold text-white">＋ Upload</button></div>}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
            <button type="button" onClick={() => { const next = ratio === "square" ? "portrait" : ratio === "portrait" ? "reel" : "square"; setRatio(next); onRatioChange(next); }} className="grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/65 text-sm">⤢</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="rounded-full border border-white/15 bg-black/65 px-3 py-2 text-[11px] font-bold">＋ Add media</button>
          </div>
          {overlayText && <span className="absolute left-1/2 top-1/2 max-w-[80%] -translate-x-1/2 -translate-y-1/2 text-center text-2xl font-black drop-shadow-[0_2px_8px_rgba(0,0,0,.9)]">{overlayText}</span>}
        </div>
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/10 px-3">
          <button type="button" className="flex items-center gap-1 text-sm font-bold">Recents <ChevronDown size={14}/></button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} className="rounded-full bg-[#262626] px-3 py-1.5 text-[11px] font-semibold">＋ Upload</button>
            <button type="button" onClick={() => setMulti(!multi)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${multi ? "bg-sky-500" : "bg-[#262626]"}`}><Layers size={12} className="mr-1 inline"/> Select multiple</button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-black px-6 text-center">
          {media ? <><p className="text-xs text-white/55">{multi ? "Multiple selection enabled · add more files to create a carousel" : "Your selected media is ready"}</p><button type="button" onClick={() => fileRef.current?.click()} className="rounded-lg border border-white/15 bg-white/[.06] px-4 py-2 text-xs font-bold">＋ Add another photo or video</button></> : <p className="text-xs text-white/35">Your recent photos and videos will appear here after you choose Upload.</p>}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          {note && !error && <p className="text-xs text-white/45">{note}</p>}
        </div>
        <nav aria-label="Create content type" className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-[#181818]/95 px-3 py-2.5 shadow-xl backdrop-blur-xl">
          <button type="button" onClick={() => chooseMode("post")} aria-pressed={mode === "post"} className={"flex min-w-[42px] flex-col items-center gap-0.5 text-[9px] font-extrabold " + (mode === "post" ? "text-white" : "text-white/45")}><ImageIcon size={17}/>POST</button>
          <button type="button" onClick={() => chooseMode("story")} aria-pressed={mode === "story"} className={"flex min-w-[42px] flex-col items-center gap-0.5 text-[9px] font-extrabold " + (mode === "story" ? "text-white" : "text-white/45")}><Clapperboard size={17}/>STORY</button>
          <button type="button" onClick={() => chooseMode("reel")} aria-pressed={mode === "reel"} className={"flex min-w-[42px] flex-col items-center gap-0.5 text-[9px] font-extrabold " + (mode === "reel" ? "text-white" : "text-white/45")}><Video size={17}/>REEL</button>
          <button type="button" onClick={onLive} className="flex min-w-[42px] flex-col items-center gap-0.5 text-[9px] font-extrabold text-white/45"><Radio size={17}/>LIVE</button>
        </nav>
      </>}

      {step === "edit" && <>
        <section className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#090a0f] px-2 py-2">
          <div
            data-testid="create-media-frame"
            className={`relative h-full max-h-full max-w-full shrink overflow-hidden rounded-[3px] bg-black shadow-[0_12px_44px_rgba(0,0,0,.45)] ${ratio === "square" ? "aspect-square" : ratio === "portrait" ? "aspect-[4/5]" : "aspect-[9/16]"}`}
          >
            {media ? isVideo ? (
              <video src={activeMedia} controls playsInline className="h-full w-full touch-none object-cover" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); cropDragRef.current = { x: event.clientX, y: event.clientY, cropX: cropPosition.x, cropY: cropPosition.y }; }} onPointerMove={(event) => { const drag = cropDragRef.current; if (!drag) return; const bounds = event.currentTarget.getBoundingClientRect(); setCropPosition({ x: Math.max(0, Math.min(100, drag.cropX - ((event.clientX - drag.x) / Math.max(1, bounds.width)) * 100)), y: Math.max(0, Math.min(100, drag.cropY - ((event.clientY - drag.y) / Math.max(1, bounds.height)) * 100)) }); }} onPointerUp={() => { cropDragRef.current = null; }} onPointerCancel={() => { cropDragRef.current = null; }} style={{ filter: filterCss, transform: `scale(${zoom})`, objectPosition: `${cropPosition.x}% ${cropPosition.y}%` }}/>
            ) : (
              <img src={activeMedia} alt="Edit preview" className="h-full w-full object-cover" style={{ filter: filterCss, transform: `scale(${zoom})` }}/>
            ) : <div className="grid h-full w-full place-items-center text-xs text-white/45">Choose media first</div>}
            {overlayText && <span className="pointer-events-none absolute left-1/2 top-1/2 max-w-[80%] -translate-x-1/2 -translate-y-1/2 text-center text-2xl font-black drop-shadow-[0_2px_8px_rgba(0,0,0,.9)]">{overlayText}</span>}
            {(mode === "reel" || mode === "story") && <div className="absolute right-3 top-4 flex flex-col gap-3">
              <button type="button" onClick={() => setShowTextInput(!showTextInput)} aria-label="Add text" className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/60 text-sm font-bold">Aa</button>
              <button type="button" onClick={() => openModal("music")} aria-label="Add music" className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/60"><Music2 size={17}/></button>
              <button type="button" onClick={() => setAdjustOpen(!adjustOpen)} aria-label="Adjust crop and zoom" className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/60"><SlidersHorizontal size={17}/></button>
            </div>}
            {showTextInput && <div className="absolute bottom-3 left-3 right-3 flex gap-2"><input value={overlayText} onChange={(e) => setOverlayText(e.target.value)} placeholder="Type overlay text" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/85 px-3 py-2 text-xs"/><button type="button" onClick={() => setShowTextInput(false)} className="rounded-lg bg-sky-500 px-3 text-xs font-bold">Done</button></div>}
          </div>
        </section>
        <div className="flex shrink-0 items-center justify-around gap-2 border-t border-white/10 bg-[#0b0d12] px-2 py-2">
          <button type="button" onClick={() => openModal("music")} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[#20232b] py-2 text-[10px] text-white/90"><AudioLines size={20}/>Audio</button>
          <button type="button" onClick={() => setShowTextInput(!showTextInput)} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[#20232b] py-2 text-[10px] text-white/90"><Type size={20}/>Text</button>
          <button type="button" onClick={() => fileRef.current?.click()} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[#20232b] py-2 text-[10px] text-white/90"><ImageIcon size={20}/>Overlay</button>
          <button type="button" onClick={() => { setAdjustOpen(false); }} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[#20232b] py-2 text-[10px] text-white/90"><Layers size={20}/>Filter</button>
          <button type="button" onClick={() => setAdjustOpen(!adjustOpen)} className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-2 text-[10px] ${adjustOpen ? "bg-sky-500/20 text-sky-300" : "bg-[#20232b] text-white/90"}`}><SlidersHorizontal size={20}/>Edit</button>
          <button type="button" onClick={() => { const next = ratio === "square" ? "portrait" : ratio === "portrait" ? "reel" : "square"; setRatio(next); onRatioChange(next); }} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[#20232b] py-2 text-[10px] text-white/90"><Ratio size={20}/>Ratio</button>
        </div>
        {previewItems.length > 1 && <div aria-label="Selected media carousel" className="flex shrink-0 gap-2 overflow-x-auto border-t border-white/10 bg-black px-3 py-2">
          {previewItems.map((item, index) => <button key={index} type="button" onClick={() => setActiveIndex(index)} aria-label={"Edit media " + (index + 1)} aria-pressed={activeIndex === index} className={"relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 " + (activeIndex === index ? "border-sky-400" : "border-white/15")}>{item.type.startsWith("video/") ? <video src={item.url} muted className="h-full w-full object-cover"/> : <img src={item.url} alt={"Selected media " + (index + 1)} className="h-full w-full object-cover"/>}<span className="absolute bottom-0 right-0 rounded-tl bg-black/80 px-1 text-[8px]">{index + 1}</span></button>)}
        </div>}
        <div className="flex shrink-0 gap-3 overflow-x-auto border-t border-white/10 bg-black px-3 py-2 [scrollbar-width:none]">
          {filters.map((item) => <button type="button" key={item.name} onClick={() => { setFilter(item); onFilterChange(item.id); }} className={`flex shrink-0 flex-col items-center gap-1 text-[10px] font-semibold ${filter.name === item.name ? "text-white" : "text-white/45"}`}><span className={`h-[54px] w-[54px] overflow-hidden rounded-lg border-2 bg-[#222] ${filter.name === item.name ? "border-white" : "border-transparent"}`}>{activeMedia && (isVideo ? <video src={activeMedia} muted className="h-full w-full object-cover" style={{ filter: getCreateMediaFilterCss(item.id, 80) }}/> : <img src={activeMedia} alt="" className="h-full w-full object-cover" style={{ filter: getCreateMediaFilterCss(item.id, 80) }}/>)}</span>{item.name}</button>)}
        </div>
        {adjustOpen && <div className="shrink-0 space-y-2 border-t border-white/10 bg-[#121212] px-4 py-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-white"><span>Adjust media</span><button type="button" aria-label="Close Edit panel" onClick={() => setAdjustOpen(false)} className="grid h-7 w-7 place-items-center rounded-full bg-white/10"><X size={15}/></button></div>
          <label className="flex items-center gap-2 text-[11px] text-white/70"><span className="flex w-[76px] items-center gap-1"><Crop size={13}/>Crop / Zoom</span><input aria-label="Crop and zoom" type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="min-w-0 flex-1 accent-white"/><span className="w-8 text-right tabular-nums">{zoom.toFixed(1)}×</span><span className="text-[9px] text-white/35">Drag frame</span><button type="button" onClick={() => { setZoom(1); setCropPosition({ x: 50, y: 50 }); }} className="text-sky-300">Reset</button></label>
          {([{ label: "Brightness", value: brightness, set: setBrightness }, { label: "Contrast", value: contrast, set: setContrast }, { label: "Saturation", value: saturation, set: setSaturation }] as const).map((item) => <label key={item.label} className="flex items-center gap-2 text-[11px] text-white/65"><span className="w-[76px]">{item.label}</span><input type="range" min={-50} max={50} value={item.value} onChange={(e) => item.set(Number(e.target.value))} className="min-w-0 flex-1 accent-white"/><span className="w-7 text-right tabular-nums">{item.value}</span></label>)}
        </div>}
        {mode === "story" ? <div className="flex h-[68px] shrink-0 items-center gap-2 border-t border-white/10 px-3"><button type="button" onClick={goPublish} className="h-11 flex-1 rounded-full bg-[#262626] text-xs font-bold">Your story</button><button type="button" onClick={() => { setAudience("Close Friends"); goPublish(); }} className="h-11 flex-1 rounded-full border border-green-700 bg-green-950 text-xs font-bold text-green-300">★ Close Friends</button><button type="button" onClick={goPublish} className="grid h-11 w-11 place-items-center rounded-full bg-white text-black"><Send size={17}/></button></div> : <div className="flex h-[76px] shrink-0 items-center gap-3 border-t border-white/10 bg-[#090a0f] px-3"><div className="h-[56px] w-[56px] shrink-0 overflow-hidden rounded-xl border-2 border-white bg-[#24262d]">{media && (isVideo ? <video src={activeMedia} muted className="h-full w-full object-cover"/> : <img src={activeMedia} alt="Selected media thumbnail" className="h-full w-full object-cover"/>)}</div><button type="button" onClick={() => fileRef.current?.click()} aria-label="Add another media item" className="grid h-[56px] w-[56px] shrink-0 place-items-center rounded-xl bg-[#24262d] text-2xl text-white">＋</button><button type="button" onClick={() => setStep("share")} disabled={!media} className="ml-auto h-[52px] min-w-[132px] rounded-full bg-gradient-to-r from-indigo-600 to-blue-500 px-7 text-sm font-semibold text-white shadow-lg disabled:opacity-40">Next</button></div>}
      </>}

      {step === "share" && <>
        <div className="min-h-0 flex-1 overflow-y-auto pb-24">
          <div className="flex gap-3 border-b border-white/10 p-3.5">
            <div className="h-[68px] w-[68px] shrink-0 overflow-hidden rounded-md bg-[#222]">{media && (isVideo ? <video src={activeMedia} muted className="h-full w-full object-cover"/> : <img src={activeMedia} alt="Share thumbnail" className="h-full w-full object-cover"/>)}</div>
            <textarea value={caption} onChange={(e) => onCaptionChange(e.target.value)} placeholder="Write a caption or add a poll..." className="min-h-[76px] min-w-0 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-white/40"/>
          </div>
          <button type="button" onClick={() => openModal("tag")} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm"><span className="flex items-center gap-3"><Users size={17}/>Tag people</span><span className="text-xs text-white/45">{tag || "›"}</span></button>
          <button type="button" onClick={() => openModal("location")} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm"><span className="flex items-center gap-3"><MapPin size={17}/>Add location</span><span className="text-xs text-white/45">{location || "›"}</span></button>
          <button type="button" onClick={() => openModal("music")} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm"><span className="flex items-center gap-3"><Music2 size={17}/>Add music</span><span className="text-xs text-white/45">{music || "›"}</span></button>
          {mode !== "story" && <section className="border-b border-white/10 px-4 py-3">
            <button type="button" aria-expanded={productPanelOpen} onClick={() => setProductPanelOpen((open) => !open)} className="flex w-full items-center justify-between text-sm"><span className="font-semibold">＋ Add product details</span><span className="text-xs text-white/45">{productPanelOpen ? "Close" : "Optional"}</span></button>
            {productPanelOpen && <div className="mt-3 space-y-3">
              <p className="text-[11px] text-white/45">Add up to 10 product or service tags to this post. These are manual details, not a shop catalogue or checkout.</p>
              {productTagDrafts.map((product, index) => <div key={index} className="space-y-2 rounded-xl border border-white/10 bg-white/[.03] p-3">
                <div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wide text-white/50">Product {index + 1}</span>{productTagDrafts.length > 1 && <button type="button" aria-label={"Remove product " + (index + 1)} onClick={() => removeProductTag(index)} className="text-[10px] font-semibold text-rose-300">Remove</button>}</div>
                <input aria-label="Product name" value={product.name} onChange={(event) => updateProductTag(index, { name: event.target.value })} placeholder="Product or service name" className="w-full rounded-lg border border-white/10 bg-[#18181d] px-3 py-2.5 text-sm"/>
                <div className="grid grid-cols-[1fr_88px] gap-2">
                  <input aria-label="Product price" inputMode="decimal" value={product.price} onChange={(event) => updateProductTag(index, { price: event.target.value })} placeholder="Price (optional)" className="min-w-0 rounded-lg border border-white/10 bg-[#18181d] px-3 py-2.5 text-sm"/>
                  <select aria-label="Product currency" value={product.currency} onChange={(event) => updateProductTag(index, { currency: event.target.value === "USD" ? "USD" : "KES" })} className="rounded-lg border border-white/10 bg-[#18181d] px-2 py-2.5 text-sm"><option value="KES">KES</option><option value="USD">USD</option></select>
                </div>
                <input aria-label="Product URL" type="url" value={product.url} onChange={(event) => updateProductTag(index, { url: event.target.value })} placeholder="Secure product link (optional)" className="w-full rounded-lg border border-white/10 bg-[#18181d] px-3 py-2.5 text-sm"/>
              </div>)}
              <button type="button" onClick={addProductTag} disabled={productTagDrafts.length >= 10} className="w-full rounded-lg border border-dashed border-violet-400/35 px-3 py-2.5 text-xs font-semibold text-violet-300 disabled:opacity-40">{productTagDrafts.length >= 10 ? "10 product limit reached" : "＋ Add another product"}</button>
            </div>}

          </section>}
          {mode !== "story" && <div className="border-b border-white/10 px-4 py-3">
            <label className="block space-y-2 text-sm"><span className="font-semibold">Tag a channel</span><select aria-label="Tag a channel" value={selectedChannelId} disabled={publishAudience !== "public"} onChange={(event) => onChannelChange?.(event.target.value)} className="w-full rounded-lg border border-white/10 bg-[#18181d] px-3 py-2.5 text-sm disabled:opacity-50"><option value="">No channel</option>{channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.name}</option>)}</select></label>
            {publishAudience !== "public" ? <p className="mt-1 text-[10px] text-white/40">Channel sharing is available for posts shared with Everyone.</p> : !channels.length && <p className="mt-1 text-[10px] text-white/40">Create a broadcast channel to share this post there.</p>}
          </div>}
          <button type="button" onClick={() => onAudienceChange?.(publishAudience === "public" ? "private" : "public")} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm"><span className="flex items-center gap-3"><Users size={17}/>Audience</span><span className="text-xs text-white/45">{publishAudience === "public" ? "Everyone" : "Close Friends"} ›</span></button>
          <button type="button" onClick={() => setAllowComments(!allowComments)} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm"><span className="flex items-center gap-3">💬 Allow comments</span><span className={`relative h-[26px] w-11 rounded-full ${allowComments ? "bg-sky-500" : "bg-[#333]"}`}><i className={`absolute top-[3px] h-5 w-5 rounded-full bg-white transition-all ${allowComments ? "left-[23px]" : "left-[3px]"}`}/></span></button>
          {mode !== "story" && <div className="space-y-3 border-b border-white/10 px-4 py-3">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" aria-label="Boost this post after publishing" checked={boostAfterPublish} disabled={publishAudience !== "public"} onChange={(event) => onBoostAfterPublishChange?.(event.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-500"/>
              <span className="min-w-0"><span className="block font-semibold">Boost this post after publishing</span><span className="block text-[11px] text-white/45">Continue to Nexora Promote to choose a budget, audience and duration. Public posts only.</span></span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" aria-label="Paid partnership label" checked={partnershipLabelEnabled} onChange={(event) => onPartnershipLabelChange?.(event.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-500"/>
              <span className="min-w-0"><span className="block font-semibold">Paid partnership label</span><span className="block text-[11px] text-white/45">Disclose sponsored or compensated content on this post.</span></span>
            </label>
          </div>}
          {userId && onCollaboratorsChange && publishAudience === "public" && <div className="border-b border-white/10 px-3 py-3"><CollabInvitePicker userId={userId} selectedIds={selectedCollaboratorIds} onChange={onCollaboratorsChange} maxSelected={maxCollaborators}/></div>}
          {publishAudience === "private" && selectedCollaboratorIds.length > 0 && <p className="border-b border-white/10 px-4 py-3 text-xs text-white/50">Switch to Everyone to invite post collaborators.</p>}
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-xs text-white/55"><span>Threads & Facebook sharing requires an account connection.</span><span className="rounded-full bg-white/10 px-2 py-1">Not connected</span></div>
          <button type="button" onClick={() => { onModeChange("story"); setStep("edit"); }} className="flex w-full items-center justify-between border-b border-white/10 px-4 py-4 text-sm font-semibold"><span>＋ Share to your story</span><span className="text-sky-300">Continue ›</span></button>
          {error && <p role="alert" className="px-4 py-3 text-xs text-red-400">{error}</p>}
        </div>
        <footer className="absolute bottom-0 left-0 right-0 flex gap-2 border-t border-white/10 bg-black/95 p-3"><button type="button" onClick={onSaveDraft} className="h-11 rounded-lg border border-white/15 bg-[#1e1e1e] px-4 text-xs font-bold">Save draft</button><button type="button" onClick={goPublish} disabled={!media || !caption.trim()} className="h-11 flex-1 rounded-lg bg-sky-500 text-sm font-bold disabled:opacity-40">Share</button></footer>
      </>}

      <input ref={fileRef} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => pickFiles(e.target.files)}/>
      {modal && <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/75" onClick={() => setModal(null)}><div className="w-full rounded-t-[18px] bg-[#1c1c1e] p-4" onClick={(e) => e.stopPropagation()}><div className="mb-3 flex items-center justify-between"><b className="text-sm">{modal === "location" ? "Add location" : modal === "tag" ? "Tag people" : "Add music"}</b><div className="flex items-center gap-3"><button type="button" onClick={saveModal} className="text-sm font-bold text-sky-400">Done</button><button type="button" aria-label="Close panel" onClick={() => setModal(null)} className="grid h-8 w-8 place-items-center rounded-full bg-white/10"><X size={16}/></button></div></div><input value={modalValue} onChange={(e) => setModalValue(e.target.value)} placeholder={modal === "location" ? "e.g. Nairobi, Kenya" : modal === "tag" ? "e.g. @alex" : "Track name"} className="w-full rounded-lg border border-white/10 bg-[#2c2c2e] px-3 py-3 text-sm outline-none"/></div></div>}
    </main>
  );
}
