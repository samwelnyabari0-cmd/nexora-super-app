import { createFileRoute } from "@tanstack/react-router";
import { useSession } from "../lib/session";
import { listLocalChronoProjects, loadCloudChronoProjects, saveLocalChronoAsset, saveLocalChronoProject } from "../lib/chrono-project-store";
import { createCutStudioChronoProject } from "../lib/cutstudio-chrono-bridge";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Download, Film, Pause, Play, Scissors, Gauge, Captions,
  Sparkles, Palette, Ratio, Volume2, VolumeX, X, Search, ImagePlus,
  WandSparkles, FolderOpen, UserRound, Clapperboard, Zap, Mic, Layers,
  ScanFace, Camera, AudioLines, ChevronRight, Crown, Image as ImageIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CutStudioAdvancedTools } from "../components/cutstudio/CutStudioAdvancedTools";
import { deleteCutStudioClip, duplicateCutStudioClip, moveCutStudioClip, splitCutStudioClip, type CutStudioTimelineClip } from "../lib/cutstudio-timeline";
import { CUTSTUDIO_TEMPLATES, CutStudioArtwork, CutStudioTemplateComposer, CutStudioTemplateLibrary, type CutStudioTemplate } from "../components/cutstudio/CutStudioTemplateStudio";

type Tool = "trim" | "speed" | "captions" | "effects" | "filters" | "ratio";
type Ratio = "9:16" | "4:5" | "1:1" | "16:9";
type Effect = "none" | "zoom" | "glitch" | "shake" | "blur" | "flash";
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
  "9:16": [720, 1280], "4:5": [864, 1080], "1:1": [1080, 1080], "16:9": [1280, 720],
};
const fmt = (value: number) => {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return String(Math.floor(safe / 60)).padStart(2, "0") + ":" + String(Math.floor(safe % 60)).padStart(2, "0");
};

export const Route = createFileRoute("/cutstudio")({
  head: () => ({ meta: [
    { title: "NEXORA Motion Studio — Creator Studio" },
    { name: "description", content: "A mobile-first NEXORA editing workspace with motion effects, guided creative styles, reusable templates and video export." },
  ] }),
  component: CutStudioHome,
});


