import { useEffect, useMemo, useState } from "react";
import type { MediaFrameRatio } from "@/lib/media-framing";
import { useRef } from "react";
import { CoverPicker } from "@/components/nexora/src/components/nexora/src/components/nexora/CoverPicker";
type Props = {
  files: Blob[]; onFilesChange: (files: Blob[]) => void;
  onReplaceFile: (file: File, index: number) => void;
  onVideoCoverChange: (cover: Blob | null) => void;
  coverIndex: number; onCoverIndexChange: (index: number) => void;
  frameRatios: MediaFrameRatio[]; onFrameRatiosChange: (ratios: MediaFrameRatio[]) => void;
  focalPoints: {x:number;y:number}[]; onFocalPointsChange: (points:{x:number;y:number}[])=>void;
  zooms: number[]; onZoomsChange: (zooms:number[])=>void;
};
const ratios: MediaFrameRatio[] = ["original","1:1","4:5","16:9"];
export function CreatorMediaCarouselEditor(p:Props) {
 const [active,setActive]=useState(0);
 const replaceInput=useRef<HTMLInputElement>(null);
 const urls=useMemo(()=>p.files.map(f=>URL.createObjectURL(f)),[p.files]);
 useEffect(()=>()=>urls.forEach(URL.revokeObjectURL),[urls]);
 useEffect(()=>setActive(i=>Math.min(i,Math.max(0,p.files.length-1))),[p.files.length]);
 if(!p.files.length)return null;
 const move=(delta:number)=>{const to=active+delta;if(to<0||to>=p.files.length)return;const files=[...p.files],frames=[...p.frameRatios],points=[...p.focalPoints],zooms=[...p.zooms];[files[active],files[to]]=[files[to],files[active]];[frames[active],frames[to]]=[frames[to]??"original",frames[active]??"original"];[points[active],points[to]]=[points[to]??{x:50,y:50},points[active]??{x:50,y:50}];[zooms[active],zooms[to]]=[zooms[to]??1,zooms[active]??1];p.onFilesChange(files);p.onFrameRatiosChange(frames);p.onFocalPointsChange(points);p.onZoomsChange(zooms);p.onCoverIndexChange(p.coverIndex===active?to:p.coverIndex===to?active:p.coverIndex);setActive(to);};
 const remove=()=>{const files=p.files.filter((_,i)=>i!==active);p.onFilesChange(files);p.onFrameRatiosChange(p.frameRatios.filter((_,i)=>i!==active));p.onFocalPointsChange(p.focalPoints.filter((_,i)=>i!==active));p.onZoomsChange(p.zooms.filter((_,i)=>i!==active));p.onCoverIndexChange(Math.max(0,p.coverIndex>active?p.coverIndex-1:Math.min(active,files.length-1)));setActive(Math.max(0,Math.min(active,files.length-1)));};
 const duplicate=()=>{const files=[...p.files],frames=[...p.frameRatios],points=[...p.focalPoints],zooms=[...p.zooms];files.splice(active+1,0,files[active]);frames.splice(active+1,0,frames[active]??"original");points.splice(active+1,0,points[active]??{x:50,y:50});zooms.splice(active+1,0,zooms[active]??1);p.onFilesChange(files);p.onFrameRatiosChange(frames);p.onFocalPointsChange(points);p.onZoomsChange(zooms);p.onCoverIndexChange(p.coverIndex>active?p.coverIndex+1:p.coverIndex);setActive(active+1);};
 const file=p.files[active],url=urls[active],point=p.focalPoints[active]??{x:50,y:50},frameRatio=p.frameRatios[active]??"original";
 const viewportRatio=frameRatio==="original"?"4 / 5":frameRatio.replace(":", " / ");
 const cropMode=frameRatio!=="original";
 return <section aria-label="Mixed media carousel editor" className="rounded-xl border border-cyan-300/20 bg-slate-950/60 p-3 text-white">
 <header className="mb-2 flex justify-between"><b className="text-xs">Carousel editor · {p.files.length} slides</b><span className="text-xs text-cyan-200">{active+1}/{p.files.length}</span></header>
 <div className="mb-2 flex gap-2 overflow-x-auto">{p.files.map((f,i)=><button key={i} type="button" aria-label={`Select slide ${i+1}`} aria-pressed={active===i} onClick={()=>setActive(i)} className={`relative h-16 w-14 shrink-0 overflow-hidden rounded border ${active===i?"border-cyan-300":"border-white/20"}`}>{f.type.startsWith("video/")?<video src={urls[i]} muted className="h-full w-full object-cover"/>:<img src={urls[i]} alt={`Slide ${i+1}`} className="h-full w-full object-cover"/>}{p.coverIndex===i&&<small className="absolute inset-x-0 bottom-0 bg-cyan-300 text-slate-950">COVER</small>}</button>)}</div>
 <div className="grid grid-cols-[90px_1fr] gap-3"><div className="w-full overflow-hidden rounded bg-black" style={{aspectRatio:viewportRatio}}>{file.type.startsWith("video/")?<video src={url} controls muted className="h-full w-full" style={{objectFit:cropMode?"cover":"contain",objectPosition:point.x+"% "+point.y+"%",transform:"scale("+(p.zooms[active]??1)+")"}}/>:<img src={url} alt="Slide preview" className="h-full w-full" style={{objectFit:cropMode?"cover":"contain",objectPosition:point.x+"% "+point.y+"%",transform:"scale("+(p.zooms[active]??1)+")"}}/>}</div>
 <div className="space-y-2">{file.type.startsWith("video/")&&<CoverPicker key={url} videoSrc={url} onCoverChange={selected=>p.onVideoCoverChange(selected?.blob??null)}/>}<label className="block text-[10px]">Slide framing<select aria-label="Slide framing" value={p.frameRatios[active]??"original"} onChange={e=>{const v=[...p.frameRatios];v[active]=e.target.value as MediaFrameRatio;p.onFrameRatiosChange(v);}} className="mt-1 w-full rounded bg-slate-900 p-2">{ratios.map(r=><option key={r} value={r}>{r}</option>)}</select></label>
 <button type="button" onClick={()=>p.onCoverIndexChange(active)} className="w-full rounded border border-cyan-300/30 p-2 text-[10px]">Set post cover</button>
 <label className="block text-[9px]">Horizontal position<input aria-label="Horizontal position" type="range" min="0" max="100" value={point.x} onChange={e=>{const v=[...p.focalPoints];v[active]={...point,x:Number(e.target.value)};p.onFocalPointsChange(v);}} className="w-full"/></label>
 <label className="block text-[9px]">Vertical position<input aria-label="Vertical position" type="range" min="0" max="100" value={point.y} onChange={e=>{const v=[...p.focalPoints];v[active]={...point,y:Number(e.target.value)};p.onFocalPointsChange(v);}} className="w-full"/></label>
 <label className="block text-[9px]">Zoom<input aria-label="Slide zoom" type="range" min="1" max="3" step="0.05" value={p.zooms[active]??1} onChange={e=>{const v=[...p.zooms];v[active]=Number(e.target.value);p.onZoomsChange(v);}} className="w-full"/></label>
 <input ref={replaceInput} type="file" accept="image/*,video/*" className="hidden" onChange={e=>{const selected=e.target.files?.[0];if(selected)p.onReplaceFile(selected,active);e.currentTarget.value="";}}/><div className="grid grid-cols-2 gap-1"><button type="button" onClick={()=>replaceInput.current?.click()} className="rounded border border-cyan-300/30 p-2 text-[10px]">Replace slide</button><button type="button" aria-label="Move slide left" disabled={!active} onClick={()=>move(-1)}>←</button><button type="button" aria-label="Move slide right" disabled={active===p.files.length-1} onClick={()=>move(1)}>→</button><button type="button" aria-label="Duplicate slide" onClick={duplicate}>＋</button><button type="button" aria-label="Remove slide" onClick={remove}>×</button></div></div></div></section>;
}