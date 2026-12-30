import { useState } from "react";
import { toast } from "sonner";

type Ratio = "9:16" | "4:5" | "1:1" | "16:9";
type Filter = "none" | "vivid" | "cinema" | "bw" | "retro" | "cool";
type Effect = "none" | "zoom" | "glitch" | "shake" | "blur" | "flash";
type Adjustments = { brightness:number; contrast:number; saturation:number; sharpen:number; temperature:number; hue:number; fade:number; vignette:number; grain:number };
type Props = {
  disabled?: boolean;
  onFilter:(value:Filter)=>void;
  onEffect:(value:Effect)=>void;
  onAdjust:(value:Adjustments)=>void;
  onRatio:(value:Ratio)=>void;
  onRotate:(value:number)=>void;
  onCaption:(value:string)=>void;
  onClipAction:(action:"split"|"duplicate"|"layer"|"delete"|"stabilize"|"isolate")=>void;
};
const initial:Adjustments={brightness:100,contrast:100,saturation:100,sharpen:0,temperature:0,hue:0,fade:0,vignette:0,grain:0};
const base="shrink-0 rounded-xl border border-white/10 bg-white/[.06] px-3 py-2 text-[10px] font-bold text-slate-100";
export function CutStudioAdvancedTools(p:Props){
 const [panel,setPanel]=useState("presets");
 const [category,setCategory]=useState("Featured");
 const [values,setValues]=useState<Adjustments>(initial);
 const [filter,setFilter]=useState<Filter>("none");
 const [effect,setEffect]=useState<Effect>("none");
 const [ratio,setRatio]=useState<Ratio>("9:16");
 const [rotation,setRotation]=useState(0);
 const [presets,setPresets]=useState<Array<{name:string;filter:Filter;effect:Effect;values:Adjustments}>>([]);
 const [caption,setCaption]=useState("");
 const [captionFile,setCaptionFile]=useState("");
 const chooseFilter=(v:Filter)=>{setFilter(v);p.onFilter(v)};
 const chooseEffect=(v:Effect)=>{setEffect(v);p.onEffect(v)};
 const change=(key:keyof Adjustments,value:number)=>{const next={...values,[key]:value};setValues(next);p.onAdjust(next)};
 const savePreset=()=>{setPresets(x=>[...x,{name:"My preset "+(x.length+1),filter,effect,values}]);toast.success("Preset saved for this editor session")};
 const applyPreset=(x:{filter:Filter;effect:Effect;values:Adjustments})=>{chooseFilter(x.filter);chooseEffect(x.effect);setValues(x.values);p.onAdjust(x.values)};
 const filters:Array<{name:string;category:string;value:Filter}>=[
  {name:"Original",category:"Featured",value:"none"},{name:"4K Pop",category:"Featured",value:"vivid"},
  {name:"Holiday Glow",category:"Christmas",value:"retro"},{name:"Winter Lights",category:"Christmas",value:"cool"},
  {name:"Midnight",category:"New Year",value:"cool"},{name:"Fireworks",category:"New Year",value:"vivid"},
  {name:"Neon Hits",category:"Hits",value:"vivid"},{name:"Cinema",category:"Hits",value:"cinema"},
  {name:"Mono Life",category:"Life",value:"bw"},{name:"Vintage Life",category:"Life",value:"retro"},
  {name:"Landscape",category:"Landscape",value:"cinema"},{name:"Clear Sky",category:"Landscape",value:"cool"}
 ];
 return <section className="shrink-0 max-h-[38dvh] overflow-y-auto overscroll-contain border-t border-cyan-200/20 bg-[#11151f] px-3 py-2" aria-label="Advanced editing tools">
  <div className="mb-2 flex gap-3 overflow-x-auto">{["presets","filters","adjust","captions","effects","resize","clip"].map(x=><button key={x} disabled={p.disabled} type="button" onClick={()=>setPanel(x)} className={"shrink-0 text-[10px] font-bold capitalize "+(panel===x?"text-cyan-200":"text-slate-400")}>{x}</button>)}</div>
  {panel==="presets"&&<div className="flex gap-2 overflow-x-auto"><button type="button" className={base} onClick={savePreset}>＋ Save preset</button>{presets.map((x,i)=><button type="button" key={i} className={base} onClick={()=>applyPreset(x)}>{x.name}</button>)}</div>}
  {panel==="filters"&&<div className="space-y-2"><div className="flex gap-2 overflow-x-auto">{["Featured","Christmas","New Year","Hits","Life","Landscape"].map(x=><button key={x} type="button" className={base+(category===x?" border-cyan-300 text-cyan-100":"")} onClick={()=>setCategory(x)}>{x}</button>)}</div><div className="grid grid-cols-4 gap-2">{filters.filter(x=>x.category===category).map(x=><button type="button" key={x.name} className={base} onClick={()=>chooseFilter(x.value)}>{x.name}</button>)}</div></div>}
  {panel==="adjust"&&<div className="space-y-2"><div className="flex gap-2"><button type="button" className={base} onClick={()=>{const v={...values,brightness:108,contrast:112,saturation:112,sharpen:20};setValues(v);p.onAdjust(v)}}>✦ Smart enhance</button><button type="button" className={base} onClick={()=>{setValues(initial);p.onAdjust(initial)}}>Reset</button></div>{(Object.keys(values) as Array<keyof Adjustments>).map(k=><label key={k} className="flex items-center gap-2 text-[10px] capitalize text-slate-300"><span className="w-20">{k}</span><input type="range" aria-label={k} min={k==="hue"||k==="temperature"?-180:0} max={k==="hue"||k==="temperature"?180:k==="brightness"||k==="contrast"||k==="saturation"?200:100} value={values[k]} onChange={e=>change(k,Number(e.target.value))} className="min-w-0 flex-1 accent-cyan-300"/><span className="w-8 text-right tabular-nums">{values[k]}</span></label>)}</div>}
  {panel==="captions"&&<div className="space-y-2"><div className="flex gap-2 overflow-x-auto"><button type="button" className={base} onClick={()=>toast.info("Automatic speech transcription requires a connected speech-to-text service.")}>Auto captions</button><button type="button" className={base} onClick={()=>{setCaption("Your story starts here");p.onCaption("Your story starts here")}}>Title template</button><button type="button" className={base} onClick={()=>{setCaption("Make every moment count");p.onCaption("Make every moment count")}}>Pop template</button><button type="button" className={base} onClick={()=>toast.info("Auto lyrics requires a licensed lyrics-matching service.")}>Auto lyrics</button><label className={base+" cursor-pointer"}>Import captions<input className="hidden" type="file" accept=".srt,.vtt,text/plain" onChange={e=>{const f=e.target.files?.[0];if(f){setCaptionFile(f.name);void f.text().then(t=>{const v=t.split(/\\r?\\n/).filter(x=>x.trim()&&!/^\\d+$/.test(x.trim())&&!x.includes("-->")).join(" ").slice(0,500);setCaption(v);p.onCaption(v);toast.success("Caption text imported")})}e.currentTarget.value=""}}/></label></div><input value={caption} onChange={e=>{setCaption(e.target.value);p.onCaption(e.target.value)}} placeholder="Edit caption text" className="w-full rounded-lg border border-white/10 bg-black/30 p-2 text-xs"/>{captionFile&&<span className="text-[9px] text-slate-500">{captionFile}</span>}</div>}
  {panel==="effects"&&<div className="flex gap-2 overflow-x-auto">{(["none","zoom","glitch","shake","blur","flash"] as const).map(x=><button key={x} type="button" className={base} onClick={()=>chooseEffect(x)}>{x==="flash"?"Flash Beat":x}</button>)}{["Body","Photo","AI"].map(x=><button key={x} type="button" className={base} onClick={()=>toast.info(x+" effects require a connected effect pack or AI service.")}>{x} effects</button>)}</div>}
  {panel==="resize"&&<div className="space-y-2"><label className="flex items-center gap-2 text-[10px]">Rotate<input type="range" min={-180} max={180} value={rotation} onChange={e=>{setRotation(Number(e.target.value));p.onRotate(Number(e.target.value))}} className="flex-1 accent-cyan-300"/>{rotation}°</label><div className="flex gap-2 overflow-x-auto">{(["9:16","4:5","1:1","16:9"] as const).map(x=><button type="button" key={x} className={base} onClick={()=>{setRatio(x);p.onRatio(x)}}>{x}</button>)}</div></div>}
  {panel==="clip"&&<div className="flex gap-2 overflow-x-auto">{(["split","duplicate","layer","delete","stabilize","isolate"] as const).map(x=><button type="button" key={x} className={base} onClick={()=>p.onClipAction(x)}>{x==="isolate"?"Isolate voice":x[0].toUpperCase()+x.slice(1)}</button>)}</div>}
 </section>
}
