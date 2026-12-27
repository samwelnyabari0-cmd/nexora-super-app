import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, Film, Pause, Play, Scissors, Upload, Volume2, VolumeX, X } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

type Ratio = "9:16" | "4:5" | "1:1" | "16:9";
const ratios: Ratio[] = ["9:16", "4:5", "1:1", "16:9"];
const fmt = (n: number) => { if (!Number.isFinite(n)) return "0:00"; const s=Math.max(0,Math.floor(n)); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); };

export default function ReelsEditorWorkspace() {
  const navigate=useNavigate();
  const videoRef=useRef<HTMLVideoElement>(null);
  const stageRef=useRef<HTMLDivElement>(null);
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const fileRef=useRef<HTMLInputElement>(null);
  const objectUrl=useRef<string|null>(null);
  const raf=useRef<number>(0);
  const recorder=useRef<MediaRecorder|null>(null);
  const chunks=useRef<Blob[]>([]);
  const [fileName,setFileName]=useState("");
  const [duration,setDuration]=useState(0);
  const [start,setStart]=useState(0);
  const [end,setEnd]=useState(0);
  const [playhead,setPlayhead]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [caption,setCaption]=useState("");
  const [captionPos,setCaptionPos]=useState({x:50,y:72});
  const [dragging,setDragging]=useState(false);
  const [ratio,setRatio]=useState<Ratio>("9:16");
  const [fontSize,setFontSize]=useState(28);
  const [captionColor,setCaptionColor]=useState("#ffffff");
  const [bold,setBold]=useState(true);
  const [muted,setMuted]=useState(false);
  const [volume,setVolume]=useState(1);
  const [exporting,setExporting]=useState(false);
  const [exportPct,setExportPct]=useState(0);
  const [notice,setNotice]=useState("");

  const setMessage=(message:string)=>{setNotice(message);window.setTimeout(()=>setNotice(""),2600);};
  const loadFile=(file?:File)=>{if(!file||!file.type.startsWith("video/"))return;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);const url=URL.createObjectURL(file);objectUrl.current=url;setFileName(file.name);setStart(0);setEnd(0);setPlayhead(0);setDuration(0);setPlaying(false);if(videoRef.current){videoRef.current.pause();videoRef.current.src=url;videoRef.current.load();}};
  useEffect(()=>()=>{if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);cancelAnimationFrame(raf.current);recorder.current?.state==="recording"&&recorder.current.stop();},[]);
  useEffect(()=>{if(videoRef.current){videoRef.current.volume=volume;videoRef.current.muted=muted;}},[volume,muted]);
  const onMeta=()=>{const d=videoRef.current?.duration||0;setDuration(d);setEnd(d);setPlayhead(0);};
  const onTime=()=>{const v=videoRef.current;if(!v)return;setPlayhead(v.currentTime);if(v.currentTime>=end&&playing){v.pause();v.currentTime=end;setPlaying(false);}};
  const togglePlay=async()=>{const v=videoRef.current;if(!v||!duration)return;if(v.paused){if(v.currentTime<start||v.currentTime>=end)v.currentTime=start;try{await v.play();setPlaying(true);}catch{setMessage("Playback could not start. Tap play again.");}}else{v.pause();setPlaying(false);}};
  const seek=(time:number)=>{const v=videoRef.current;if(!v)return;const t=Math.max(start,Math.min(end,time));v.currentTime=t;setPlayhead(t);};
  const drawFrame=useCallback(()=>{const v=videoRef.current,c=canvasRef.current;if(!v||!c||!v.videoWidth||!v.videoHeight)return;const [rw,rh]=ratio.split(":").map(Number);const aspect=rw/rh;const w=720,h=Math.round(720/aspect);c.width=w;c.height=h;const ctx=c.getContext("2d");if(!ctx)return;ctx.fillStyle="#000";ctx.fillRect(0,0,w,h);const sourceAspect=v.videoWidth/v.videoHeight;let sx=0,sy=0,sw=v.videoWidth,sh=v.videoHeight;if(sourceAspect>aspect){sw=sh*aspect;sx=(v.videoWidth-sw)/2;}else{sh=sw/aspect;sy=(v.videoHeight-sh)/2;}ctx.drawImage(v,sx,sy,sw,sh,0,0,w,h);if(caption.trim()){const size=fontSize*(w/360);ctx.font=(bold?"700 ":"500 ")+size+"px system-ui, sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="rgba(0,0,0,.7)";ctx.shadowColor="rgba(0,0,0,.8)";ctx.shadowBlur=8;ctx.fillStyle=captionColor;const lines=caption.split("\n");lines.forEach((line,i)=>ctx.fillText(line,w*captionPos.x/100,h*captionPos.y/100+i*size*1.2,w*.88));}},[ratio,caption,fontSize,captionColor,bold,captionPos]);
  useEffect(()=>{drawFrame();},[drawFrame,playhead]);
  const beginExport=async()=>{const v=videoRef.current,c=canvasRef.current;if(!v||!c||!duration||exporting)return;if(!("MediaRecorder" in window)||!("captureStream" in c)){setMessage("Video export is not supported by this browser. Try the latest Chrome on Android.");return;}const candidates=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"];const mime=candidates.find(t=>MediaRecorder.isTypeSupported(t));if(!mime){setMessage("This browser has no supported video encoder.");return;}setExporting(true);setExportPct(0);chunks.current=[];try{seek(start);drawFrame();const stream=c.captureStream(30);const source=v as HTMLVideoElement&{captureStream?:()=>MediaStream;mozCaptureStream?:()=>MediaStream};const media=source.captureStream?.()||source.mozCaptureStream?.();media?.getAudioTracks().forEach(track=>stream.addTrack(track));const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5_000_000});recorder.current=rec;rec.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data);};rec.onerror=()=>{setExporting(false);stream.getTracks().forEach(t=>t.stop());setMessage("Export failed. Your edit is still here.");};rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(chunks.current,{type:mime});if(!blob.size){setMessage("No video data was produced.");setExporting(false);return;}const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="nexora-reel-"+Date.now()+".webm";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),30000);setExporting(false);setExportPct(100);v.pause();setPlaying(false);setMessage("Reel exported as WebM.");};rec.start(250);v.currentTime=start;await v.play();setPlaying(true);const tick=()=>{drawFrame();const p=Math.max(0,Math.min(100,((v.currentTime-start)/Math.max(.01,end-start))*100));setExportPct(p);if(v.currentTime>=end||v.ended){v.pause();setPlaying(false);if(rec.state==="recording")rec.stop();cancelAnimationFrame(raf.current);return;}raf.current=requestAnimationFrame(tick);};raf.current=requestAnimationFrame(tick);}catch{recorder.current?.state==="recording"&&recorder.current.stop();setExporting(false);setMessage("Could not start export. Check browser media permissions.");}};
  const moveCaption=(e:React.PointerEvent<HTMLDivElement>)=>{if(!dragging||!stageRef.current)return;const r=stageRef.current.getBoundingClientRect();setCaptionPos({x:Math.max(6,Math.min(94,((e.clientX-r.left)/r.width)*100)),y:Math.max(8,Math.min(92,((e.clientY-r.top)/r.height)*100))});};
  const onStartChange=(n:number)=>{const v=Math.max(0,Math.min(n,end-.2));setStart(v);if(playhead<v)seek(v);};
  const onEndChange=(n:number)=>{const v=Math.max(start+.2,Math.min(n,duration));setEnd(v);if(playhead>v)seek(v);};
  return <main className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#080a12] text-white">
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#101522] px-3"><div className="flex items-center gap-2"><button onClick={()=>navigate({to:"/chrono"})} className="rounded-lg p-2" aria-label="Back to photo editor"><ArrowLeft size={18}/></button><Film className="text-cyan-300" size={19}/><div><b className="text-sm">Reels Editor</b><div className="max-w-40 truncate text-[10px] text-white/45">{fileName||"Video studio"}</div></div></div><button onClick={()=>fileRef.current?.click()} className="flex items-center gap-1 rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-xs font-bold text-cyan-100"><Upload size={14}/> Import</button><input ref={fileRef} hidden type="file" accept="video/*" onChange={e=>{loadFile(e.target.files?.[0]);e.currentTarget.value="";}}/></header>
    <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-hidden p-2">
      <div ref={stageRef} className="relative flex min-h-0 max-h-full w-auto max-w-full flex-1 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black" style={{aspectRatio:ratio.replace(":"," / "),maxWidth:"min(100%, 48dvh)"}} onPointerMove={moveCaption} onPointerUp={()=>setDragging(false)} onPointerCancel={()=>setDragging(false)}>
        <video ref={videoRef} playsInline preload="metadata" className="h-full w-full object-cover" onLoadedMetadata={onMeta} onTimeUpdate={onTime} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onClick={togglePlay}/>
        {caption&&<div onPointerDown={e=>{e.preventDefault();setDragging(true);(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);}} onPointerMove={moveCaption} onPointerUp={()=>setDragging(false)} className="absolute max-w-[88%] cursor-move select-none text-center drop-shadow-[0_2px_8px_rgba(0,0,0,.9)]" style={{left:captionPos.x+"%",top:captionPos.y+"%",transform:"translate(-50%,-50%)",fontSize:fontSize+"px",fontWeight:bold?800:500,color:captionColor,whiteSpace:"pre-wrap",textShadow:"0 2px 8px #000"}}>{caption}</div>}
        {!duration&&<div className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center"><div><Film className="mx-auto mb-2 text-white/30" size={34}/><b className="text-sm">Import a video to start</b><p className="mt-1 text-xs text-white/45">Trim, add movable captions and export a Reel.</p></div></div>}
      </div>
      <div className="flex w-full max-w-2xl items-center justify-center gap-2"><button onClick={togglePlay} disabled={!duration||exporting} className="grid h-10 w-10 place-items-center rounded-full bg-cyan-300 text-slate-950 disabled:opacity-30">{playing?<Pause size={18}/>:<Play size={18}/>}</button><span className="min-w-24 text-center text-xs tabular-nums text-white/65">{fmt(playhead)} / {fmt(duration)}</span><button onClick={()=>setMuted(v=>!v)} disabled={!duration} className="rounded-lg border border-white/10 p-2 disabled:opacity-30">{muted?<VolumeX size={16}/>:<Volume2 size={16}/>}</button><input aria-label="Video volume" type="range" min="0" max="1" step=".01" value={volume} onChange={e=>setVolume(Number(e.target.value))} className="w-24 accent-cyan-300"/></div>
    </section>
    <section className="shrink-0 border-t border-white/10 bg-[#101522] p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-1 text-xs font-bold text-white/70"><Scissors size={14}/> TRIM · {fmt(start)} — {fmt(end)}</div><div className="flex gap-1">{ratios.map(r=><button key={r} onClick={()=>setRatio(r)} className={"rounded-md px-2 py-1 text-[10px] font-bold "+(ratio===r?"bg-cyan-300 text-slate-950":"bg-white/5 text-white/60")}>{r}</button>)}</div></div>
      <div className="grid grid-cols-[42px_1fr_42px] items-center gap-2 text-[10px] text-white/55"><span>START</span><input aria-label="Trim start" type="range" min="0" max={Math.max(0,duration)} step=".05" value={start} disabled={!duration||exporting} onChange={e=>onStartChange(Number(e.target.value))} className="w-full accent-cyan-300"/><span className="text-right tabular-nums">{fmt(start)}</span></div>
      <div className="mt-1 grid grid-cols-[42px_1fr_42px] items-center gap-2 text-[10px] text-white/55"><span>END</span><input aria-label="Trim end" type="range" min="0" max={duration||1} step=".05" value={end} disabled={!duration||exporting} onChange={e=>onEndChange(Number(e.target.value))} className="w-full accent-cyan-300"/><span className="text-right tabular-nums">{fmt(end)}</span></div>
      <div className="mt-2 flex items-center gap-2"><input aria-label="Scrub timeline" type="range" min={start} max={Math.max(start+.01,end)} step=".03" value={Math.max(start,Math.min(end,playhead))} disabled={!duration||exporting} onChange={e=>seek(Number(e.target.value))} className="w-full accent-cyan-300"/><button onClick={()=>seek(start)} disabled={!duration} className="rounded-md bg-white/5 px-2 py-1 text-[10px]">Reset</button></div>
      <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-2"><input value={caption} onChange={e=>setCaption(e.target.value)} placeholder="Add caption overlay…" className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none focus:border-cyan-300/50"/><input aria-label="Caption color" type="color" value={captionColor} onChange={e=>setCaptionColor(e.target.value)} className="h-9 w-10 rounded border-0 bg-transparent"/><button onClick={()=>setBold(v=>!v)} className={"rounded-lg border px-3 text-xs font-black "+(bold?"border-cyan-300/40 text-cyan-200":"border-white/10 text-white/60")}>B</button></div>
      <div className="mt-2 flex items-center gap-2"><span className="w-16 text-[10px] text-white/50">Text size</span><input type="range" min="14" max="48" value={fontSize} onChange={e=>setFontSize(Number(e.target.value))} className="flex-1 accent-cyan-300"/><span className="w-7 text-right text-[10px]">{fontSize}</span></div>
      <div className="mt-3 flex items-center justify-between gap-2"><span className="min-w-0 truncate text-[10px] text-white/40">{exporting?"Rendering "+Math.round(exportPct)+"%":notice}</span><button onClick={()=>void beginExport()} disabled={!duration||exporting} className="flex shrink-0 items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-40"><Download size={15}/>{exporting?"Exporting…":"Export Reel"}</button></div>
      {exporting&&<div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-cyan-300 transition-all" style={{width:exportPct+"%"}}/></div>}
      <canvas ref={canvasRef} className="hidden"/>
    </section>
  </main>;
}
