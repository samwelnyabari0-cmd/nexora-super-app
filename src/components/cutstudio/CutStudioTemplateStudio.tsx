import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Clapperboard, Image as ImageIcon, Music2, Pause, Play, Search, Skull, Volume2, VolumeX, Video, X } from "lucide-react";
import { toast } from "sonner";
import { getSplitPartAt, getSplitSegments } from "./cutStudioTimeline";

export type CutStudioTemplate = {
  id: string; title: string; category: string; description: string; media: "video" | "photo" | "mixed";
  minItems: number; maxItems: number; clipSeconds: number; transition: "skull" | "flash" | "zoom" | "soft";
  outro: string; gradient: string; tag: string; previewUrl?: string;
};

export const CUTSTUDIO_TEMPLATES: CutStudioTemplate[] = [
  {id:"velocity-4",title:"Velocity Four",category:"Video Edits",description:"Four fast cuts, speed ramps and a clean hero finish.",media:"video",minItems:4,maxItems:4,clipSeconds:1.4,transition:"flash",outro:"YOUR MOMENT",gradient:"from-cyan-950 via-blue-900 to-fuchsia-700",tag:"4 CLIPS"},
  {id:"velocity-5",title:"Velocity Five",category:"Video Edits",description:"Five-shot velocity montage with punchy beat-style cuts.",media:"video",minItems:5,maxItems:5,clipSeconds:1.25,transition:"zoom",outro:"NO LIMITS",gradient:"from-violet-950 via-indigo-800 to-cyan-500",tag:"5 CLIPS"},
  {id:"velocity-6",title:"Velocity Six",category:"Video Edits",description:"Six moments, escalating motion and a cinematic end card.",media:"video",minItems:6,maxItems:6,clipSeconds:1.15,transition:"flash",outro:"STAY IN MOTION",gradient:"from-slate-950 via-sky-900 to-blue-500",tag:"6 CLIPS"},
  {id:"velocity-7",title:"Velocity Seven",category:"Video Edits",description:"Seven rapid cuts designed for energetic reels and shorts.",media:"video",minItems:7,maxItems:7,clipSeconds:1.05,transition:"zoom",outro:"REPLAY THE FEELING",gradient:"from-red-950 via-orange-800 to-amber-400",tag:"7 CLIPS"},
  {id:"skull-4",title:"Skull Pulse 04",category:"Skull & Dark",description:"Four video moments separated by a bold animated skull flash.",media:"video",minItems:4,maxItems:4,clipSeconds:1.5,transition:"skull",outro:"FEARLESS",gradient:"from-zinc-950 via-slate-800 to-cyan-300",tag:"SKULL CUT"},
  {id:"skull-5",title:"Skull Sequence 05",category:"Skull & Dark",description:"Five shots with neon skull interstitials and a dark outro.",media:"video",minItems:5,maxItems:5,clipSeconds:1.35,transition:"skull",outro:"THE END IS A START",gradient:"from-black via-violet-950 to-fuchsia-500",tag:"5 + SKULL"},
  {id:"skull-6",title:"Six Souls",category:"Skull & Dark",description:"Six clips, pulsing skull transitions and a high-contrast finale.",media:"video",minItems:6,maxItems:6,clipSeconds:1.2,transition:"skull",outro:"OWN YOUR STORY",gradient:"from-neutral-950 via-red-950 to-rose-500",tag:"6 + SKULL"},
  {id:"skull-7",title:"Seven Lives",category:"Skull & Dark",description:"Seven cuts with skull cards between every moment and a signature outro.",media:"video",minItems:7,maxItems:7,clipSeconds:1.1,transition:"skull",outro:"REBORN",gradient:"from-black via-slate-900 to-purple-500",tag:"7 + SKULL"},
  {id:"skull-outro",title:"Skull End Transmission",category:"Outros",description:"A standalone animated skull end card for your final scene.",media:"mixed",minItems:1,maxItems:1,clipSeconds:2,transition:"skull",outro:"TRANSMISSION ENDED",gradient:"from-black via-zinc-900 to-red-500",tag:"OUTRO"},
  {id:"dark-reveal",title:"Dark Matter Reveal",category:"Skull & Dark",description:"A dark reveal, skull flash and bold title ending.",media:"mixed",minItems:3,maxItems:5,clipSeconds:1.6,transition:"skull",outro:"ENTER THE UNKNOWN",gradient:"from-black via-indigo-950 to-cyan-500",tag:"DARK EDIT"},
  {id:"photo-dump-6",title:"Life in Six Frames",category:"Photo Edits",description:"Six photos with smooth push-ins, clean cuts and a memory outro.",media:"photo",minItems:6,maxItems:6,clipSeconds:1.8,transition:"soft",outro:"LIFE LATELY",gradient:"from-amber-950 via-rose-900 to-pink-400",tag:"6 PHOTOS"},
  {id:"photo-dump-8",title:"The Photo Story",category:"Photo Edits",description:"Eight-photo story with gentle motion and a polished end slate.",media:"photo",minItems:8,maxItems:8,clipSeconds:1.6,transition:"soft",outro:"COLLECT MOMENTS",gradient:"from-emerald-950 via-teal-900 to-lime-300",tag:"8 PHOTOS"},
  {id:"photo-grid",title:"Editorial Photo Grid",category:"Photo Edits",description:"A gallery-like photo sequence with subtle cinematic zoom.",media:"photo",minItems:4,maxItems:7,clipSeconds:2,transition:"zoom",outro:"THE EDITION",gradient:"from-stone-950 via-neutral-800 to-orange-300",tag:"PHOTO STORY"},
  {id:"photo-polaroid",title:"Polaroid Memories",category:"Photo Edits",description:"Warm memory sequence with soft transitions and a scrapbook finish.",media:"photo",minItems:5,maxItems:9,clipSeconds:1.9,transition:"soft",outro:"KEEP THESE DAYS",gradient:"from-orange-950 via-amber-800 to-yellow-300",tag:"MEMORIES"},
  {id:"photo-3d",title:"Depth & Dimension",category:"Photo Edits",description:"Dynamic zoom motion and elegant transitions for still images.",media:"photo",minItems:3,maxItems:8,clipSeconds:2,transition:"zoom",outro:"A WORLD IN FRAMES",gradient:"from-blue-950 via-indigo-800 to-violet-400",tag:"3D MOTION"},
  {id:"photo-flash",title:"Flashback Carousel",category:"Photo Edits",description:"Fast photo cuts with a flash transition and bold closing frame.",media:"photo",minItems:4,maxItems:8,clipSeconds:1.3,transition:"flash",outro:"FLASHBACK COMPLETE",gradient:"from-fuchsia-950 via-pink-800 to-orange-300",tag:"FLASH CUT"},
  {id:"join-3",title:"Three Scene Join",category:"Join Videos",description:"Join three clips into one continuous vertical story.",media:"video",minItems:3,maxItems:3,clipSeconds:2.3,transition:"soft",outro:"ONE STORY",gradient:"from-slate-950 via-cyan-950 to-teal-400",tag:"3 VIDEOS"},
  {id:"join-4",title:"Four Clip Film",category:"Join Videos",description:"Four clips joined with smooth transitions and a final title.",media:"video",minItems:4,maxItems:4,clipSeconds:2,transition:"soft",outro:"CUT TO THE FUTURE",gradient:"from-slate-950 via-blue-950 to-sky-400",tag:"4 VIDEOS"},
  {id:"join-7",title:"Seven Clip Storyline",category:"Join Videos",description:"Seven video moments arranged into one fast-moving sequence.",media:"video",minItems:7,maxItems:7,clipSeconds:1.6,transition:"flash",outro:"STORY COMPLETE",gradient:"from-indigo-950 via-violet-900 to-pink-400",tag:"7 VIDEOS"},
  {id:"join-mix",title:"Mixed Media Flow",category:"Join Videos",description:"Blend photos and video clips into a single montage.",media:"mixed",minItems:3,maxItems:8,clipSeconds:1.8,transition:"zoom",outro:"MADE OF MOMENTS",gradient:"from-cyan-950 via-slate-900 to-purple-500",tag:"MIXED"},
  {id:"cinema-trailer",title:"Cinematic Trailer",category:"Cinematic",description:"Slow, dramatic shots with a premium title ending.",media:"mixed",minItems:3,maxItems:6,clipSeconds:2.8,transition:"soft",outro:"COMING INTO FOCUS",gradient:"from-neutral-950 via-slate-800 to-amber-500",tag:"FILM LOOK"},
  {id:"travel-film",title:"Wanderlust Film",category:"Cinematic",description:"Travel memories with soft motion and a location-style outro.",media:"mixed",minItems:4,maxItems:8,clipSeconds:2.1,transition:"soft",outro:"GO WHERE YOU FEEL ALIVE",gradient:"from-emerald-950 via-slate-800 to-sky-400",tag:"TRAVEL"},
  {id:"glow-up",title:"Glow Up Reveal",category:"Video Edits",description:"Before-to-after reveal with a flash cut and confident finish.",media:"video",minItems:2,maxItems:4,clipSeconds:1.8,transition:"flash",outro:"NEW ERA",gradient:"from-rose-950 via-fuchsia-900 to-amber-300",tag:"TRANSFORM"},
  {id:"freeze-beat",title:"Beat Freeze Hero",category:"Video Edits",description:"Freeze-frame style pacing, bold movement and a hero ending.",media:"video",minItems:3,maxItems:6,clipSeconds:1.7,transition:"zoom",outro:"MAIN CHARACTER",gradient:"from-zinc-950 via-slate-800 to-cyan-400",tag:"BEAT CUT"},
  {id:"sports-hype",title:"Sports Hype Reel",category:"Video Edits",description:"High-energy sports highlights with punchy cuts and a score-style outro.",media:"video",minItems:4,maxItems:7,clipSeconds:1.25,transition:"flash",outro:"PLAY TO WIN",gradient:"from-green-950 via-emerald-800 to-lime-300",tag:"HYPE"},
  {id:"fashion-runway",title:"Runway Motion",category:"Video Edits",description:"Fashion and outfit cuts with elegant zooms and a clean end slate.",media:"video",minItems:3,maxItems:6,clipSeconds:1.6,transition:"zoom",outro:"OWN THE LOOK",gradient:"from-neutral-950 via-stone-800 to-rose-300",tag:"STYLE"},
  {id:"creator-intro",title:"Creator Signature Intro",category:"Outros",description:"A clean branded opener/outro sequence for your creator identity.",media:"mixed",minItems:1,maxItems:3,clipSeconds:2,transition:"zoom",outro:"FOLLOW THE JOURNEY",gradient:"from-slate-950 via-cyan-950 to-violet-500",tag:"BRAND"},
  {id:"subscribe-end",title:"Follow & Subscribe Endcard",category:"Outros",description:"A bold closing card that leaves space for your channel call-to-action.",media:"mixed",minItems:1,maxItems:2,clipSeconds:2,transition:"flash",outro:"FOLLOW FOR MORE",gradient:"from-violet-950 via-indigo-900 to-cyan-400",tag:"CTA"},
  {id:"minimal-end",title:"Minimal Fade Out",category:"Outros",description:"A refined fade-to-black ending for cinematic or professional edits.",media:"mixed",minItems:1,maxItems:1,clipSeconds:2,transition:"soft",outro:"THANK YOU FOR WATCHING",gradient:"from-neutral-950 via-slate-900 to-slate-500",tag:"CLEAN OUTRO"},
  {id:"meme-punch",title:"Meme Punchline",category:"Social",description:"Quick reaction sequence with a punchy final caption.",media:"mixed",minItems:2,maxItems:5,clipSeconds:1.35,transition:"flash",outro:"YOU HAD TO BE THERE",gradient:"from-orange-950 via-red-900 to-yellow-300",tag:"MEME"},
  {id:"lyric-flow",title:"Lyric Moodboard",category:"Social",description:"A visual mood sequence with a closing lyric-style title.",media:"mixed",minItems:3,maxItems:7,clipSeconds:1.8,transition:"soft",outro:"ON REPEAT",gradient:"from-fuchsia-950 via-violet-900 to-indigo-400",tag:"MOOD"},
  {id:"product-showcase",title:"Product Spotlight",category:"Social",description:"A clean product showcase with a premium brand ending.",media:"mixed",minItems:3,maxItems:6,clipSeconds:2,transition:"zoom",outro:"MADE TO STAND OUT",gradient:"from-slate-950 via-blue-950 to-amber-400",tag:"BRAND FILM"},
];