type StudioTab = "edit" | "templates" | "ai" | "library" | "me";
type StudioProject = { name: string; type: string; date: string; prompt?: string };
const STUDIO_TOOLS = [
  { Icon: Zap, name: "AutoCut", tab: "editor" }, { Icon: WandSparkles, name: "Retouch", tab: "ai" },
  { Icon: Sparkles, name: "AI generator", tab: "ai" }, { Icon: ImagePlus, name: "Photo tools", tab: "editor" },
  { Icon: Camera, name: "Shoot & record", tab: "editor" }, { Icon: ScanFace, name: "Auto enhance", tab: "ai" },
  { Icon: Clapperboard, name: "Cover maker", tab: "editor" }, { Icon: Captions, name: "Auto captions", tab: "editor" },
  { Icon: Layers, name: "Remove background", tab: "ai" }, { Icon: Palette, name: "AI photo editor", tab: "ai" },
  { Icon: FolderOpen, name: "Cloud space", tab: "library" }, { Icon: AudioLines, name: "Marketing tools", tab: "templates" },
  { Icon: Mic, name: "Record voice", tab: "editor" }, { Icon: UserRound, name: "Avatar tools", tab: "ai" },
  { Icon: ImagePlus, name: "Generate media", tab: "ai" }, { Icon: Film, name: "Pro editor", tab: "editor" },
];
function CutStudioHome() {
  const { user } = useSession();
  const [tab, setTab] = useState<StudioTab>("edit");
  const [editorOpen, setEditorOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerType, setPickerType] = useState<"video" | "photo">("video");
  const [pickerSource, setPickerSource] = useState("Recent");
  const [pickerItems, setPickerItems] = useState<Array<{ id: string; file: File; url: string }>>([]);
  const pickerUrlsRef = useRef<string[]>([]);
  const [pickerSelected, setPickerSelected] = useState<string[]>([]);
  const [pickerPurpose, setPickerPurpose] = useState<"editor" | "template" | "template-slot">("editor");
  const [activeSlotIndex, setActiveSlotIndex] = useState(0);
  const [activeTemplate, setActiveTemplate] = useState<CutStudioTemplate | null>(null);
  const [templateFiles, setTemplateFiles] = useState<Array<File | null>>([]);
  const [templateComposerOpen, setTemplateComposerOpen] = useState(false);
  const [editorSeed, setEditorSeed] = useState<File | null>(null);
  const [launchEffect, setLaunchEffect] = useState<Effect>("none");
  const openPicker = () => { setPickerPurpose("editor"); setPickerSelected([]); setPickerOpen(true); };
  const addPickerFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const incoming = Array.from(files).filter((file) => file.type.startsWith("video/") || file.type.startsWith("image/"));
    if (!incoming.length) { toast.error("Choose a video or photo file."); return; }
    setPickerItems((current) => {
      const next = incoming.map((file, index) => {
        const url = URL.createObjectURL(file);
        pickerUrlsRef.current.push(url);
        return { id: `${file.name}-${file.lastModified}-${Date.now()}-${index}`, file, url };
      });
      return [...next, ...current];
    });
    setPickerType(incoming[0].type.startsWith("image/") ? "photo" : "video");
    setPickerSource("Recent");
  };
  const togglePickerItem = (id: string) => setPickerSelected((current) =>
    current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
  );
  const confirmPicker = () => {
    const chosen = pickerSelected.map((id) => pickerItems.find((item) => item.id === id)).filter((item): item is (typeof pickerItems)[number] => Boolean(item));
    if (!chosen.length) return;
    if (pickerPurpose === "template-slot") {
      const template = activeTemplate;
      if (!template) return;
      if (chosen.length !== 1) { toast.error("Choose one media file for this slot."); return; }
      const file = chosen[0].file;
      const valid = template.media === "mixed" || (template.media === "video" ? file.type.startsWith("video/") : file.type.startsWith("image/"));
      if (!valid) { toast.error(template.media === "video" ? "This template requires video clips only." : "This template requires photos only."); return; }
      setTemplateFiles((current) => { const next = [...current]; next[activeSlotIndex] = file; return next; });
      setPickerOpen(false); setPickerPurpose("editor"); setTemplateComposerOpen(true); return;
    }
    if (pickerPurpose === "template") {
      const template = activeTemplate;
      if (!template) return;
      if (chosen.length < template.minItems || chosen.length > template.maxItems) {
        toast.error("Choose " + (template.minItems === template.maxItems ? template.minItems : template.minItems + "–" + template.maxItems) + " media items for this template.");
        return;
      }
      const valid = chosen.every(({ file }) =>
        template.media === "mixed" ||
        (template.media === "video" ? file.type.startsWith("video/") : file.type.startsWith("image/"))
      );
      if (!valid) {
        toast.error(template.media === "video" ? "This template requires video clips only." : "This template requires photos only.");
        return;
      }
      setTemplateFiles(chosen.map((item) => item.file));
      setPickerOpen(false);
      setTemplateComposerOpen(true);
      setPickerPurpose("editor");
      return;
    }
    if (chosen.length > 1) {
      const first = chosen[0];
      const media = chosen.some((item) => item.file.type.startsWith("video/")) ? "video" : "photo";
      const multiTemplate: CutStudioTemplate = { id: "multi-media-sequence", title: "Multi-media Sequence", category: "Join Videos", description: "Your selected clips arranged into one continuous NEXORA story.", media, minItems: chosen.length, maxItems: chosen.length, clipSeconds: 2, transition: "soft", outro: "ONE STORY", gradient: "from-cyan-950 via-indigo-950 to-fuchsia-600", tag: chosen.length + " ASSETS" };
      setActiveTemplate(multiTemplate);
      setTemplateFiles(chosen.map((item) => item.file));
      setPickerOpen(false);
      setTemplateComposerOpen(true);
      toast.success(chosen.length + " media items added to the sequence.");
      return;
    }
    setEditorSeed(chosen[0].file);
    setPickerOpen(false);
    setEditorOpen(true);
  };
  useEffect(() => () => pickerUrlsRef.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const [showAllTools, setShowAllTools] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [projects, setProjects] = useState<StudioProject[]>(() => { try { const saved = JSON.parse(localStorage.getItem("nexora_motion_studio_projects_v1") || "[]"); return Array.isArray(saved) ? saved : []; } catch { return []; } });
  const [libraryTab, setLibraryTab] = useState("Projects");
  const [savedEditProjects, setSavedEditProjects] = useState<Array<{id:string;title:string;updatedAt:number}>>([]);
  useEffect(() => {
    if (tab !== "library" || !user?.id) return;
    let active = true;
    const loadProjects = async () => {
      const [localResult, cloudResult] = await Promise.allSettled([
        listLocalChronoProjects(user.id),
        loadCloudChronoProjects(user.id),
      ]);
      if (!active) return;
      const localItems = localResult.status === "fulfilled" ? localResult.value : [];
      const cloudItems = cloudResult.status === "fulfilled" ? cloudResult.value : [];
      if (localResult.status === "rejected" && cloudResult.status === "rejected") {
        toast.error("Saved edit projects could not be loaded.");
        return;
      }
      if (cloudResult.status === "rejected") {
        toast.info("Showing projects saved on this device; cloud projects are temporarily unavailable.");
      }
      const merged = new Map<string, { id: string; title: string; updatedAt: number }>();
      for (const item of [...localItems, ...cloudItems]) {
        const candidate = { id: item.id, title: item.title, updatedAt: item.updatedAt };
        const existing = merged.get(item.id);
        if (!existing || candidate.updatedAt >= existing.updatedAt) merged.set(item.id, candidate);
      }
      setSavedEditProjects([...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt));
    };
    void loadProjects();
    return () => { active = false; };
  }, [tab, user?.id]);
  const openEditor = (effect: Effect = "none") => { setLaunchEffect(effect); setEditorOpen(true); };
  const saveConcept = () => {
    const value = prompt.trim();
    if (!value) { toast.error("Describe your video concept first."); return; }
    setProjects((items) => { const next = [{ name: value.slice(0, 42), type: "Creative concept", date: new Date().toLocaleString(), prompt: value }, ...items].slice(0, 40); try { localStorage.setItem("nexora_motion_studio_projects_v1", JSON.stringify(next)); } catch { toast.error("Project draft could not be stored on this device."); } return next; });
    setPrompt("");
    toast.success("Concept saved to your Library");
  };
  const navItems: Array<{ id: StudioTab; label: string; Icon: typeof Film }> = [
    { id: "edit", label: "Edit", Icon: Scissors }, { id: "templates", label: "Templates", Icon: Layers },
    { id: "ai", label: "AI Lab", Icon: Sparkles }, { id: "library", label: "Library", Icon: FolderOpen },
    { id: "me", label: "Me", Icon: UserRound },
  ];
  const startFromTemplate = (template: CutStudioTemplate) => {
    setActiveTemplate(template);
    setTemplateFiles(Array.from({ length: template.maxItems }, () => null));
    setTemplateComposerOpen(true);
    setPickerOpen(false);
    setPickerPurpose("editor");
    setTab("edit");
  };
  const pickTemplateSlot = (slotIndex: number) => {
    if (!activeTemplate) return;
    setActiveSlotIndex(slotIndex);
    setPickerPurpose("template-slot");
    setPickerSource("Recent");
    setPickerType(activeTemplate.media === "photo" ? "photo" : "video");
    setPickerSelected([]);
    setPickerOpen(true);
  };
  const startAiStyle = (style: { label: string; templateId: string; prompt: string }) => {
    const base = CUTSTUDIO_TEMPLATES.find((item) => item.id === style.templateId);
    if (!base) { toast.error("This creative style is unavailable."); return; }
    const template = style.label === "Anime world"
      ? { ...base, id: "anime-world", title: "Anime World", category: "AI Styles", description: "An anime-inspired motion montage with bold color, energetic cuts and a custom ending.", tag: "ANIME STYLE", outro: "ENTER YOUR WORLD" }
      : base;
    setPrompt(style.prompt);
    startFromTemplate(template);
  };
  return (
    <>
      <main data-testid="nexora-cutstudio-home" className="relative mx-auto flex h-[100dvh] min-h-0 w-full max-w-6xl flex-col overflow-hidden bg-[#08090f] text-white sm:border-x sm:border-white/10">
        <header className="z-30 flex h-10 shrink-0 items-center justify-between border-b border-white/10 bg-[#10121b]/95 px-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg border border-cyan-200/20 bg-cyan-200/10 text-cyan-200"><Film size={15}/></span><div className="leading-tight"><b className="block text-[11px] font-black tracking-wide">NEXORA MOTION STUDIO</b><span className="block text-[8px] tracking-[.16em] text-slate-500">CREATE WITHOUT LIMITS</span></div></div>
          <button type="button" onClick={() => setTab("templates")} className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/[.05] text-slate-300" aria-label="Search templates"><Search size={16}/></button>
        </header>
        <div className="relative z-0 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-20 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tab === "edit" && <section>
            <div className="relative overflow-hidden rounded-b-[28px] border-b border-cyan-200/10 bg-[radial-gradient(ellipse_at_15%_10%,rgba(0,229,255,.34),transparent_48%),radial-gradient(ellipse_at_90%_0%,rgba(111,82,255,.35),transparent_45%),linear-gradient(145deg,#101d32,#090b14_72%)] px-3 pb-10 pt-3">
              <div className="mb-3 flex items-center justify-between"><span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-100/25 bg-white/10 px-3 py-1.5 text-[11px] font-extrabold text-cyan-50"><Crown size={13}/> Studio workspace</span><span className="rounded-full border border-violet-200/20 bg-violet-300/10 px-3 py-1.5 text-[10px] font-bold text-violet-100">PRO TOOLS</span></div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.24em] text-cyan-100/70">Video & photo creation</p><h1 className="text-[22px] font-black leading-[1.05] tracking-tight">Make every frame<br/>feel extraordinary.</h1><p className="mt-1.5 max-w-xs text-[10px] leading-relaxed text-slate-300">Edit, remix, design and build stories with the NEXORA creator toolkit.</p>
            </div>
            <div className="-mt-7 grid grid-cols-2 gap-2 px-3">
              <button type="button" onClick={() => openEditor()} className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border border-cyan-200/25 bg-[#151d2a] p-2.5 shadow-[0_12px_35px_rgba(0,0,0,.35)] active:scale-[.98]"><span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-300 text-slate-950"><Film size={17}/></span><b className="text-xs">New video</b><span className="text-[9px] text-slate-400">Open Motion Studio editor</span></button>
              <button type="button" onClick={openPicker} className="relative flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#15151f] p-2.5 shadow-[0_12px_35px_rgba(0,0,0,.35)] active:scale-[.98]"><span className="absolute right-2 top-2 rounded-full bg-violet-400/15 px-2 py-0.5 text-[9px] font-bold text-violet-200">BETA</span><span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-cyan-100"><ImagePlus size={17}/></span><b className="text-xs">Edit media</b><span className="text-[9px] text-slate-400">Import to editor</span></button>
            </div>
            <section className="px-3 pt-3"><div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-extrabold">Trending Freeze & Effects</h2><button type="button" onClick={() => setTab("templates")} className="text-[10px] font-bold text-cyan-200">See all <ChevronRight className="inline" size={12}/></button></div>
              <div className="flex gap-2.5 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{[{name:"Freeze Zoom",tag:"HOT",effect:"zoom" as Effect,gradient:"from-slate-800 to-sky-500",variant:"freeze-zoom"},{name:"Motion Blur",tag:"NEW",effect:"blur" as Effect,gradient:"from-indigo-900 to-fuchsia-500",variant:"motion-blur"},{name:"Flash Beat",tag:"PRO",effect:"flash" as Effect,gradient:"from-emerald-950 to-green-500",variant:"flash-beat"},{name:"RGB Glitch",tag:"AI",effect:"glitch" as Effect,gradient:"from-orange-950 to-amber-400",variant:"rgb-glitch"}].map((item) => <button type="button" key={item.name} onClick={() => openEditor(item.effect)} className="relative h-[104px] w-[112px] shrink-0 overflow-hidden rounded-xl border border-white/10 text-left shadow-lg"><CutStudioArtwork variant={item.variant} gradient={item.gradient} className="absolute inset-0"/><span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[8px] font-black">{item.tag}</span><span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-2 pb-2 pt-5 text-[10px] font-black">{item.name}</span></button>)}</div>
            </section>
            <section className="px-3 pb-4 pt-3"><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-extrabold">Creator tools</h2><button type="button" onClick={() => setShowAllTools((v) => !v)} className="text-[10px] font-bold text-cyan-200">{showAllTools ? "Show less" : "All tools (16)"}</button></div>
              <div className="grid grid-cols-4 gap-1.5">{STUDIO_TOOLS.slice(0, showAllTools ? STUDIO_TOOLS.length : 9).map(({Icon,name,tab:target}) => <button type="button" key={name} onClick={() => target === "editor" ? openEditor() : setTab(target as StudioTab)} className="flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-lg border border-white/[.06] bg-white/[.035] px-1 py-1.5 text-center transition active:scale-95 hover:border-cyan-200/20 hover:bg-white/[.07]"><span className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 bg-[#1a202c] text-cyan-100"><Icon size={14}/></span><span className="text-[9px] font-semibold leading-tight text-slate-200">{name}</span></button>)}</div>
            </section>
          </section>}
          {tab === "templates" && <CutStudioTemplateLibrary onUse={startFromTemplate} />}
          {tab === "ai" && <section className="bg-[radial-gradient(ellipse_at_50%_0%,rgba(34,211,238,.14),transparent_55%)] px-4 pb-6 pt-5"><div className="mb-5 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-200">Creative intelligence</p><h1 className="mt-1 text-2xl font-black">AI Lab <span className="text-cyan-200">✦</span></h1></div><span className="rounded-full border border-white/10 bg-white/[.05] px-3 py-2 text-[10px] font-bold text-slate-300">AI tools</span></div>
            <div className="mb-3 overflow-hidden rounded-xl border border-cyan-200/20 bg-gradient-to-r from-[#10202d] via-[#111b2c] to-[#24143a] p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-cyan-200/20 bg-cyan-200/10 text-cyan-100"><Sparkles size={17}/></span><div className="min-w-0"><b className="block text-xs">AI video generation</b><span className="text-[9px] text-slate-400">Text or image to finished video</span></div></div>
                <span className="shrink-0 rounded-full border border-amber-200/25 bg-amber-200/10 px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wider text-amber-100">Coming Soon</span>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-300">We're preparing AI video creation for Nexora Pro and Studio. It will become available here when the generation service launches. No payment or upgrade is needed now.</p>
            </div>
            <div className="mb-2 flex gap-2 overflow-x-auto pb-2">{[{label:"Cinematic story",templateId:"cinema-trailer",variant:"cinematic-story",gradient:"from-indigo-950 to-fuchsia-600",prompt:"Create a cinematic story with a dramatic opening, smooth scene changes and a memorable title ending."},{label:"Viral recap",templateId:"velocity-7",variant:"viral-recap",gradient:"from-slate-900 to-cyan-500",prompt:"Create a high-energy viral recap with fast cuts, strong visual hooks and a replay-worthy ending."},{label:"Product spotlight",templateId:"product-showcase",variant:"product-spotlight",gradient:"from-amber-950 to-orange-500",prompt:"Create a premium product spotlight with clean framing, bold details and a polished brand ending."},{label:"Anime world",templateId:"glow-up",variant:"anime-world",gradient:"from-violet-950 to-pink-500",prompt:"Create an anime-inspired world with vivid color, dramatic reveals and energetic scene changes."}].map((style) => <button key={style.label} type="button" onClick={() => startAiStyle(style)} className="relative h-[126px] w-[112px] shrink-0 overflow-hidden rounded-xl border border-white/10 text-left shadow-lg"><CutStudioArtwork variant={style.variant} gradient={style.gradient} className="absolute inset-0"/><span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 to-transparent px-2 pb-2 pt-6 text-[10px] font-black">{style.label}</span><span className="absolute right-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[7px] font-black tracking-wider text-cyan-100">STYLE</span></button>)}</div>
            <button type="button" onClick={openPicker} className="mb-2 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[.05] p-3 text-left"><span className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-200/10 text-cyan-200"><ImagePlus size={18}/></span><span><b className="block text-xs">Quick media edit</b><small className="text-[10px] text-slate-500">Import media and open Motion Studio</small></span><ChevronRight className="ml-auto" size={15}/></button>
            <div className="rounded-2xl border border-cyan-200/20 bg-[#111923] p-3 shadow-xl"><label className="mb-2 block text-xs font-bold">Describe your video concept</label><textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder="A cinematic football highlight with dramatic slow motion, bold captions and energetic transitions…" className="w-full resize-none rounded-xl border border-white/10 bg-black/25 p-3 text-xs leading-relaxed outline-none focus:border-cyan-200/40"/><div className="mt-2 flex items-center justify-between"><span className="text-[9px] text-slate-500">Save prompt as a project draft</span><button type="button" onClick={saveConcept} className="rounded-full bg-cyan-300 px-4 py-2 text-[10px] font-black text-slate-950">Save concept ✦</button></div></div>
            <p className="mt-3 text-[10px] leading-relaxed text-slate-500">The style cards open guided, media-based editing workflows. AI-generated video creation will be enabled here in a future update.</p>
          </section>}
          {tab === "library" && <section className="px-4 pb-6 pt-5"><div className="mb-4 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-200">Your workspace</p><h1 className="mt-1 text-2xl font-black">Library</h1></div><button type="button" onClick={() => setProjects((items) => [...items].reverse())} className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-2 text-xs">⇅</button></div>
            <button type="button" onClick={() => setTab("ai")} className="mb-4 flex w-full items-center gap-3 rounded-2xl border border-violet-300/15 bg-gradient-to-r from-violet-950/60 to-cyan-950/40 p-3 text-left"><span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400"><UserRound size={20}/></span><span><b className="block text-xs">Create AI character</b><small className="text-[10px] text-slate-400">Explore character concepts in AI Lab</small></span><ChevronRight className="ml-auto" size={15}/></button>
            <div className="mb-3 flex gap-5 overflow-x-auto border-b border-white/10">{["Projects","Generated","Spaces","Gallery"].map((name) => <button key={name} type="button" onClick={() => setLibraryTab(name)} className={"shrink-0 border-b-2 px-1 pb-2 text-xs font-bold " + (libraryTab === name ? "border-cyan-200 text-white" : "border-transparent text-slate-500")}>{name}</button>)}</div>
            {libraryTab === "Projects" && (projects.length > 0 || savedEditProjects.length > 0) ? <div className="space-y-2">{savedEditProjects.map((project) => <button key={project.id} type="button" onClick={() => { if (!user?.id) { toast.error("Sign in to reopen this project."); return; } window.location.assign("/chrono?project=" + encodeURIComponent(project.id)); }} className="flex w-full items-center gap-3 rounded-xl border border-cyan-200/15 bg-cyan-200/[.045] p-3 text-left transition hover:border-cyan-200/30"><span className="grid h-11 w-11 place-items-center rounded-lg bg-cyan-200/10 text-cyan-200"><Film size={18}/></span><span className="min-w-0 flex-1"><b className="block truncate text-xs">{project.title}</b><small className="text-[10px] text-cyan-100/60">Editable project · {new Date(project.updatedAt).toLocaleString()}</small></span><ChevronRight size={15} className="shrink-0 text-slate-500"/></button>)}{projects.map((project,index) => <button key={project.name + "-" + index} type="button" onClick={() => { if (project.type === "Creative concept") { setPrompt(project.prompt || project.name); setTab("ai"); toast.success("Concept restored. Continue editing your prompt."); } else { toast.info("This project type cannot be reopened here yet."); } }} className="flex w-full items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.035] p-3 text-left transition hover:border-cyan-200/20"><span className="grid h-11 w-11 place-items-center rounded-lg bg-slate-800 text-cyan-200"><Clapperboard size={18}/></span><span className="min-w-0 flex-1"><b className="block truncate text-xs">{project.name}</b><small className="text-[10px] text-slate-500">{project.type} · {project.date}</small></span><ChevronRight size={15} className="shrink-0 text-slate-500"/></button>)}</div> : <div className="py-14 text-center"><FolderOpen className="mx-auto mb-3 text-slate-600" size={38}/><b className="block text-sm">Nothing here yet</b><p className="mx-auto mt-1 max-w-[230px] text-[10px] leading-relaxed text-slate-500">Your saved concepts and project drafts will appear here.</p><button type="button" onClick={() => setTab("edit")} className="mt-4 rounded-full border border-cyan-200/20 bg-cyan-200/10 px-4 py-2 text-[10px] font-bold text-cyan-100">Start creating</button></div>}
          </section>}
          {tab === "me" && <section className="px-4 pb-6 pt-5"><div className="mb-5 flex items-center gap-3"><span className="grid h-14 w-14 place-items-center rounded-full border-2 border-cyan-200/30 bg-gradient-to-br from-cyan-500 to-violet-600 text-xl font-black">N</span><span className="flex-1"><b className="block text-base">Creator Studio</b><small className="text-[10px] text-slate-500">NEXORA creator workspace</small></span><button type="button" onClick={() => toast.info("Studio settings are managed from your NEXORA account.")} className="rounded-lg border border-white/10 p-2"><UserRound size={17}/></button></div>
            <div className="mb-4 rounded-2xl border border-violet-300/20 bg-gradient-to-br from-indigo-950/80 to-cyan-950/60 p-4"><div className="mb-3 flex items-center justify-between"><span><b className="block text-sm">Studio tools</b><small className="text-[10px] text-slate-400">Your creator workspace</small></span><Crown className="text-cyan-200" size={22}/></div><div className="grid grid-cols-4 gap-2 text-center text-[9px] font-semibold text-slate-300"><span>▣<br/>Assets</span><span>◈<br/>Pro tools</span><span>✦<br/>AI lab</span><span>⌁<br/>Effects</span></div></div>
            {["Creator events","Purchased assets","Likes & favorites","View history","Help center","Studio preferences"].map((name) => <button key={name} type="button" onClick={() => toast.info(name + " will open from your NEXORA account.")} className="flex w-full items-center justify-between border-b border-white/[.07] py-4 text-left text-xs font-semibold text-slate-200"><span>{name}</span><ChevronRight size={15} className="text-slate-500"/></button>)}
          </section>}
        </div>
        <nav aria-label="Motion Studio sections" className="fixed inset-x-0 bottom-0 z-50 mx-auto grid h-[54px] w-full max-w-6xl grid-cols-5 border-t border-white/10 bg-[#0e1018]/[.98] px-1 shadow-[0_-10px_24px_rgba(0,0,0,.3)] backdrop-blur-xl">
          {navItems.map(({id,label,Icon}) => <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className={"flex flex-col items-center justify-center gap-0.5 text-[8px] font-bold " + (tab === id ? "text-cyan-200" : "text-slate-500")}><Icon size={18}/>{label}</button>)}
        </nav>
      </main>
      {pickerOpen && <div className="fixed inset-0 z-[110] flex flex-col bg-[#0b0b10] text-white" role="dialog" aria-modal="true" aria-label="Choose media to edit">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-white/10 px-3">
          <button type="button" onClick={() => setPickerOpen(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10" aria-label="Close media picker"><X size={19}/></button>
          <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden"><span className="truncate text-[9px] font-semibold text-cyan-200">{pickerPurpose === "template-slot" && activeTemplate ? "Choose media for Slot " + (activeSlotIndex + 1) + " · " + activeTemplate.title : pickerPurpose === "template" && activeTemplate ? "Choose " + (activeTemplate.minItems === activeTemplate.maxItems ? activeTemplate.minItems : activeTemplate.minItems + "–" + activeTemplate.maxItems) + " " + (activeTemplate.media === "photo" ? "photos" : activeTemplate.media === "video" ? "videos" : "media items") + " for " + activeTemplate.title : "Choose media for your edit"}</span><div className="flex min-w-0 gap-4 overflow-x-auto [scrollbar-width:none]">
            {["Recent","Generated","Spaces","Stock"].map((source) => <button key={source} type="button" onClick={() => setPickerSource(source)} className={"shrink-0 text-sm font-bold " + (pickerSource === source ? "text-white" : "text-slate-500")}>{source}{source === "Recent" || source === "Spaces" ? " ⌄" : ""}</button>)}
            </div>
          </div>
        </header>
        <div className="grid h-11 shrink-0 grid-cols-2 border-b border-white/10">
          {(["video","photo"] as const).map((type) => <button key={type} type="button" onClick={() => setPickerType(type)} className={"border-b-2 text-xs font-extrabold " + (pickerType === type ? "border-white text-white" : "border-transparent text-slate-500")}>{type === "video" ? "Videos" : "Photos"}</button>)}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {pickerSource === "Recent" ? <div className="grid grid-cols-3 gap-1">
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-md bg-[#1b1b23] text-center text-cyan-200"><span className="text-3xl leading-none">＋</span><span className="text-[10px] font-bold">Upload<br/>Device</span><input className="hidden" type="file" accept={pickerType === "video" ? "video/*" : "image/*"} multiple onChange={(event) => { addPickerFiles(event.currentTarget.files); event.currentTarget.value = ""; }}/></label>
            {pickerItems.filter((item) => pickerType === "video" ? item.file.type.startsWith("video/") : item.file.type.startsWith("image/")).map((item) => {
              const selectedIndex = pickerSelected.indexOf(item.id);
              return <button key={item.id} type="button" onClick={() => togglePickerItem(item.id)} aria-pressed={selectedIndex >= 0} className={"relative aspect-square overflow-hidden rounded-md bg-[#191920] " + (selectedIndex >= 0 ? "ring-2 ring-cyan-300 ring-inset" : "")}>
                {item.file.type.startsWith("video/") ? <video src={item.url} muted playsInline preload="metadata" className="h-full w-full object-cover"/> : <img src={item.url} alt={item.file.name} className="h-full w-full object-cover"/>}
                <span className={"absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border text-[10px] font-black " + (selectedIndex >= 0 ? "border-cyan-300 bg-cyan-300 text-black" : "border-white bg-black/50 text-white")}>{selectedIndex >= 0 ? selectedIndex + 1 : ""}</span>
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1 pt-4 text-left text-[9px]">{item.file.name}</span>
              </button>;
            })}
          </div> : <div className="flex h-full flex-col items-center justify-center px-8 text-center"><span className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-white/[.06] text-cyan-200">{pickerSource === "Generated" ? <Sparkles/> : pickerSource === "Spaces" ? <FolderOpen/> : <ImageIcon/>}</span><b className="text-sm">{pickerSource === "Generated" ? "Generated media" : pickerSource === "Spaces" ? "Your Spaces" : "Stock media"}</b><p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">{pickerSource === "Generated" ? "AI-generated assets will appear here when available." : pickerSource === "Spaces" ? "Media from your connected NEXORA Spaces will appear here." : "Stock media browsing is not connected yet. Upload a device file from Recent."}</p><button type="button" onClick={() => setPickerSource("Recent")} className="mt-4 rounded-full border border-cyan-200/20 px-4 py-2 text-[10px] font-bold text-cyan-100">Back to Recent</button></div>}
        </div>
        <div className="flex min-h-[68px] shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[#111116] px-4 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
            {pickerItems.filter((item) => pickerSelected.includes(item.id)).map((item) => <div key={item.id} className="h-11 w-11 shrink-0 overflow-hidden rounded-md border border-cyan-300/60">{item.file.type.startsWith("video/") ? <video src={item.url} muted className="h-full w-full object-cover"/> : <img src={item.url} alt="" className="h-full w-full object-cover"/>}</div>)}
            <span className="shrink-0 text-[10px] text-slate-400">{pickerSelected.length} selected</span>
          </div>
          <button type="button" disabled={!pickerSelected.length} onClick={confirmPicker} className="shrink-0 rounded-lg bg-cyan-300 px-5 py-2.5 text-xs font-black text-black disabled:opacity-40">Add ({pickerSelected.length})</button>
        </div>
      </div>}
      {templateComposerOpen && activeTemplate && <CutStudioTemplateComposer template={activeTemplate} files={templateFiles} onPickSlot={pickTemplateSlot} onExit={() => setTemplateComposerOpen(false)} />}
      {editorOpen && <div className="fixed inset-0 z-[80] bg-[#08090f]"><CutStudioEditor onExit={() => setEditorOpen(false)} initialFile={editorSeed} initialEffect={launchEffect} ownerId={user?.id ?? null}/></div>}
    </>
  );
}

function CutStudioEditor({ onExit, initialFile = null, initialEffect = "none", ownerId = null }: { onExit: () => void; initialFile?: File | null; initialEffect?: Effect; ownerId?: string | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const [fileName, setFileName] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [isPhoto, setIsPhoto] = useState(false);
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [filter, setFilter] = useState<Filter>("none");
  const [effect, setEffect] = useState<Effect>(initialEffect);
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
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const [advancedAdjust,setAdvancedAdjust]=useState({brightness:100,contrast:100,saturation:100,sharpen:0,temperature:0,hue:0,fade:0,vignette:0,grain:0});
  const [advancedRotation,setAdvancedRotation]=useState(0);
  const [layerOn,setLayerOn]=useState(false);
  const [timelineClips,setTimelineClips]=useState<CutStudioTimelineClip[]>([]);
  const [activeClipId,setActiveClipId]=useState<string | null>(null);
  const activeTimelineIndexRef=useRef(0);
  const createClipId=()=>`clip-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
  const activeClip=timelineClips.find((clip)=>clip.id===activeClipId) ?? timelineClips[0] ?? null;
  const selectTimelineClip=(clip:CutStudioTimelineClip)=>{
    const index=timelineClips.findIndex((item)=>item.id===clip.id);
    activeTimelineIndexRef.current=Math.max(0,index);setActiveClipId(clip.id);setPlayhead(clip.sourceStart);setTrimStart(clip.sourceStart);setTrimEnd(clip.sourceEnd);
    if(videoRef.current){videoRef.current.pause();videoRef.current.currentTime=clip.sourceStart;setPlaying(false);}
  };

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
        if (loaded && (isPhoto ? !!imageRef.current : video.readyState >= 2)) {
          const vw = isPhoto ? (imageRef.current?.naturalWidth || 16) : (video.videoWidth || 16);
          const vh = isPhoto ? (imageRef.current?.naturalHeight || 9) : (video.videoHeight || 9);
          const scale = Math.max(w / vw, h / vh);
          const dw = vw * scale, dh = vh * scale;
          const t = isPhoto ? 0 : (video.currentTime || 0);
          ctx.save();
          ctx.filter = FILTERS[filter] + " brightness("+advancedAdjust.brightness+"%) contrast("+(advancedAdjust.contrast+advancedAdjust.sharpen/5)+"%) saturate("+advancedAdjust.saturation+"%) hue-rotate("+(advancedAdjust.hue+(advancedAdjust.temperature<0?advancedAdjust.temperature/5:0))+"deg) sepia("+(Math.max(0,advancedAdjust.temperature)/500)+")";
          if(advancedRotation!==0){ctx.translate(w/2,h/2);ctx.rotate(advancedRotation*Math.PI/180);ctx.translate(-w/2,-h/2);}
          if (effect === "zoom") {
            const pulse = 1 + .08 * (.5 + .5 * Math.sin(t * 4));
            ctx.translate(w / 2, h / 2); ctx.scale(pulse, pulse); ctx.translate(-w / 2, -h / 2);
          } else if (effect === "shake") {
            ctx.translate(Math.sin(t * 40) * 6, Math.cos(t * 35) * 6);
          } else if (effect === "blur") ctx.filter += " blur(4px)";
          if (isPhoto && imageRef.current) ctx.drawImage(imageRef.current, (w - dw) / 2, (h - dh) / 2, dw, dh);
          else ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
          if (effect === "glitch" && Math.floor(t * 10) % 2 === 0) {
            ctx.globalAlpha = .22;
            ctx.drawImage(isPhoto && imageRef.current ? imageRef.current : video, (w - dw) / 2 + 10, (h - dh) / 2, dw, dh);
            ctx.fillStyle = "rgba(0,229,255,.2)";
            ctx.fillRect(0, (t * 240) % h, w, 24);
          }
          if (effect === "flash") {
            const pulse = Math.pow(Math.max(0, Math.sin(t * 9)), 5);
            ctx.fillStyle = "rgba(255,255,255," + (pulse * .42) + ")";
            ctx.fillRect(0, 0, w, h);
          }
          ctx.restore();
          if(advancedAdjust.fade>0){ctx.fillStyle="rgba(245,235,220,"+(advancedAdjust.fade/500)+")";ctx.fillRect(0,0,w,h);}
          if(advancedAdjust.vignette>0){const g=ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*.18,w/2,h/2,Math.max(w,h)*.72);g.addColorStop(0,"rgba(0,0,0,0)");g.addColorStop(1,"rgba(0,0,0,"+(advancedAdjust.vignette/240)+")");ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}
          if(advancedAdjust.grain>0){ctx.save();ctx.globalAlpha=advancedAdjust.grain/900;for(let n=0;n<180;n++){ctx.fillStyle=n%2?"#fff":"#000";ctx.fillRect(Math.random()*w,Math.random()*h,2,2);}ctx.restore();}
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
          if (!exporting && !isPhoto && !video.paused && timelineClips.length) {
            const currentClip=timelineClips[activeTimelineIndexRef.current];
            if(currentClip && video.currentTime >= currentClip.sourceEnd - .04){
              const nextIndex=activeTimelineIndexRef.current+1;const nextClip=timelineClips[nextIndex];
              if(nextClip){activeTimelineIndexRef.current=nextIndex;setActiveClipId(nextClip.id);video.currentTime=nextClip.sourceStart;}
              else{video.pause();video.currentTime=timelineClips[0].sourceStart;activeTimelineIndexRef.current=0;setActiveClipId(timelineClips[0].id);setPlaying(false);}
            }
          }
          const now = performance.now();
          if (!isPhoto && now - lastUiUpdate > 100) { lastUiUpdate = now; setPlayhead(video.currentTime || 0); }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [loaded, isPhoto, exporting, trimStart, trimEnd, filter, effect, caption, captionStyle, captionStart, captionEnd, ratio, advancedAdjust, advancedRotation, timelineClips]);

  const importVideo = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) { toast.error("Choose a video file."); return; }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    sourceFileRef.current = file;
    setFileName(file.name);
    setTimelineClips([]);setActiveClipId(null);activeTimelineIndexRef.current=0;
    setLoaded(false);
    setIsPhoto(false);
    imageRef.current = null;
    const video = videoRef.current;
    if (video) { video.src = url; video.load(); }
  };

  const importPhoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Choose an image file."); return; }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    sourceFileRef.current = file;
    setFileName(file.name); setLoaded(false); setIsPhoto(true); setTimelineClips([]);setActiveClipId(null); setCaptionStart(0); setCaptionEnd(0);
    videoRef.current?.pause(); setPlaying(false);
    const image = new Image();
    image.onload = () => { imageRef.current = image; setDuration(0); setPlayhead(0); setLoaded(true); toast.success("Photo imported"); };
    image.onerror = () => toast.error("This image could not be opened.");
    image.src = url;
  };
  const importMedia = (file?: File) => {
    if (!file) return;
    if (file.type.startsWith("video/")) importVideo(file);
    else if (file.type.startsWith("image/")) importPhoto(file);
    else toast.error("Choose a video or image file.");
  };
  
  useEffect(() => {
    if (initialFile) importMedia(initialFile);
    // The initial file is intentionally consumed once when this editor instance mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    setIsPhoto(false);
    setDuration(length); setTrimStart(0); setTrimEnd(length);
    const firstClip={id:createClipId(),sourceStart:0,sourceEnd:length};setTimelineClips(length>0?[firstClip]:[]);setActiveClipId(length>0?firstClip.id:null);activeTimelineIndexRef.current=0;
    setCaptionStart(0); setCaptionEnd(length); setPlayhead(0); setLoaded(length > 0);
    toast.success("Video imported");
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video || !loaded || isPhoto) return;
    if (video.paused) {
      const start=activeClip?.sourceStart ?? trimStart;const end=activeClip?.sourceEnd ?? trimEnd;
      if (video.currentTime < start || video.currentTime >= end) video.currentTime = start;
      activeTimelineIndexRef.current=Math.max(0,timelineClips.findIndex((clip)=>clip.id===(activeClip?.id ?? "")));
      video.playbackRate = speed;
      try { await video.play(); setPlaying(true); } catch { toast.error("Playback could not start."); }
    } else { video.pause(); setPlaying(false); }
  };

  const exportVideo = async () => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas || !loaded || exporting) return;
    if (isPhoto) {
      canvas.toBlob((blob) => {
        if (!blob) { toast.error("Photo export failed. Your source image is unchanged."); return; }
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = (fileName.replace(/\.[^.]+$/, "") || "nexora-motion-studio") + "-edit.jpg";
        anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast.success("Photo export prepared");
      }, "image/jpeg", .92);
      return;
    }
    if (!("MediaRecorder" in window) || !canvas.captureStream) {
      toast.error("Video export is not supported by this browser."); return;
    }
    const mime = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) { toast.error("No supported export format was found on this device."); return; }
    setExporting(true);
    const canvasStream = canvas.captureStream(30);
    const audioStream = typeof video.captureStream === "function" ? video.captureStream() : null;
    const stream = new MediaStream([...canvasStream.getVideoTracks(), ...(audioStream?.getAudioTracks() ?? [])]);
    const chunks: BlobPart[] = [];
    let recorder: MediaRecorder | null = null;
    let stopRequested = false;
    let exportStalled = false;
    let endCheckFrame = 0;
    const exportClips=timelineClips.length?timelineClips:[{id:"source",sourceStart:trimStart,sourceEnd:trimEnd}];
    const durationMs = Math.max(0, exportClips.reduce((total,clip)=>total+Math.max(0,clip.sourceEnd-clip.sourceStart),0) / Math.max(.25, speed) * 1000);
    activeTimelineIndexRef.current=0;
    const stopTimer = () => {
      if (exportTimerRef.current) window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = null;
      if (endCheckFrame) cancelAnimationFrame(endCheckFrame);
      video.removeEventListener("timeupdate", checkEnd);
    };
    const finish = () => {
      if (stopRequested) return;
      stopRequested = true;
      stopTimer();
      video.pause();
      setPlaying(false);
      if (recorder && recorder.state !== "inactive") recorder.stop();
    };
    const checkEnd = () => {
      const current=exportClips[activeTimelineIndexRef.current];
      if(current && video.currentTime >= current.sourceEnd - .025){
        const nextIndex=activeTimelineIndexRef.current+1;const next=exportClips[nextIndex];
        if(next){activeTimelineIndexRef.current=nextIndex;video.currentTime=next.sourceStart;return;}
        finish();return;
      }
      endCheckFrame = requestAnimationFrame(checkEnd);
    };
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4500000 });
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => {
        stopTimer();
        video.pause();
        canvasStream.getTracks().forEach((track) => track.stop());
        audioStream?.getTracks().forEach((track) => track.stop());
        setExporting(false);
        toast.error("Export failed. Your source video is unchanged.");
      };
      recorder.onstop = () => {
        stopTimer();
        const blob = new Blob(chunks, { type: mime });
        canvasStream.getTracks().forEach((track) => track.stop());
        audioStream?.getTracks().forEach((track) => track.stop());
        setExporting(false); setPlaying(false);
        if (!blob.size) { toast.error("The export produced no playable frames. Please try again."); return; }
        if (exportStalled) { toast.error("Export stopped because the source video stalled. Your original file is unchanged."); return; }
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = (fileName.replace(/\.[^.]+$/, "") || "nexora-motion-studio") + "-export.webm";
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast.success("Export file prepared");
      };
      video.pause();
      video.currentTime = exportClips[0]?.sourceStart ?? trimStart;
      video.playbackRate = speed;
      video.muted = muted;
      await new Promise<void>((resolve, reject) => {
        if (Math.abs(video.currentTime - (exportClips[0]?.sourceStart ?? trimStart)) < .03 && video.readyState >= 2) { resolve(); return; }
        const onSeeked = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error("The source video could not seek to the export start.")); };
        const timeout = window.setTimeout(() => { cleanup(); reject(new Error("The source video took too long to prepare for export.")); }, 10000);
        const cleanup = () => { window.clearTimeout(timeout); video.removeEventListener("seeked", onSeeked); video.removeEventListener("error", onError); };
        video.addEventListener("seeked", onSeeked, { once: true });
        video.addEventListener("error", onError, { once: true });
      });
      await video.play();
      recorder.start(1000);
      setPlaying(true);
      video.addEventListener("timeupdate", checkEnd);
      endCheckFrame = requestAnimationFrame(checkEnd);
      exportTimerRef.current = window.setTimeout(() => {
        if (video.currentTime < (exportClips[exportClips.length-1]?.sourceEnd ?? trimEnd) - .1) exportStalled = true;
        finish();
      }, Math.max(15000, durationMs * 2 + 10000));
    } catch (error) {
      stopTimer();
      if (recorder && recorder.state !== "inactive") recorder.stop();
      else {
        canvasStream.getTracks().forEach((track) => track.stop());
        audioStream?.getTracks().forEach((track) => track.stop());
        setExporting(false);
      }
      if (error instanceof Error) toast.error(error.message);
      else toast.error("Could not start export on this device.");
    }
  };

  const openMultiTrackEditor = async () => {
    const sourceFile = sourceFileRef.current;
    if (!sourceFile || !loaded) { toast.error("Import media before opening the multi-track editor."); return; }
    if (!ownerId) { toast.error("Sign in to save and continue this project in the multi-track editor."); return; }
    const createId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
    const projectId = "motion-" + createId();
    const assetId = "motion-media-" + createId();
    try {
      await saveLocalChronoAsset(ownerId, assetId, sourceFile);
      const project = createCutStudioChronoProject({
        id: projectId, ownerId, title: fileName || "Motion Studio project", assetId,
        mediaType: isPhoto ? "image" : "video", sourceDuration: duration,
        timelineClips, caption, captionStart, captionEnd, captionStyle, speed, ratio,
      });
      await saveLocalChronoProject(project);
      window.localStorage.setItem("nexora-chrono-active:" + ownerId, project.id);
      window.location.assign("/chrono?project=" + encodeURIComponent(project.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this project for multi-track editing.");
    }
  };

  const tools: Array<{ id: Tool; label: string; Icon: typeof Scissors }> = [
    { id: "trim", label: "Trim", Icon: Scissors }, { id: "speed", label: "Speed", Icon: Gauge },
    { id: "captions", label: "Captions", Icon: Captions }, { id: "effects", label: "Effects", Icon: Sparkles },
    { id: "filters", label: "Filters", Icon: Palette }, { id: "ratio", label: "Ratio", Icon: Ratio },
  ];
  const timePct = duration ? (playhead / duration) * 100 : 0;
  const moveSelectedClip=(offset:-1|1)=>{
    if(!activeClip)return;
    const next=moveCutStudioClip(timelineClips,activeClip.id,offset);
    if(next===timelineClips)return;
    const nextIndex=next.findIndex((clip)=>clip.id===activeClip.id);
    setTimelineClips(next);activeTimelineIndexRef.current=nextIndex;
    setActiveClipId(activeClip.id);setPlayhead(activeClip.sourceStart);
    setTrimStart(activeClip.sourceStart);setTrimEnd(activeClip.sourceEnd);
    if(videoRef.current){videoRef.current.pause();videoRef.current.currentTime=activeClip.sourceStart;}
    setPlaying(false);
  };
  const editSelectedClip=(action:"split"|"duplicate"|"delete")=>{
    if(!activeClip){toast.info("Select a timeline clip first.");return;}
    if(action==="split"){
      if(isPhoto){toast.info("Split is available for video clips only.");return;}
      const next=splitCutStudioClip(timelineClips,activeClip.id,playhead,createClipId);
      if(next===timelineClips){toast.info("Move the playhead inside the selected clip to split it.");return;}
      setTimelineClips(next);setActiveClipId(activeClip.id);setTrimEnd(playhead);toast.success("Clip split into two independent timeline segments.");return;
    }
    if(action==="duplicate"){
      const next=duplicateCutStudioClip(timelineClips,activeClip.id,createClipId);const index=timelineClips.findIndex((clip)=>clip.id===activeClip.id)+1;
      setTimelineClips(next);setActiveClipId(next[index].id);activeTimelineIndexRef.current=index;setTrimStart(next[index].sourceStart);setTrimEnd(next[index].sourceEnd);toast.success("Independent clip duplicate added.");return;
    }
    const next=deleteCutStudioClip(timelineClips,activeClip.id);setTimelineClips(next);
    if(!next.length){setLoaded(false);setCaption("");setFileName("");videoRef.current?.pause();setPlaying(false);setActiveClipId(null);activeTimelineIndexRef.current=0;toast.success("Timeline cleared. Original device media is unchanged.");return;}
    const nextIndex=Math.min(timelineClips.findIndex((clip)=>clip.id===activeClip.id),next.length-1);setActiveClipId(next[nextIndex].id);activeTimelineIndexRef.current=nextIndex;setPlayhead(next[nextIndex].sourceStart);setTrimStart(next[nextIndex].sourceStart);setTrimEnd(next[nextIndex].sourceEnd);
    if(videoRef.current){videoRef.current.pause();videoRef.current.currentTime=next[nextIndex].sourceStart;}setPlaying(false);toast.success("Selected timeline clip deleted.");
  };
  const pill = "shrink-0 rounded-xl border border-white/10 bg-white/[.06] px-3 py-2 text-[11px] font-bold text-slate-100";
  const activePill = "border-cyan-300/50 bg-cyan-300 text-slate-950";

  return (
    <main data-testid="nexora-cutstudio" className="mx-auto flex h-[100dvh] min-h-0 w-full max-w-6xl flex-col overflow-hidden bg-[#08090f] pb-[58px] text-white sm:rounded-2xl sm:border sm:border-white/10">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#12131b] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={onExit} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[.06]" aria-label="Back to Motion Studio"><ArrowLeft size={17}/></button>
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-white text-black"><Film size={16}/></span>
          <div className="min-w-0"><b className="block text-xs font-black">NEXORA Motion Studio</b><span className="block truncate text-[9px] text-slate-500">{fileName || "Video editing workspace"}</span></div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="cursor-pointer rounded-lg border border-white/10 bg-white/[.06] px-2.5 py-1.5 text-[10px] font-bold">+ Media<input className="hidden" type="file" accept="video/*,image/*" onChange={(e) => { importMedia(e.target.files?.[0]); e.currentTarget.value = ""; }}/></label>
          <button type="button" disabled={!loaded || exporting} onClick={() => void openMultiTrackEditor()} className="rounded-lg border border-violet-300/30 bg-violet-300/10 px-2.5 py-1.5 text-[10px] font-black text-violet-100 disabled:opacity-40">Multi-track ↗</button>
          <button type="button" disabled={!loaded || exporting} onClick={() => void exportVideo()} className="inline-flex items-center gap-1 rounded-lg bg-cyan-300 px-3 py-1.5 text-[10px] font-black text-black disabled:opacity-40"><Download size={13}/>{exporting ? "Exporting" : "Export"}</button>
        </div>
      </header>

      <section className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#050509] p-2">
        <div className="relative flex h-full max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl" style={{ aspectRatio: ratio.replace(":", " / "), width: ratio === "16:9" ? "min(100%, 680px)" : ratio === "1:1" ? "min(100%, 420px)" : undefined, height: ratio === "9:16" ? "100%" : ratio === "1:1" ? "min(100%, 420px)" : undefined }}>
          <canvas ref={canvasRef} className="block h-full w-full object-contain" aria-label="Video preview"/>
          {!loaded && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#12131a] px-5 text-center"><Film className="h-9 w-9 text-cyan-200"/><b className="text-sm">Start a new project</b><p className="max-w-xs text-xs text-slate-400">Import a clip to trim, add timed captions, adjust speed, apply effects and export.</p><label className="cursor-pointer rounded-xl bg-cyan-300 px-5 py-3 text-xs font-black text-black">+ New project<input className="hidden" type="file" accept="video/*,image/*" onChange={(e) => { importMedia(e.target.files?.[0]); e.currentTarget.value = ""; }}/></label></div>}
          {exporting && <span className="absolute bottom-3 rounded-full border border-cyan-300/20 bg-black/75 px-3 py-1 text-[10px] font-bold text-cyan-100">Rendering video…</span>}
        </div>
      </section>

      <video ref={videoRef} className="pointer-events-none absolute h-px w-px opacity-0" preload="auto" playsInline onLoadedMetadata={onMetadata} onEnded={() => setPlaying(false)} />
      <section className="flex h-10 shrink-0 items-center justify-between border-y border-white/10 bg-[#12131b] px-3">
        <span className="text-[10px] font-semibold tabular-nums text-slate-400"><b className="text-white">{fmt(playhead)}</b> / {fmt(duration)}</span>
        <button type="button" disabled={!loaded || isPhoto} onClick={() => void togglePlayback()} className="grid h-7 w-9 place-items-center rounded-lg bg-white/[.08] disabled:opacity-40" aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={15}/> : <Play size={15}/>}</button>
        <button type="button" disabled={!loaded || isPhoto} onClick={() => { const next = !muted; setMuted(next); if (videoRef.current) videoRef.current.muted = next; }} className="inline-flex items-center gap-1 rounded-lg bg-white/[.06] px-2 py-1 text-[10px] disabled:opacity-40">{muted ? <VolumeX size={13}/> : <Volume2 size={13}/>} {muted ? "Muted" : "Sound on"}</button>
      </section>

      <section className="shrink-0 border-t border-white/10 bg-[#0e0f16] px-3 py-2">
        <div className="mb-2 flex items-center gap-2" aria-label="Clip timeline">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1">
            {timelineClips.map((clip,index)=><button key={clip.id} type="button" onClick={()=>selectTimelineClip(clip)} aria-pressed={clip.id===activeClipId} className={"min-w-[82px] shrink-0 rounded-lg border px-2 py-1.5 text-left "+(clip.id===activeClipId?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 bg-white/[.04] text-slate-300")}><span className="block text-[9px] font-black">CLIP {index+1}</span><span className="block text-[9px] tabular-nums">{clip.sourceStart.toFixed(1)}–{clip.sourceEnd.toFixed(1)}s</span></button>)}
            {!timelineClips.length&&<span className="text-[9px] text-slate-500">Import media to create your first clip</span>}
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" disabled={!activeClip || timelineClips.findIndex((clip)=>clip.id===activeClip.id)===0} onClick={()=>moveSelectedClip(-1)} aria-label="Move selected clip earlier" title="Move earlier" className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[.06] text-xs font-black disabled:opacity-30">←</button>
            <button type="button" disabled={!activeClip || timelineClips.findIndex((clip)=>clip.id===activeClip.id)===timelineClips.length-1} onClick={()=>moveSelectedClip(1)} aria-label="Move selected clip later" title="Move later" className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[.06] text-xs font-black disabled:opacity-30">→</button>
          </div>
        </div>
        <div className="mb-1 flex justify-between text-[9px] font-semibold tabular-nums text-slate-500"><span>0.0s</span><span>{(duration / 4).toFixed(1)}s</span><span>{(duration / 2).toFixed(1)}s</span><span>{(duration * .75).toFixed(1)}s</span><span>{duration.toFixed(1)}s</span></div>
        <div className="relative space-y-1.5">
          <div className="relative h-8 overflow-hidden rounded-md border border-cyan-300/30 bg-[#19212b]">
            <div className="absolute inset-y-0 rounded-md border-2 border-cyan-300 bg-gradient-to-r from-cyan-900 to-slate-800 px-2 text-[10px] font-bold leading-7 text-white" style={{ left: duration ? trimStart / duration * 100 + "%" : 0, width: duration ? Math.max(3, (trimEnd-trimStart) / duration * 100) + "%" : "100%" }}>Video · {speed}×</div>
          </div>
          <div className="relative h-7 overflow-hidden rounded-md border border-orange-300/20 bg-[#1a1718]">
            {caption ? <div className="absolute inset-y-0 truncate rounded border border-orange-300 bg-orange-900/60 px-2 text-[9px] font-bold leading-6" style={{ left: duration ? captionStart / duration * 100 + "%" : 0, width: duration ? Math.max(4, (captionEnd-captionStart) / duration * 100) + "%" : "100%" }}>{caption}</div> : <span className="px-2 text-[9px] leading-7 text-slate-500">Caption / overlay track</span>}
          </div>
          <input aria-label="Timeline playhead" disabled={!loaded || isPhoto} type="range" min={0} max={Math.max(duration, .1)} step={.05} value={Math.min(playhead, duration || 0)} onChange={(e) => { const t = Number(e.target.value); if (videoRef.current) videoRef.current.currentTime = t; setPlayhead(t); const index=timelineClips.findIndex((clip)=>t>=clip.sourceStart&&t<clip.sourceEnd); if(index>=0){activeTimelineIndexRef.current=index;setActiveClipId(timelineClips[index].id);} }} className="w-full accent-cyan-300 disabled:opacity-30"/>
          <div className="pointer-events-none absolute top-0 h-[68px] w-px bg-white/80" style={{ left: timePct + "%" }}/>
        </div>
      </section>

      {advancedOpen && <CutStudioAdvancedTools disabled={!loaded} onFilter={setFilter} onEffect={setEffect} onAdjust={setAdvancedAdjust} onRatio={(v)=>{setRatio(v);updateCanvasRatio(v)}} onRotate={setAdvancedRotation} onCaption={(v)=>{setCaption(v);setCaptionStart(0);setCaptionEnd(duration)}} onClipAction={(action)=>{if(action==="split"||action==="duplicate"||action==="delete"){editSelectedClip(action);return;}if(action==="layer"){setLayerOn(v=>!v);toast.success(layerOn?"Overlay layer hidden":"Overlay layer enabled.");}if(action==="stabilize")toast.info("Stabilization requires motion-analysis processing; source unchanged.");if(action==="isolate")toast.info("Voice isolation requires an audio-separation service; source audio preserved.");}}/>}
      {activeTool && <section className="shrink-0 overflow-hidden border-t border-white/10 bg-[#14151e] px-3 py-1.5">
        <div className="mb-2 flex items-center justify-between"><b className="text-[11px]">{tools.find((tool) => tool.id === activeTool)?.label}</b><button type="button" onClick={() => setActiveTool(null)} className="rounded-lg p-1 text-cyan-200" aria-label="Close tool panel"><X size={16}/></button></div>
        <div className="space-y-2 overflow-hidden">
          {activeTool === "trim" && activeClip && <><label className="flex items-center gap-2 text-[10px] text-slate-400">Start <input type="range" min={0} max={Math.max(0, activeClip.sourceEnd-.2)} step={.1} value={activeClip.sourceStart} onChange={(e) => { const value=Number(e.target.value);setTimelineClips((items)=>items.map((clip)=>clip.id===activeClip.id?{...clip,sourceStart:value}:clip));setTrimStart(value);if(videoRef.current)videoRef.current.currentTime=value; }} className="min-w-0 flex-1 accent-cyan-300"/><span className="w-10 text-right">{activeClip.sourceStart.toFixed(1)}s</span></label><label className="flex items-center gap-2 text-[10px] text-slate-400">End <input type="range" min={Math.min(duration,activeClip.sourceStart+.2)} max={duration} step={.1} value={activeClip.sourceEnd} onChange={(e) => {const value=Number(e.target.value);setTimelineClips((items)=>items.map((clip)=>clip.id===activeClip.id?{...clip,sourceEnd:value}:clip));setTrimEnd(value);}} className="min-w-0 flex-1 accent-cyan-300"/><span className="w-10 text-right">{activeClip.sourceEnd.toFixed(1)}s</span></label></>}
          {activeTool === "speed" && <div className="flex gap-2 overflow-x-auto">{[.25,.5,1,1.5,2,3].map((value) => <button key={value} type="button" onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value; }} className={pill + (speed === value ? " " + activePill : "")}>{value}×</button>)}</div>}
          {activeTool === "captions" && <div className="space-y-2"><input aria-label="Caption text" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Type your caption…" className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none focus:border-cyan-300/50"/><div className="flex gap-2 overflow-x-auto">{(["pop","box","clean"] as const).map((style) => <button key={style} type="button" onClick={() => setCaptionStyle(style)} className={pill + (captionStyle === style ? " " + activePill : "")}>{style === "pop" ? "Pop yellow" : style === "box" ? "Cyan box" : "Clean white"}</button>)}</div><label className="flex items-center gap-2 text-[10px] text-slate-400">From <input type="range" min={0} max={Math.max(0,duration)} value={captionStart} onChange={(e) => setCaptionStart(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/>{captionStart.toFixed(1)}s</label><label className="flex items-center gap-2 text-[10px] text-slate-400">To <input type="range" min={Math.min(duration,captionStart)} max={duration} value={captionEnd} onChange={(e) => setCaptionEnd(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/>{captionEnd.toFixed(1)}s</label></div>}
          {activeTool === "effects" && <div className="flex gap-2 overflow-x-auto">{(["none","zoom","glitch","shake","blur","flash"] as const).map((value) => <button key={value} type="button" onClick={() => setEffect(value)} className={pill + (effect === value ? " " + activePill : "")}>{value === "none" ? "None" : value === "zoom" ? "Pulse zoom" : value === "flash" ? "Flash Beat" : value[0].toUpperCase()+value.slice(1)}</button>)}</div>}
          {activeTool === "filters" && <div className="flex gap-2 overflow-x-auto">{(Object.keys(FILTERS) as Filter[]).map((value) => <button key={value} type="button" onClick={() => setFilter(value)} className={pill + (filter === value ? " " + activePill : "")}>{value.toUpperCase()}</button>)}</div>}
          {activeTool === "ratio" && <div className="flex gap-2 overflow-x-auto">{(["9:16","1:1","16:9"] as const).map((value) => <button key={value} type="button" onClick={() => { setRatio(value); updateCanvasRatio(value); }} className={pill + (ratio === value ? " " + activePill : "")}>{value}</button>)}</div>}
        </div>
      </section>}

      <div className="shrink-0 flex items-center gap-2 overflow-x-auto border-t border-white/10 bg-[#0e0f16] px-2 py-1.5"><button type="button" disabled={!loaded} onClick={()=>{setActiveTool(null);setAdvancedOpen(v=>!v)}} className={"shrink-0 rounded-lg px-3 py-2 text-[10px] font-black "+(advancedOpen?"bg-cyan-300 text-black":"bg-white/[.07] text-white disabled:opacity-30")}>✦ More tools</button><span className="shrink-0 text-[9px] text-slate-500">{timelineClips.length} clips · {layerOn?"Layer on":"Single layer"}</span></div>
      <nav aria-label="Editing tools" className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[58px] w-full max-w-6xl items-center justify-around gap-1 overflow-x-auto border-t border-white/10 bg-[#101117]/95 px-1 shadow-[0_-12px_30px_rgba(0,0,0,.35)] backdrop-blur-xl">
        {tools.map(({ id, label, Icon }) => <button key={id} type="button" disabled={!loaded || (isPhoto && (id === "trim" || id === "speed"))} aria-pressed={activeTool === id} onClick={() => setActiveTool(activeTool === id ? null : id)} className={"flex shrink-0 flex-col items-center gap-1 rounded-lg px-3 py-2 text-[9px] font-bold disabled:opacity-30 " + (activeTool === id ? "text-cyan-200" : "text-slate-200")}><Icon size={18}/>{label}</button>)}
      </nav>
    </main>
  );
}
