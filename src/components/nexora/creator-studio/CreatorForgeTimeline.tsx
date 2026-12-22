import { useEffect, useMemo, useState } from "react";
import { AudioLines, Captions, Film, Layers3, MoveLeft, MoveRight, Play, Sparkles } from "lucide-react";

type Props = {
  files: Blob[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onMove: (index: number, delta: number) => void;
};

const MIN_CLIP_SECONDS = 3;

export function CreatorForgeTimeline({ files, activeIndex, onSelect, onMove }: Props) {
  const [durations, setDurations] = useState<Record<number, number>>({});
  const [playhead, setPlayhead] = useState(0);
  const [timelineScale, setTimelineScale] = useState(1);
  const urls = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);
  useEffect(() => setPlayhead(0), [activeIndex, files.length]);

  const clipDurations = files.map((file, index) => file.type.startsWith("video/")
    ? Math.max(MIN_CLIP_SECONDS, durations[index] || 5)
    : 5);
  const totalDuration = Math.max(5, clipDurations.reduce((sum, duration) => sum + duration, 0));
  const selectedStart = clipDurations.slice(0, activeIndex).reduce((sum, duration) => sum + duration, 0);
  const selectedDuration = clipDurations[activeIndex] ?? 5;
  const activeTime = Math.min(totalDuration, selectedStart + playhead * selectedDuration);
  const timeLabel = (seconds: number) => {
    const whole = Math.max(0, Math.floor(seconds));
    return String(Math.floor(whole / 60)).padStart(2, "0") + ":" + String(whole % 60).padStart(2, "0");
  };

  return (
    <section data-testid="creator-forge-multitrack-timeline" aria-label="Creator Forge editing timeline" className="rounded-xl border border-cyan-300/25 bg-[#080d1c] p-2 text-white">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-cyan-300/10 text-cyan-200"><Film className="h-4 w-4"/></span><div><h3 className="text-[11px] font-black tracking-wide">MULTI-TRACK TIMELINE</h3><p className="text-[8px] text-slate-400">{files.length} clips · {timeLabel(totalDuration)} total</p></div></div>
        <label className="flex items-center gap-1 text-[8px] text-slate-400">Scale <input aria-label="Timeline zoom" type="range" min="0.7" max="1.8" step="0.1" value={timelineScale} onChange={(event) => setTimelineScale(Number(event.target.value))} className="w-16 accent-cyan-300"/><b className="text-cyan-200">{timelineScale.toFixed(1)}×</b></label>
      </header>
      <div className="mb-1 flex items-center justify-between pl-[74px] pr-1 text-[8px] font-mono text-slate-500"><span>00:00</span><span>{timeLabel(totalDuration / 2)}</span><span>{timeLabel(totalDuration)}</span></div>
      <div className="overflow-x-auto rounded-lg border border-white/10" style={{ WebkitOverflowScrolling: "touch" }}>
        <div className="min-w-[460px]" style={{ width: Math.max(100, timelineScale * 100) + "%" }}>
          <div className="grid grid-cols-[70px_minmax(0,1fr)] border-b border-white/10">
            <div className="flex items-center gap-1 border-r border-white/10 bg-white/[.025] px-2 text-[8px] font-bold text-cyan-100"><Film className="h-3 w-3"/> VIDEO</div>
            <div className="relative flex min-h-[48px] items-center gap-1 overflow-hidden bg-black/20 p-1">
              {files.map((file, index) => {
                const width = Math.max(72, clipDurations[index] / totalDuration * 100 * timelineScale);
                return <button key={index} type="button" onClick={() => onSelect(index)} onLoadedMetadata={undefined} aria-pressed={activeIndex === index} title={"Select clip " + (index + 1)} className={"relative h-10 shrink-0 overflow-hidden rounded-md border text-left " + (activeIndex === index ? "border-cyan-300 ring-1 ring-cyan-300/50" : "border-white/10")} style={{ width: width + "px", background: file.type.startsWith("video/") ? "linear-gradient(120deg,#35215d,#123b56)" : "linear-gradient(120deg,#18334b,#26314e)" }}>
                  {file.type.startsWith("video/") ? <video src={urls[index]} muted playsInline preload="metadata" onLoadedMetadata={(event) => setDurations((current) => ({ ...current, [index]: event.currentTarget.duration || 5 }))} className="absolute inset-0 h-full w-full object-cover opacity-55"/> : <img src={urls[index]} alt="" className="absolute inset-0 h-full w-full object-cover opacity-55"/>}
                  <span className="relative z-10 block truncate px-1.5 pt-1 text-[8px] font-black">{String(index + 1).padStart(2, "0")} · {file.type.startsWith("video/") ? "VIDEO" : "IMAGE"}</span>
                  <span className="relative z-10 block px-1.5 text-[7px] text-white/75">{clipDurations[index].toFixed(1)}s</span>
                </button>;
              })}
              <span className="pointer-events-none absolute bottom-0 top-0 z-20 w-px bg-pink-300 shadow-[0_0_8px_#f9a8d4]" style={{ left: "calc(" + (activeTime / totalDuration * 100) + "%)" }}/>
            </div>
          </div>
          {[
            { label: "OVERLAY", icon: Layers3, hint: "Text · stickers · effects" },
            { label: "AUDIO", icon: AudioLines, hint: "Music · voiceover · original sound" },
            { label: "CAPTIONS", icon: Captions, hint: "Auto captions · subtitles" },
            { label: "EFFECTS", icon: Sparkles, hint: "Filters · transitions" },
          ].map((track) => <div key={track.label} className="grid grid-cols-[70px_minmax(0,1fr)] border-t border-white/[.07]">
            <div className="flex items-center gap-1 border-r border-white/10 bg-white/[.025] px-2 text-[7px] font-bold text-slate-300"><track.icon className="h-3 w-3 text-violet-200"/>{track.label}</div>
            <div className="flex h-8 items-center px-1"><div className="flex h-5 w-full items-center rounded border border-dashed border-white/10 bg-white/[.025] px-2 text-[7px] text-slate-500">{track.hint} · select a clip and use the editor tools</div></div>
          </div>)}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="shrink-0 text-[8px] font-bold text-pink-200"><Play className="mr-1 inline h-3 w-3"/>{timeLabel(activeTime)}</span>
        <input aria-label="Timeline playhead" type="range" min="0" max="1" step="0.001" value={playhead} onChange={(event) => setPlayhead(Number(event.target.value))} className="min-w-0 flex-1 accent-pink-300"/>
        <span className="shrink-0 text-[8px] text-slate-500">{timeLabel(totalDuration)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[8px] text-cyan-100">Selected clip {activeIndex + 1} of {files.length}</span>
        <div className="flex shrink-0 gap-1">
          <button type="button" aria-label="Move selected clip left" disabled={activeIndex === 0} onClick={() => onMove(activeIndex, -1)} className="rounded-md border border-white/15 p-1.5 text-slate-200 disabled:opacity-30"><MoveLeft className="h-3 w-3"/></button>
          <button type="button" aria-label="Move selected clip right" disabled={activeIndex === files.length - 1} onClick={() => onMove(activeIndex, 1)} className="rounded-md border border-white/15 p-1.5 text-slate-200 disabled:opacity-30"><MoveRight className="h-3 w-3"/></button>
        </div>
      </div>
    </section>
  );
}