const categories = ["For You","Video Edits","Join Videos","Join Photos","Photo Edits","Skull & Dark","Cinematic","Social","Outros"];
const kindLabel = (kind: CutStudioTemplate["media"]) => kind === "video" ? "VIDEO" : kind === "photo" ? "PHOTO" : "MIXED";

export function CutStudioArtwork({ variant, gradient, className = "" }: { variant: string; gradient?: string; className?: string }) {
  const seed = variant.split("").reduce((value, char) => value + char.charCodeAt(0), 0);
  const tilt = (seed % 17) - 8;
  const glowX = 34 + (seed % 52);
  const glowY = 24 + (seed % 36);
  return (
    <div aria-hidden="true" className={"pointer-events-none overflow-hidden bg-gradient-to-br " + (gradient || "from-cyan-950 via-violet-950 to-fuchsia-700") + " " + className}>
      <div className="absolute inset-0 opacity-60" style={{ backgroundImage: "radial-gradient(circle at " + glowX + "% " + glowY + "%, rgba(255,255,255,.42), transparent 32%), linear-gradient(135deg, rgba(255,255,255,.12), transparent 48%, rgba(0,0,0,.4))" }} />
      <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <circle cx={250 - seed % 60} cy={42 + seed % 40} r={42 + seed % 24} fill="rgba(255,255,255,.16)" />
        <path d={"M0 " + (126 + seed % 22) + " Q75 " + (72 + seed % 24) + " 150 126 T320 110 V180 H0Z"} fill="rgba(4,8,20,.48)" />
        <path d={"M0 " + (148 + seed % 18) + " L70 " + (94 + seed % 28) + " L126 144 L190 " + (82 + seed % 25) + " L258 140 L320 94 V180 H0Z"} fill="rgba(0,0,0,.34)" />
        <g transform={"rotate(" + tilt + " 160 90)"} fill="none" stroke="rgba(255,255,255,.72)" strokeWidth="2">
          <rect x="74" y="22" width="172" height="112" rx="12" fill="rgba(8,12,24,.22)" />
          <rect x="84" y="32" width="152" height="92" rx="7" fill="rgba(255,255,255,.08)" />
          <path d="M92 105 L128 70 L154 92 L181 56 L228 105" />
          <circle cx="194" cy="55" r="11" fill="rgba(255,255,255,.36)" stroke="none" />
        </g>
        <path d="M18 26 H54 M18 26 V62 M302 118 H266 M302 118 V154" stroke="rgba(255,255,255,.56)" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/65 to-transparent" />
      <div className="absolute inset-x-3 bottom-2 flex items-end gap-1">
        {[0,1,2,3].map((frame) => <span key={frame} className="h-1.5 flex-1 rounded-full bg-white/65" style={{ opacity: .45 + ((seed + frame) % 5) * .1 }} />)}
      </div>
    </div>
  );
}


function VelocityDemoPreview({ template }: { template: CutStudioTemplate }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const backgroundVideoRef = useRef<HTMLVideoElement>(null);
  const [segment, setSegment] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const [ratio, setRatio] = useState("9 / 16");
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    const target = canvas ?? video;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio >= 0.25), { threshold: [0, 0.25, 0.5] });
    observer.observe(target);
    return () => observer.disconnect();
  }, [template.previewUrl]);
  const slots = Math.max(1, template.maxItems || 4);
  const sceneLabels = useMemo(() => Array.from({ length: slots }, (_, index) => {
    if (index === slots - 1) return "HERO FINISH";
    if (index === 0) return template.media === "photo" ? "OPENING FRAME" : "OPENING SHOT";
    if (template.transition === "skull") return "SKULL FLASH";
    if (template.transition === "flash") return "FLASH CUT";
    if (template.transition === "zoom") return "MOTION PUSH";
    return template.media === "photo" ? "PHOTO MOMENT" : "SCENE " + String(index + 1).padStart(2, "0");
  }), [slots, template.media, template.transition]);

  useEffect(() => {
    if (!playing || !inView || template.previewUrl) return;
    let frame = 0;
    let lastSegment = -1;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      const beat = Math.max(0.5, template.clipSeconds) * 1000;
      const current = Math.floor(now / beat) % slots;
      const phase = (now % beat) / beat;
      if (current !== lastSegment) { lastSegment = current; setSegment(current); }
      const w = canvas.width, h = canvas.height;
      const palettes = [["#041b2b","#087e9b","#6d28d9"],["#160c36","#4338ca","#06b6d4"],["#071c28","#0e7490","#c026d3"],["#1c1034","#7c2d12","#0891b2"]];
      const colors = palettes[current % palettes.length];
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, colors[0]); bg.addColorStop(.56, colors[1]); bg.addColorStop(1, colors[2]);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      const glow = ctx.createRadialGradient(w * (.25 + phase * .5), h * (.25 + current * .12), 4, w * .5, h * .45, w * .8);
      glow.addColorStop(0, "rgba(255,255,255,.32)"); glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w * .5, h * .48);
      ctx.rotate((current % 2 ? -1 : 1) * (phase - .5) * .16);
      const scale = .9 + .14 * Math.sin(phase * Math.PI);
      ctx.scale(scale, scale);
      ctx.fillStyle = "rgba(3,8,20,.42)";
      ctx.beginPath(); ctx.moveTo(-w*.62,h*.12); ctx.lineTo(-w*.2,-h*.28); ctx.lineTo(w*.04,h*.08); ctx.lineTo(w*.34,-h*.38); ctx.lineTo(w*.65,h*.14); ctx.lineTo(w*.65,h*.62); ctx.lineTo(-w*.62,h*.62); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.68)"; ctx.lineWidth = 5;
      ctx.strokeRect(-w*.34,-h*.26,w*.68,h*.52);
      ctx.fillStyle = "rgba(255,255,255,.13)"; ctx.fillRect(-w*.29,-h*.2,w*.58,h*.4);
      ctx.fillStyle = "#fff"; ctx.font = "900 34px system-ui"; ctx.textAlign = "center";
      const sceneLabel = sceneLabels[current] || "YOUR STORY";
      ctx.font = "900 " + Math.max(20, Math.min(34, 300 / sceneLabel.length)) + "px system-ui";
      ctx.fillText(sceneLabel,0,h*.04);
      ctx.restore();
      if (phase < .075) { ctx.fillStyle = "rgba(255,255,255," + (1 - phase/.075) * .52 + ")"; ctx.fillRect(0,0,w,h); }
      ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.font = "800 20px system-ui"; ctx.textAlign = "left";
      ctx.fillText("NEXORA  /  VELOCITY", 28, h - 54);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [playing, inView, template.previewUrl, slots, sceneLabels]);

  useEffect(() => {
    const video = videoRef.current;
    const backgroundVideo = backgroundVideoRef.current;
    if (!template.previewUrl) return;
    if (playing && inView) {
      if (backgroundVideo) void backgroundVideo.play().catch(() => {});
      if (video) void video.play().catch(() => setPlaying(false));
    } else {
      video?.pause();
      backgroundVideo?.pause();
    }
  }, [playing, inView, template.previewUrl]);

  const toggleSound = () => {
    if (!template.previewUrl) return;
    setMuted(value => !value);
  };

  return <div className="flex flex-col items-center gap-2">
    <div className="relative mx-auto inline-block max-h-[32dvh] max-w-full overflow-hidden rounded-2xl border border-white/15 bg-[#050812] shadow-2xl"
      style={{ aspectRatio: ratio, maxHeight: "32dvh", maxWidth: "100%" }}>
      {template.previewUrl ? <>
        <video ref={backgroundVideoRef} src={template.previewUrl} muted loop playsInline preload="metadata" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-2xl" />
        <video ref={videoRef} src={template.previewUrl} autoPlay muted={muted} loop playsInline
          onLoadedMetadata={event => { const v = event.currentTarget; if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth + " / " + v.videoHeight); }}
          onTimeUpdate={event => { const v = event.currentTarget; if (Number.isFinite(v.duration) && v.duration > 0) setSegment(Math.min(slots - 1, Math.floor((v.currentTime / v.duration) * slots))); }}
          className="relative z-[1] block max-h-[32dvh] max-w-full object-contain" />
      </> : <canvas ref={canvasRef} width={360} height={640} style={{ aspectRatio: ratio, width: "auto", height: "auto", maxHeight: "32dvh", maxWidth: "100%" }} className="block max-h-[32dvh] max-w-full" aria-label={"Animated " + template.title + " motion concept preview"} />}
      <span className="absolute left-3 top-3 z-10 rounded-full border border-white/20 bg-black/65 px-2.5 py-1 text-[9px] font-black tracking-wider text-white">{template.tag || slots + " CLIPS"}</span>
      <div className="absolute inset-x-3 bottom-3 z-10 flex items-center justify-between">
        <div className="flex flex-1 gap-1.5 pr-3">{Array.from({length: slots}, (_, index) => <span key={index} className="h-1.5 flex-1 rounded-full bg-white/25"><span className={"block h-full rounded-full transition-all duration-300 " + (index <= segment ? "bg-cyan-300" : "bg-transparent")} /></span>)}</div>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setPlaying(value => !value)} aria-label={playing ? "Pause demo" : "Play demo"} className="grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white">{playing ? <Pause size={14}/> : <Play size={14}/>}</button>
          <button type="button" onClick={toggleSound} disabled={!template.previewUrl} aria-label={!template.previewUrl ? "Sample audio is not available" : muted ? "Enable demo audio" : "Mute demo audio"} title={!template.previewUrl ? "Audio is available when a video demo is attached" : undefined} className="grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white disabled:cursor-not-allowed disabled:opacity-40">{muted ? <VolumeX size={14}/> : <Volume2 size={14}/>}</button>
        </div>
      </div>
    </div>
    <span className="text-[9px] font-bold uppercase tracking-[.16em] text-cyan-200">{template.previewUrl ? "Video demo" : "Motion concept"} · scene {segment + 1} of {slots}</span>
  </div>;
}

export function CutStudioTemplateLibrary({ onUse }: { onUse: (template: CutStudioTemplate) => void }) {
  const [category,setCategory] = useState("For You");
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState<CutStudioTemplate | null>(null);
  const items = useMemo(() => CUTSTUDIO_TEMPLATES.filter(t => (category === "For You" || (category === "Join Photos" ? (t.category === "Photo Edits" && t.media === "photo") : t.category === category)) && (!query.trim() || (t.title+" "+t.description+" "+t.category+" "+t.tag).toLowerCase().includes(query.toLowerCase()))),[category,query]);
  return <section className="px-3 pb-24 pt-3">
    <div className="mb-3 flex items-end justify-between"><div><p className="text-[9px] font-black uppercase tracking-[.24em] text-cyan-200">NEXORA creator collection</p><h1 className="mt-1 text-2xl font-black tracking-tight">Edit templates</h1><p className="mt-1 text-[10px] text-slate-400">Reusable video, photo, transition and outro blueprints.</p></div><span className="rounded-full border border-cyan-200/20 bg-cyan-200/10 px-2.5 py-1 text-[9px] font-bold text-cyan-100">{CUTSTUDIO_TEMPLATES.length} DESIGNS</span></div>
    <div className="mb-3 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.05] px-3 py-2"><Search size={15} className="text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search edits, skull, 4 clips, photo…" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-500"/><button type="button" onClick={()=>setQuery("")} className="text-[10px] text-slate-400">Clear</button></div>
    <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{categories.map(c=><button key={c} type="button" onClick={()=>setCategory(c)} className={"shrink-0 rounded-full border px-3 py-1.5 text-[9px] font-bold "+(category===c?"border-cyan-200 bg-cyan-200 text-slate-950":"border-white/10 bg-white/[.04] text-slate-300")}>{c}</button>)}</div>
    <div className="mb-3 grid grid-cols-3 gap-2">{[{label:"Video joins",icon:Video,cat:"Join Videos"},{label:"Photo joins",icon:ImageIcon,cat:"Join Photos"},{label:"Skull edits",icon:Skull,cat:"Skull & Dark"}].map(x=><button key={x.cat} type="button" onClick={()=>setCategory(x.cat)} className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111722] px-2 py-2 text-left text-[9px] font-bold text-slate-200"><x.icon size={14} className="text-cyan-200"/>{x.label}</button>)}</div>
    <div className="grid grid-cols-2 gap-2.5">{items.map(t=><button key={t.id} type="button" onClick={()=>setSelected(t)} className="overflow-hidden rounded-xl border border-white/10 bg-[#121620] text-left transition active:scale-[.98]">
      <div className={"relative flex h-[118px] flex-col justify-between overflow-hidden bg-gradient-to-br "+t.gradient+" p-2.5"}>
        <div className="absolute inset-0"><CutStudioArtwork variant={t.id} gradient={t.gradient} className="h-full w-full"/></div>
        <div className="relative z-10 flex items-start justify-between"><span className="rounded-md bg-black/55 px-1.5 py-1 text-[8px] font-black tracking-wide text-white">{t.tag}</span><span className="rounded-full border border-white/25 bg-black/45 px-1.5 py-1 text-[8px] font-bold">{kindLabel(t.media)}</span></div>
        <div className="relative z-10 flex items-end justify-between"><span className="max-w-[80%] text-[13px] font-black leading-tight text-white drop-shadow">{t.title}</span><span className="grid h-7 w-7 place-items-center rounded-full border border-white/20 bg-black/35"><Play size={12} fill="currentColor"/></span></div>
      </div>
      <div className="p-2"><b className="block truncate text-[10px]">{t.title}</b><div className="mt-1 flex items-center justify-between gap-1"><span className="text-[9px] text-slate-500">{t.minItems===t.maxItems?t.minItems+" assets":t.minItems+"–"+t.maxItems+" assets"}</span><span className="text-[8px] font-bold text-cyan-200">{t.category}</span></div></div>
    </button>)}</div>
    {!items.length&&<p className="py-10 text-center text-xs text-slate-500">No templates match this search.</p>}
    {selected&&<div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/80 p-2 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label={selected.title}>
      <div className="flex max-h-[calc(100dvh-16px)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-cyan-200/20 bg-[#10151f] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-[9px] font-black uppercase tracking-[.2em] text-cyan-200">NEXORA TEMPLATE</p><h2 className="text-lg font-black">{selected.title}</h2></div><button type="button" onClick={()=>setSelected(null)} aria-label="Close template preview" className="grid h-9 w-9 place-items-center rounded-full bg-white/[.06]"><X size={16}/></button></div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3">
          <VelocityDemoPreview template={selected}/>
          <p className="line-clamp-2 text-[11px] leading-snug text-slate-300">{selected.description}</p>
          <div className="grid grid-cols-3 gap-1.5 text-center"><div className="rounded-lg bg-white/[.05] p-2"><b className="block text-sm">{selected.minItems===selected.maxItems?selected.minItems:selected.minItems+"–"+selected.maxItems}</b><span className="text-[8px] text-slate-500">MEDIA SLOTS</span></div><div className="rounded-lg bg-white/[.05] p-2"><b className="block text-sm">{selected.clipSeconds}s</b><span className="text-[8px] text-slate-500">PER CLIP</span></div><div className="rounded-lg bg-white/[.05] p-2"><b className="block text-sm capitalize">{selected.transition}</b><span className="text-[8px] text-slate-500">TRANSITION</span></div></div>
          <div className="rounded-lg border border-cyan-200/15 bg-cyan-200/[.04] p-2">
            <div className="mb-2 flex items-center justify-between"><span className="text-[8px] font-black tracking-[.16em] text-cyan-200">YOUR EDIT FLOW</span><span className="text-[8px] text-slate-500">{selected.maxItems} slots · {selected.clipSeconds}s each</span></div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {Array.from({length:selected.maxItems},(_,index)=><div key={index} className="min-w-[66px] rounded-md border border-white/10 bg-[#171e2a] px-2 py-2">
                <span className="block text-[8px] font-black text-cyan-200">0{index+1}</span>
                <b className="mt-1 block text-[9px] text-white">{index===0?"Opening":index===selected.maxItems-1?"Hero shot":selected.media==="photo"?"Photo":"Clip"}</b>
                <span className="mt-1 block text-[8px] text-slate-500">{selected.clipSeconds}s</span>
              </div>)}
              <div className="min-w-[76px] rounded-md border border-fuchsia-300/20 bg-fuchsia-300/[.08] px-2 py-2"><span className="block text-[8px] font-black text-fuchsia-200">END</span><b className="mt-1 block text-[9px] text-white">Outro card</b><span className="mt-1 block text-[8px] text-slate-500">“{selected.outro}”</span></div>
            </div>
            <p className="mt-2 text-[8px] leading-relaxed text-slate-400">Add your media → arrange each scene → apply {selected.transition} transitions → finish with the outro → export.</p>
          </div>
          <p className="text-[9px] text-slate-500">Your original media stays untouched. Every scene remains editable before export.</p>
        </div>
        <footer className="shrink-0 border-t border-white/10 bg-[#10151f] p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]"><button type="button" onClick={()=>{onUse(selected);setSelected(null)}} className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 py-3 text-xs font-black text-slate-950 shadow-[0_8px_28px_rgba(34,211,238,.16)]"><Check size={15}/> Use Template · Add Your Clips</button></footer>
      </div>
    </div>}
  </section>;
}

type Source = HTMLVideoElement | HTMLImageElement;
type SceneEdit = { zoom:number; x:number; y:number; fit:"cover"|"contain"; rotation:number; brightness:number; contrast:number; saturation:number; flashIntensity:number; text:string; textStyle:"bold"|"neon"|"minimal"; fontSize:number; textY:number; trimStart:number; trimEnd:number; speed:number; muted:boolean; splitAt:number|null; transition:"skull"|"flash"|"zoom"|"soft"; filter:"none"|"cinema"|"vivid"|"mono"|"warm" };
const freshSceneEdit = (transition:CutStudioTemplate["transition"]="soft"):SceneEdit => ({zoom:1,x:0,y:0,fit:"cover",rotation:0,brightness:100,contrast:100,saturation:100,flashIntensity:70,text:"",textStyle:"bold",fontSize:42,textY:78,trimStart:0,trimEnd:0,speed:1,muted:true,splitAt:null,transition,filter:"none"});
export function CutStudioTemplateComposer({ template, files, onPickSlot, onExit }: { template: CutStudioTemplate; files: Array<File | null>; onPickSlot: (slotIndex: number) => void; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourcesRef = useRef<Array<Source | null>>([]);
  const urlsRef = useRef<string[]>([]);
  const cancelledRef = useRef(false);
  const [ready,setReady] = useState(0);
  const [busy,setBusy] = useState(false);
  const [progress,setProgress] = useState(0);
  const [status,setStatus] = useState("Preparing your media");
  const [selectedIndex,setSelectedIndex] = useState(0);
  const [panel,setPanel] = useState<"frame"|"adjust"|"text"|"clip">("frame");
  const [ratio,setRatio] = useState<"9:16"|"4:5"|"1:1"|"16:9">("9:16");
  const [sceneEdits,setSceneEdits] = useState<SceneEdit[]>(() => files.map(()=>freshSceneEdit(template.transition)));
  const [splitSecondEdits,setSplitSecondEdits] = useState<Record<number,SceneEdit>>({});
  const [activeSplitPart,setActiveSplitPart] = useState<0|1>(0);
  const [audioFile,setAudioFile] = useState<File|null>(null);
  const audioElementRef = useRef<HTMLAudioElement|null>(null);
  const audioContextRef = useRef<AudioContext|null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode|null>(null);
  const filledCount = files.filter((file): file is File => Boolean(file)).length;
  const allReady = files.length > 0 && filledCount === files.length && ready === files.length;
  useEffect(()=>{
    if(!audioFile){audioElementRef.current=null;audioDestinationRef.current=null;return}
    const url=URL.createObjectURL(audioFile);
    const audio=new Audio(url);audio.preload="auto";audio.loop=false;
    let context:AudioContext|null=null;let source:MediaElementAudioSourceNode|null=null;let destination:MediaStreamAudioDestinationNode|null=null;
    try{
      const AudioContextClass=window.AudioContext;
      if(!AudioContextClass)throw new Error("Web Audio is unavailable");
      context=new AudioContextClass();source=context.createMediaElementSource(audio);destination=context.createMediaStreamDestination();
      source.connect(destination);source.connect(context.destination);
      audioElementRef.current=audio;audioContextRef.current=context;audioDestinationRef.current=destination;
    }catch{toast.error("This browser cannot prepare the selected audio track.");setAudioFile(null);audioElementRef.current=null;audioDestinationRef.current=null;void context?.close();URL.revokeObjectURL(url)}
    return ()=>{audio.pause();audio.removeAttribute("src");audio.load();source?.disconnect();void context?.close();URL.revokeObjectURL(url);if(audioElementRef.current===audio)audioElementRef.current=null;if(audioContextRef.current===context)audioContextRef.current=null;if(audioDestinationRef.current===destination)audioDestinationRef.current=null};
  },[audioFile]);
  useEffect(()=>{const canvas=canvasRef.current;if(!canvas)return;const sizes={"9:16":[1080,1920],"4:5":[1080,1350],"1:1":[1080,1080],"16:9":[1920,1080]} as const;canvas.width=sizes[ratio][0];canvas.height=sizes[ratio][1];},[ratio]);
  useEffect(()=>{
    cancelledRef.current=false; setReady(0);
    setSceneEdits(current=>files.map((_,index)=>current[index]??freshSceneEdit(template.transition)));
    setSelectedIndex(current=>Math.min(current,Math.max(0,files.length-1)));
    const urls:string[]=[]; const sources:Array<Source|null>=[];
    files.forEach(file=>{
      if(!file){sources.push(null);return;}
      const url=URL.createObjectURL(file); urls.push(url);
      if(file.type.startsWith("video/")){
        const v=document.createElement("video"); v.src=url; v.muted=true; v.playsInline=true; v.preload="auto";
        v.addEventListener("loadeddata",()=>setReady(n=>n+1),{once:true});
        v.addEventListener("error",()=>toast.error("A video could not be decoded."),{once:true}); sources.push(v);
      }else{
        const img=new Image(); img.onload=()=>setReady(n=>n+1); img.onerror=()=>toast.error("A photo could not be decoded."); img.src=url; sources.push(img);
      }
    });
    urlsRef.current=urls; sourcesRef.current=sources;
    return ()=>{cancelledRef.current=true;sources.forEach(source=>{if(source instanceof HTMLVideoElement)source.pause()});urls.forEach(URL.revokeObjectURL)};
  },[files,template.transition]);
  const updateScene=(patch:Partial<SceneEdit>)=>{
    if(activeSplitPart===1 && sceneEdits[selectedIndex]?.splitAt!==null){setSplitSecondEdits(current=>({...current,[selectedIndex]:{...(current[selectedIndex]??sceneEdits[selectedIndex]??freshSceneEdit(template.transition)),...patch}}));return;}
    setSceneEdits(current=>current.map((item,index)=>index===selectedIndex?{...item,...patch}:item));
  };
  const cover=(source:Source,zoom=1,index=selectedIndex,overrideEdit?:SceneEdit)=>{
    const canvas=canvasRef.current,ctx=canvas?.getContext("2d"); if(!canvas||!ctx)return;
    const sw=source instanceof HTMLVideoElement?source.videoWidth:source.naturalWidth;
    const sh=source instanceof HTMLVideoElement?source.videoHeight:source.naturalHeight;
    if(!sw||!sh)return;
    const edit=overrideEdit??sceneEdits[index]??freshSceneEdit();
    const fitScale=edit.fit==="contain"?Math.min(canvas.width/sw,canvas.height/sh):Math.max(canvas.width/sw,canvas.height/sh);
    const scale=fitScale*edit.zoom*zoom,w=sw*scale,h=sh*scale;
    const filters:{[key:string]:string}={none:"none",cinema:"contrast(1.18) saturate(.86) sepia(.12)",vivid:"contrast(1.15) saturate(1.35)",mono:"grayscale(1) contrast(1.12)",warm:"sepia(.25) saturate(1.15)"};
    ctx.save();ctx.fillStyle="#05060b";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.translate(canvas.width/2+edit.x*canvas.width/100,canvas.height/2+edit.y*canvas.height/100);
    ctx.rotate(edit.rotation*Math.PI/180);
    ctx.filter=filters[edit.filter]+" brightness("+edit.brightness+"%) contrast("+edit.contrast+"%) saturate("+edit.saturation+"%)";
    ctx.drawImage(source,-w/2,-h/2,w,h);ctx.filter="none";
    if(edit.text.trim()){
      ctx.textAlign="center";ctx.textBaseline="middle";ctx.font=(edit.textStyle==="minimal"?"700 ":"900 ")+edit.fontSize+"px system-ui";ctx.lineWidth=edit.textStyle==="minimal"?0:Math.max(3,edit.fontSize*.09);ctx.strokeStyle="rgba(0,0,0,.8)";ctx.fillStyle=edit.textStyle==="neon"?"#9ef7ff":"#fff";ctx.shadowColor=edit.textStyle==="neon"?"rgba(0,229,255,.9)":"transparent";ctx.shadowBlur=edit.textStyle==="neon"?24:0;
      const lines=edit.text.split(/\r?\n/).slice(0,3);lines.forEach((line,lineIndex)=>{const y=canvas.height*(edit.textY/100)+(lineIndex-(lines.length-1)/2)*edit.fontSize*1.2;ctx.strokeText(line,canvas.width/2,y);ctx.fillText(line,canvas.width/2,y)});
    }
    ctx.shadowBlur=0;ctx.restore();
  };
  useEffect(()=>{
    if(!files[selectedIndex]||busy)return;
    const source=sourcesRef.current[selectedIndex];if(!source)return;
    if(source instanceof HTMLVideoElement&&source.readyState<2)return;
    if(source instanceof HTMLImageElement&&!source.complete)return;
    const edit=sceneEdits[selectedIndex]??freshSceneEdit(template.transition);
    if(source instanceof HTMLVideoElement){
      source.pause();
      const target=Math.max(0,edit.trimStart);
      if(Math.abs(source.currentTime-target)>.03){
        const draw=()=>cover(source,1,selectedIndex);
        source.addEventListener("seeked",draw,{once:true});
        source.currentTime=target;
        return ()=>source.removeEventListener("seeked",draw);
      }
    }
    cover(source,1,selectedIndex,activeSplitPart===1&&edit.splitAt!==null?(splitSecondEdits[selectedIndex]??edit):edit);
  },[files,ready,busy,selectedIndex,sceneEdits,splitSecondEdits,activeSplitPart,ratio,template.transition]);

  const skullFrame=(p:number)=>{
    const c=canvasRef.current,ctx=c?.getContext("2d");if(!c||!ctx)return;
    const w=c.width,h=c.height,scale=.82+.18*Math.sin(p*Math.PI);
    ctx.fillStyle="#03040a";ctx.fillRect(0,0,w,h);
    const glow=ctx.createRadialGradient(w/2,h*.48,10,w/2,h*.48,w*.55);glow.addColorStop(0,"rgba(0,229,255,.34)");glow.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    ctx.save();ctx.translate(w/2,h*.47);ctx.scale(scale,scale);ctx.rotate(Math.sin(p*Math.PI*2)*.08);
    ctx.fillStyle="#e8f5ff";ctx.strokeStyle="#65eaff";ctx.lineWidth=10;
    ctx.beginPath();ctx.moveTo(0,-190);ctx.bezierCurveTo(145,-190,170,-65,140,35);ctx.lineTo(95,135);ctx.lineTo(70,165);ctx.lineTo(-70,165);ctx.lineTo(-95,135);ctx.lineTo(-140,35);ctx.bezierCurveTo(-170,-65,-145,-190,0,-190);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle="#05060b";ctx.beginPath();ctx.ellipse(-68,-35,43,54,-.18,0,Math.PI*2);ctx.ellipse(68,-35,43,54,.18,0,Math.PI*2);ctx.fill();
    ctx.beginPath();ctx.moveTo(0,10);ctx.lineTo(-22,53);ctx.lineTo(22,53);ctx.closePath();ctx.fill();
    ctx.strokeStyle="#05060b";ctx.lineWidth=8;for(let x=-54;x<=54;x+=27){ctx.beginPath();ctx.moveTo(x,110);ctx.lineTo(x,158);ctx.stroke()}
    ctx.restore();
    ctx.fillStyle="#9eefff";ctx.font="900 28px system-ui";ctx.textAlign="center";ctx.fillText("NEXORA • SKULL CUT",w/2,h*.84);
  };
  const outroFrame=(p:number)=>{
    const c=canvasRef.current,ctx=c?.getContext("2d");if(!c||!ctx)return;
    const w=c.width,h=c.height;ctx.fillStyle="#05060b";ctx.fillRect(0,0,w,h);
    const g=ctx.createLinearGradient(0,0,w,h);g.addColorStop(0,"rgba(0,229,255,.32)");g.addColorStop(.55,"rgba(103,80,255,.22)");g.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    ctx.globalAlpha=Math.min(1,p*3);ctx.textAlign="center";ctx.fillStyle="#fff";ctx.font="900 62px system-ui";ctx.fillText(template.outro.toUpperCase(),w/2,h*.48);
    ctx.fillStyle="#8eeeff";ctx.font="700 24px system-ui";ctx.fillText("MADE WITH NEXORA MOTION STUDIO",w/2,h*.55);ctx.globalAlpha=1;
  };
  const animate=(seconds:number,draw:(p:number)=>void)=>new Promise<void>(resolve=>{
    const start=performance.now();const frame=(now:number)=>{if(cancelledRef.current){resolve();return}const p=Math.min(1,(now-start)/(seconds*1000));draw(p);if(p<1)requestAnimationFrame(frame);else resolve()};requestAnimationFrame(frame);
  });
  const renderSequence=async()=>{
    const sources=sourcesRef.current;if(!sources.length)throw new Error("No media selected");
    const soundtrack=audioElementRef.current;
    if(soundtrack){soundtrack.currentTime=0;await audioContextRef.current?.resume();try{await soundtrack.play()}catch{toast.error("The soundtrack could not start; continuing without it.")}}
    for(let i=0;i<sources.length;i++){
      if(cancelledRef.current)return;
      const source=sources[i]; if(!source) throw new Error("Fill every media slot before previewing or exporting.");
      setSelectedIndex(i); setStatus("Scene "+(i+1)+" of "+sources.length);setProgress(Math.round(i/sources.length*90));
      if(source instanceof HTMLVideoElement){
        source.pause();
        const edit=sceneEdits[i]??freshSceneEdit();
        const startAt=Math.max(0,Math.min(edit.trimStart,Number.isFinite(source.duration)?source.duration:edit.trimStart));
        if(Math.abs(source.currentTime-startAt)>.02){
          await new Promise<void>((resolve,reject)=>{
            const done=()=>{source.removeEventListener("error",fail);resolve()};
            const fail=()=>{source.removeEventListener("seeked",done);reject(new Error("A selected video could not be positioned for export."))};
            source.addEventListener("seeked",done,{once:true});source.addEventListener("error",fail,{once:true});source.currentTime=startAt;
          });
        }
        const sourceEnd=Number.isFinite(source.duration)?source.duration:template.clipSeconds;
        const clipLength=template.clipSeconds;
        const clipEnd=edit.trimEnd>startAt?Math.min(edit.trimEnd,sourceEnd):sourceEnd;
        const contentEnd=Math.min(clipEnd,startAt+clipLength*edit.speed);
        source.playbackRate=edit.speed;source.muted=edit.muted;
        try{await source.play()}catch{throw new Error("This video could not be played by your browser.")};
        const startedAt=performance.now();
        await new Promise<void>((resolve,reject)=>{
          let raf=0;let settled=false;let watchdog=0;let lastMediaTime=source.currentTime;let lastMediaAdvance=performance.now();
          const finish=(error?:Error)=>{if(settled)return;settled=true;window.clearTimeout(watchdog);cancelAnimationFrame(raf);source.pause();if(error)reject(error);else resolve()};
          const draw=()=>{
            if(cancelledRef.current){finish();return}
            const now=performance.now();const elapsed=Math.max(0,(now-startedAt)/1000);
            if(source.currentTime>lastMediaTime+.01){lastMediaTime=source.currentTime;lastMediaAdvance=now}
            if(source.ended||source.currentTime>=contentEnd)source.pause();
            const secondEdit=splitSecondEdits[i]??edit;
            const activeEdit=getSplitPartAt(elapsed,edit.splitAt)===1?secondEdit:edit;
            source.muted=activeEdit.muted;source.playbackRate=activeEdit.speed;
            cover(source,1+.035*Math.min(1,elapsed/clipLength),i,activeEdit);
            if(elapsed>=clipLength-.015){finish();return}
            if(source.error){finish(new Error("A selected video stopped decoding during export."));return}
            if(!source.paused&&now-lastMediaAdvance>1800){finish(new Error("A selected video stalled while rendering. Try a shorter clip or a lower-resolution source."));return}
            raf=requestAnimationFrame(draw);
          };
          raf=requestAnimationFrame(draw);
          watchdog=window.setTimeout(()=>{if(!settled&&(performance.now()-startedAt)/1000<clipLength-.05)finish(new Error("A selected video stalled while rendering. Try a shorter clip or a lower-resolution source."))},Math.max(15000,clipLength*3000+10000));
        });
      }else await animate(template.clipSeconds,p=>{const edit=sceneEdits[i]??freshSceneEdit();const activeEdit=getSplitPartAt(p*template.clipSeconds,edit.splitAt)===1?(splitSecondEdits[i]??edit):edit;cover(source,1+.075*p,i,activeEdit)});
      if(i<sources.length-1){
        const transition=sceneEdits[i]?.transition??template.transition;
        setStatus(transition==="skull"?"Skull transition":"Transition");
        if(transition==="skull")await animate(.62,skullFrame);
        else if(transition==="flash")await animate(.24,p=>{const c=canvasRef.current,ctx=c?.getContext("2d");if(c&&ctx){const intensity=(sceneEdits[i]?.flashIntensity??70)/100;ctx.fillStyle=p<.5?"rgba(244,251,255,"+intensity+")":"#05060b";ctx.fillRect(0,0,c.width,c.height)}});
        else if(transition==="zoom")await animate(.38,p=>{const c=canvasRef.current,ctx=c?.getContext("2d");if(c&&ctx){ctx.fillStyle="rgba(4,6,14,"+(1-p)+")";ctx.fillRect(0,0,c.width,c.height);ctx.strokeStyle="rgba(100,230,255,"+(1-p)+")";ctx.lineWidth=18*(1-p);ctx.strokeRect(c.width*.08-p*c.width*.04,c.height*.08-p*c.height*.04,c.width*.84+p*c.width*.08,c.height*.84+p*c.height*.08)}});
        else await animate(.42,p=>{const c=canvasRef.current,ctx=c?.getContext("2d");if(c&&ctx){ctx.fillStyle="rgba(4,6,14,"+(1-p)+")";ctx.fillRect(0,0,c.width,c.height)}});
      }
    }
    setStatus("Outro");await animate(1.8,outroFrame);setProgress(100);
    if(soundtrack){soundtrack.pause();soundtrack.currentTime=0}
  };
  const preview=async()=>{if(!allReady||busy)return;cancelledRef.current=false;setBusy(true);try{await renderSequence()}catch(e){toast.error(e instanceof Error?e.message:"Preview failed")}finally{audioElementRef.current?.pause();if(audioElementRef.current)audioElementRef.current.currentTime=0;setBusy(false);setStatus("Preview ready")}};
  const saveProject=()=>{
    try{const project={version:2,templateId:template.id,templateTitle:template.title,savedAt:new Date().toISOString(),ratio,assets:files.map(file=>file?({name:file.name,type:file.type,size:file.size}):null),audioTrack:audioFile?({name:audioFile.name,type:audioFile.type,size:audioFile.size}):null,sceneEdits,splitSecondEdits};
      const key="nexora_cutstudio_template_projects_v1";const existing=JSON.parse(localStorage.getItem(key)||"[]");localStorage.setItem(key,JSON.stringify([project,...(Array.isArray(existing)?existing:[])].slice(0,30)));
      const blob=new Blob([JSON.stringify(project,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="nexora-"+template.id+"-project.json";a.click();URL.revokeObjectURL(url);toast.success("Project settings saved. Export the video when ready.");
    }catch{toast.error("Could not save this project on this device.");}
  };
  const exportVideo=async()=>{
    const canvas=canvasRef.current;if(!canvas||!allReady||busy)return;
    if(!("MediaRecorder" in window)||!canvas.captureStream){toast.error("Video export is not supported by this browser.");return}
    cancelledRef.current=false;setBusy(true);setProgress(0);setStatus("Rendering video");
    const stream=canvas.captureStream(30);audioDestinationRef.current?.stream.getAudioTracks().forEach(track=>stream.addTrack(track));const mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp8")?"video/webm;codecs=vp8":MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":"video/webm";
    const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4500000});const chunks:BlobPart[]=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const stopped=new Promise<void>(resolve=>{recorder.onstop=()=>resolve()});
    recorder.start(1000);
    try{await renderSequence();if(cancelledRef.current)throw new Error("Export cancelled");recorder.stop();await stopped;const blob=new Blob(chunks,{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="nexora-"+template.id+".webm";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);toast.success("Your template video is exported.");}
    catch(e){if(recorder.state!=="inactive")recorder.stop();await stopped;toast.error(e instanceof Error?e.message:"Export failed")}
    finally{audioElementRef.current?.pause();if(audioElementRef.current)audioElementRef.current.currentTime=0;stream.getTracks().forEach(t=>t.stop());setBusy(false);setStatus("Ready")}
  };
  const selectedEdit=activeSplitPart===1&&sceneEdits[selectedIndex]?.splitAt!==null?(splitSecondEdits[selectedIndex]??sceneEdits[selectedIndex]??freshSceneEdit(template.transition)):(sceneEdits[selectedIndex]??freshSceneEdit(template.transition));
  const splitSegments=getSplitSegments(template.clipSeconds,sceneEdits[selectedIndex]?.splitAt??null);
  return <div className="fixed inset-0 z-[98] flex flex-col bg-[#08090f] text-white" role="dialog" aria-modal="true" aria-label="Template composer">
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-white/10 px-3"><button type="button" onClick={()=>{cancelledRef.current=true;onExit()}} className="grid h-9 w-9 place-items-center rounded-full bg-white/[.06]" aria-label="Back"><ArrowLeft size={17}/></button><div className="min-w-0 flex-1"><b className="block truncate text-xs">{template.title}</b><span className="text-[9px] text-slate-500">{filledCount}/{files.length} slots filled · {template.clipSeconds}s per slot · {template.transition} transition</span></div><span aria-label="Browser-based WebM export" className="flex items-center gap-1 rounded-full bg-cyan-200/10 px-2 py-1 text-[9px] font-bold text-cyan-100"><Clapperboard size={11}/> WEBM EXPORT</span></header>
    <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-hidden p-2">
      <div className="relative flex max-h-[24dvh] w-full max-w-[210px] items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl"><canvas ref={canvasRef} width={1080} height={1920} style={{aspectRatio:ratio.replace(":"," / ")}} className="block h-auto max-h-[24dvh] w-auto max-w-full"/>{!files[selectedIndex]&&<div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-center text-xs text-slate-300"><span className="text-3xl text-cyan-200">＋</span><b>Slot {selectedIndex+1} is empty</b><button type="button" onClick={()=>onPickSlot(selectedIndex)} className="rounded-lg bg-cyan-300 px-4 py-2 text-[10px] font-black text-slate-950">Add media</button></div>}</div>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-white/[.04] p-2"><div className="mb-1.5 flex items-center justify-between"><b className="text-xs">{status}</b><span className="text-[10px] tabular-nums text-cyan-200">{progress}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-300 transition-all" style={{width:progress+"%"}}/></div><div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{files.map((file,i)=><button key={i} type="button" onClick={()=>{setSelectedIndex(i);if(!file)onPickSlot(i)}} aria-label={file?"Select scene "+(i+1):"Add media to scene "+(i+1)} className={"w-[76px] shrink-0 rounded-md border px-2 py-1.5 text-left "+(selectedIndex===i?"border-cyan-300 bg-cyan-300/10":"border-white/10 bg-black/20")}><span className="flex items-center justify-between text-[9px] font-bold"><span>SLOT {i+1}</span><span className="text-cyan-200">{file?"✓": "＋"}</span></span><span className="mt-1 block truncate text-[8px] text-slate-400">{file?file.name:"Tap to add media"}</span><span className="mt-1 block text-[8px] text-slate-600">{template.clipSeconds.toFixed(1)}s</span></button>)}</div><p className="mt-1.5 text-[8px] text-slate-500">Timeline · {files.length} scenes · {(files.length*template.clipSeconds).toFixed(1)}s before transitions and outro</p><div className="mt-2 rounded-lg border border-cyan-200/15 bg-cyan-200/[.04] px-2.5 py-2"><div className="mb-1.5 flex items-center justify-between"><span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider text-cyan-100"><Music2 size={12}/> Audio / Beat</span><label className="cursor-pointer rounded-md border border-cyan-200/20 bg-cyan-200/10 px-2 py-1 text-[8px] font-bold text-cyan-100">{audioFile?"Replace track":"Add audio"}<input type="file" accept="audio/*" className="hidden" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file){setAudioFile(file);toast.success("Audio track added to the edit.")}event.currentTarget.value=""}}/></label></div><div className="flex h-5 items-center gap-1">{Array.from({length:28},(_,i)=><span key={i} className="flex-1 rounded-full bg-cyan-300/70" style={{height:(5+((i*7)%15))+"px",opacity:.35+((i%4)*.14)}}/>)}</div><div className="mt-1 flex items-center justify-between gap-2"><p className="min-w-0 truncate text-[8px] text-slate-400">{audioFile?audioFile.name:"Add a soundtrack to include audio in Preview and Export"}</p>{audioFile&&<button type="button" disabled={busy} onClick={()=>setAudioFile(null)} className="shrink-0 text-[8px] font-bold text-rose-300">Remove</button>}</div></div><label className="mt-1.5 flex items-center gap-2 text-[8px] text-slate-400">Scene scrubber <input aria-label="Scene scrubber" type="range" min={0} max={Math.max(0,files.length-1)} step={1} value={selectedIndex} onChange={e=>setSelectedIndex(Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/></label></div>
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-white/10 bg-[#111722]">
        <div className="grid grid-cols-4 border-b border-white/10">{(["frame","adjust","text","clip"] as const).map(name=><button key={name} type="button" onClick={()=>setPanel(name)} className={"py-2 text-[10px] font-black uppercase "+(panel===name?"bg-cyan-300 text-slate-950":"text-slate-400")}>{name}</button>)}</div>
        <div className="max-h-[min(24dvh,196px)] space-y-2 overflow-y-auto overscroll-contain p-3">
          <div className="flex items-center justify-between"><label className="text-[10px] font-bold text-slate-300">Selected scene</label><span className="text-[9px] text-cyan-200">#{selectedIndex+1} / {files.length}</span></div><div className="flex gap-1.5 overflow-x-auto pb-1">{files.map((file,index)=><button key={index} type="button" onClick={()=>{setSelectedIndex(index);setActiveSplitPart(0);if(!file)onPickSlot(index)}} className={"min-w-12 rounded-lg border px-3 py-2 text-[10px] font-bold "+(selectedIndex===index?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 text-slate-400")}>#{index+1}{file?" ✓":" +"}</button>)}</div>
          {panel==="frame"&&<>
            <button type="button" onClick={()=>onPickSlot(selectedIndex)} className="rounded-lg border border-cyan-200/25 bg-cyan-200/10 px-3 py-2 text-[10px] font-bold text-cyan-100">{files[selectedIndex]?"Replace slot media":"Add slot media"}</button>
            <div className="grid grid-cols-2 gap-2"><label className="text-[10px] text-slate-400">Frame fit<select value={selectedEdit?.fit??"cover"} onChange={e=>updateScene({fit:e.target.value as SceneEdit["fit"]})} className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d16] p-2 text-xs text-white"><option value="cover">Fill / Crop</option><option value="contain">Fit / Letterbox</option></select></label><label className="text-[10px] text-slate-400">Aspect ratio<select value={ratio} onChange={e=>setRatio(e.target.value as typeof ratio)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d16] p-2 text-xs text-white"><option>9:16</option><option>4:5</option><option>1:1</option><option>16:9</option></select></label></div>
            {([["Zoom","zoom",.5,3,.05],["Horizontal position","x",-50,50,1],["Vertical position","y",-50,50,1],["Rotate","rotation",-180,180,1]] as const).map(([label,key,min,max,step])=><label key={key} className="block text-[10px] text-slate-400">{label}<input type="range" min={min} max={max} step={step} value={selectedEdit?.[key]??(key==="zoom"?1:0)} onChange={e=>updateScene({[key]:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label>)}
          </>}
          {panel==="adjust"&&<>
            <label className="block text-[10px] text-slate-400">Color look<select value={selectedEdit?.filter??"none"} onChange={e=>updateScene({filter:e.target.value as SceneEdit["filter"]})} className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d16] p-2 text-xs text-white"><option value="none">Original</option><option value="cinema">Cinema</option><option value="vivid">Vivid</option><option value="mono">Black & white</option><option value="warm">Warm</option></select></label>
            {([["Brightness","brightness",0,200],["Contrast","contrast",0,200],["Saturation","saturation",0,200],["Flash intensity","flashIntensity",0,100]] as const).map(([label,key,min,max])=><label key={key} className="block text-[10px] text-slate-400">{label} · {selectedEdit?.[key]??(key==="flashIntensity"?70:100)}<input type="range" min={min} max={max} value={selectedEdit?.[key]??(key==="flashIntensity"?70:100)} onChange={e=>updateScene({[key]:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label>)}
            <button type="button" onClick={()=>updateScene({brightness:100,contrast:100,saturation:100,flashIntensity:70,filter:"none"})} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">Reset adjustments</button>
          </>}
          {panel==="text"&&<>
            <label className="block text-[10px] text-slate-400">On-frame title / caption<textarea value={selectedEdit?.text??""} onChange={e=>updateScene({text:e.target.value})} maxLength={90} rows={2} placeholder="Type text for this scene…" className="mt-1 w-full resize-none rounded-lg border border-white/10 bg-[#080d16] p-2 text-xs text-white outline-none"/></label>
            <div className="flex flex-wrap gap-1.5">{(["bold","neon","minimal"] as const).map(style=><button key={style} type="button" onClick={()=>updateScene({textStyle:style})} className={"rounded-full border px-3 py-1.5 text-[9px] font-bold capitalize "+((selectedEdit?.textStyle??"bold")===style?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 text-slate-400")}>{style}</button>)}</div><div className="flex flex-wrap gap-1.5">{[{label:"Top",value:18},{label:"Center",value:50},{label:"Bottom",value:82}].map(position=><button key={position.label} type="button" onClick={()=>updateScene({textY:position.value})} className={"rounded-full border px-3 py-1.5 text-[9px] font-bold "+((selectedEdit?.textY??78)===position.value?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 text-slate-400")}>{position.label}</button>)}</div><label className="block text-[10px] text-slate-400">Text size · {selectedEdit?.fontSize??42}<input type="range" min={20} max={84} value={selectedEdit?.fontSize??42} onChange={e=>updateScene({fontSize:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label><label className="block text-[10px] text-slate-400">Text vertical position · {selectedEdit?.textY??78}%<input type="range" min={10} max={95} value={selectedEdit?.textY??78} onChange={e=>updateScene({textY:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label>
            <button type="button" onClick={()=>updateScene({text:""})} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">Remove text</button>
          </>}
          {panel==="clip"&&<>
            <p className="text-[10px] text-slate-400">Per-slot timing and transition controls. Photos use the template duration.</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>onPickSlot(selectedIndex)} className="rounded-lg border border-cyan-200/25 bg-cyan-200/10 px-3 py-2 text-[10px] font-bold text-cyan-100">Replace slot</button><button type="button" onClick={()=>updateScene({muted:!(selectedEdit?.muted??true)})} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">{(activeSplitPart===1?(splitSecondEdits[selectedIndex]?.muted??selectedEdit?.muted??true):(selectedEdit?.muted??true))?"Unmute clip":"Mute clip"}</button></div><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>{const current=sceneEdits[selectedIndex]??freshSceneEdit(template.transition);if(current.splitAt===null){setSceneEdits(items=>items.map((item,index)=>index===selectedIndex?{...item,splitAt:Math.max(.1,template.clipSeconds/2)}:item));setSplitSecondEdits(items=>({...items,[selectedIndex]:{...current}}));setActiveSplitPart(1)}else{setSceneEdits(items=>items.map((item,index)=>index===selectedIndex?{...item,splitAt:null}:item));setSplitSecondEdits(items=>{const next={...items};delete next[selectedIndex];return next});setActiveSplitPart(0)}}} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">{selectedEdit?.splitAt===null?"Split clip":"Merge split"}</button><button type="button" onClick={()=>updateScene({trimStart:0,trimEnd:template.clipSeconds})} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">Reset trim</button></div>{selectedEdit?.splitAt!==null&&<div className="space-y-2 rounded-lg border border-cyan-200/20 bg-cyan-200/[.04] p-2"><div className="flex items-center justify-between"><span className="text-[9px] font-bold text-cyan-100">SPLIT SEGMENTS</span><span className="text-[9px] text-slate-500">Edit each half separately</span></div><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>setActiveSplitPart(0)} className={"rounded-md border px-2 py-2 text-[10px] font-bold "+(activeSplitPart===0?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 text-slate-400")}>A · {splitSegments[0].end.toFixed(1)}s</button><button type="button" onClick={()=>setActiveSplitPart(1)} className={"rounded-md border px-2 py-2 text-[10px] font-bold "+(activeSplitPart===1?"border-cyan-300 bg-cyan-300/15 text-cyan-100":"border-white/10 text-slate-400")}>B · {(splitSegments[1]?.end-splitSegments[1]?.start).toFixed(1)}s</button></div><label className="block text-[9px] text-slate-400">Cut point · {(selectedEdit?.splitAt??0).toFixed(2)}s<input type="range" min=".1" max={Math.max(.2,template.clipSeconds-.1)} step=".05" value={selectedEdit?.splitAt??template.clipSeconds/2} onChange={event=>setSceneEdits(items=>items.map((item,index)=>index===selectedIndex?{...item,splitAt:Number(event.target.value)}:item))} className="mt-1 w-full accent-cyan-300"/></label></div>}
            <label className="block text-[10px] text-slate-400">Playback speed · {(selectedEdit?.speed??1).toFixed(2)}×<input type="range" min=".5" max="2" step=".05" value={selectedEdit?.speed??1} onChange={e=>updateScene({speed:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label>
            <label className="block text-[10px] text-slate-400">Transition after this slot (shared)<select disabled={activeSplitPart===1} value={sceneEdits[selectedIndex]?.transition??template.transition} onChange={e=>setSceneEdits(items=>items.map((item,index)=>index===selectedIndex?{...item,transition:e.target.value as SceneEdit["transition"]}:item))} className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d16] p-2 text-xs text-white"><option value="soft">Soft dissolve</option><option value="flash">Flash</option><option value="zoom">Zoom</option><option value="skull">Skull</option></select></label>
            {sourcesRef.current[selectedIndex] instanceof HTMLVideoElement ? <div className="space-y-2">{activeSplitPart===1 ? <p className="text-[10px] text-slate-500">Source trim is shared by both split segments. Adjust the cut point above to change segment length.</p> : <div className="space-y-2"><label className="block text-[10px] text-slate-400">Trim start · {(selectedEdit?.trimStart??0).toFixed(1)}s<input type="range" min={0} max={Math.max(1,(sourcesRef.current[selectedIndex] as HTMLVideoElement).duration||30)} step={.1} value={selectedEdit?.trimStart??0} onChange={e=>updateScene({trimStart:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label><label className="block text-[10px] text-slate-400">Trim end · {(selectedEdit?.trimEnd??0).toFixed(1)}s (0 = source end)<input type="range" min={0} max={Math.max(1,(sourcesRef.current[selectedIndex] as HTMLVideoElement).duration||30)} step={.1} value={selectedEdit?.trimEnd??0} onChange={e=>updateScene({trimEnd:Number(e.target.value)})} className="mt-1 w-full accent-cyan-300"/></label></div>}</div> : <p className="text-[10px] text-slate-500">This asset is a photo; clip duration is controlled by the template.</p>}
            <button type="button" onClick={()=>{setSceneEdits(current=>current.map((item,index)=>index===selectedIndex?freshSceneEdit(template.transition):item));setSplitSecondEdits(current=>{const next={...current};delete next[selectedIndex];return next});setActiveSplitPart(0)}} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold">Reset this scene</button>
          </>}
          <p className="text-[9px] text-slate-500">Adjustments are applied to the live preview and baked into the exported video.</p>
        </div>
      </div>
      
    </div>
    <footer className="flex shrink-0 gap-2 border-t border-white/10 bg-[#10131b] p-3"><button type="button" onClick={saveProject} disabled={!allReady||busy} className="rounded-xl border border-white/15 bg-white/[.06] px-3 py-3 text-[10px] font-bold disabled:opacity-40">Save project</button><button type="button" disabled={!allReady||busy} onClick={preview} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[.06] py-3 text-xs font-bold disabled:opacity-40"><Play size={15}/> Preview</button><button type="button" disabled={!allReady||busy} onClick={exportVideo} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-300 py-3 text-xs font-black text-slate-950 disabled:opacity-40"><Clapperboard size={15}/>{busy?"Rendering…":"Export video"}</button></footer>
  </div>;
}