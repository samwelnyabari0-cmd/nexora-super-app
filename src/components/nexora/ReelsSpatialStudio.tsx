import { useEffect, useMemo, useState } from "react";
import { BarChart3, Camera, Copy, GitBranch, Info, Layers3, Link2, MessageSquareText, Plus, RotateCcw, ShieldCheck, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

type StudioTab = "inspect" | "playback" | "chapters" | "creator" | "trust" | "insights";
type Hotspot = { id: string; label: string; detail: string; at: number };
type Cut = { id: string; label: string; url: string };
type ReelInsight = { impressions: number; unique_reach: number; attributed_views: number; average_watch_seconds: number; completion_rate: number; replay_rate: number };
type RetentionBucket = { second: number; viewers: number; retention_percent: number };

function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

export function ReelsSpatialStudio({
  postId,
  caption,
  videoRef,
  originalUrl,
  isOwner,
  onOpenComments,
}: {
  postId: string;
  caption: string;
  videoRef: HTMLVideoElement | null;
  originalUrl: string;
  isOwner: boolean;
  onOpenComments: (timestamp?: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<StudioTab>("inspect");
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [cuts, setCuts] = useState<Cut[]>([]);
  const [activeCut, setActiveCut] = useState("main");
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [rate, setRate] = useState(1);
  const [sceneLabel, setSceneLabel] = useState("SCENE MODE");
  const [draftNote, setDraftNote] = useState("");
  const [fingerprint, setFingerprint] = useState("Camera original · creator declared");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [insight, setInsight] = useState<ReelInsight | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [retentionBuckets, setRetentionBuckets] = useState<RetentionBucket[]>([]);
  const [retentionStarts, setRetentionStarts] = useState(0);

  const key = useMemo(() => "nexora-reels-studio:" + postId, [postId]);

  useEffect(() => {
    let active = true;
    const localHotspots = readLocal<Hotspot[]>(key + ":hotspots", []);
    const localCuts = readLocal<Cut[]>(key + ":cuts", []);
    const localFingerprint = readLocal(key + ":fingerprint", "Camera original · creator declared");
    setHotspots(localHotspots);
    setCuts(localCuts);
    setFingerprint(localFingerprint);
    setActiveCut("main");
    setLoopA(null);
    setLoopB(null);

    void (supabase as any).from("reel_studio_metadata")
      .select("scene_markers,alternate_cuts,provenance_claim")
      .eq("post_id", postId)
      .maybeSingle()
      .then(({ data, error }: { data: any; error: any }) => {
        if (!active || error || !data) return;
        const nextHotspots = Array.isArray(data.scene_markers) ? data.scene_markers : [];
        const nextCuts = Array.isArray(data.alternate_cuts) ? data.alternate_cuts : [];
        const claims: Record<string, string> = {
          camera_original: "Camera original · creator declared",
          ai_assisted: "AI-assisted · creator declared",
          remixed: "Remixed / forked · creator declared",
          edited: "Edited · creator declared",
        };
        setHotspots(nextHotspots);
        setCuts(nextCuts);
        setFingerprint(claims[data.provenance_claim] ?? "Camera original · creator declared");
        localStorage.setItem(key + ":hotspots", JSON.stringify(nextHotspots));
        localStorage.setItem(key + ":cuts", JSON.stringify(nextCuts));
        localStorage.setItem(key + ":fingerprint", claims[data.provenance_claim] ?? "Camera original · creator declared");
      });
    return () => { active = false; };
  }, [key, postId]);

  useEffect(() => {
    if (!videoRef) return;
    const sync = () => {
      setCurrentTime(videoRef.currentTime || 0);
      setDuration(Number.isFinite(videoRef.duration) ? videoRef.duration : 0);
      if (loopA !== null && loopB !== null && loopB > loopA && videoRef.currentTime >= loopB) {
        videoRef.currentTime = loopA;
        void videoRef.play().catch(() => undefined);
      }
    };
    videoRef.addEventListener("timeupdate", sync);
    videoRef.addEventListener("loadedmetadata", sync);
    sync();
    return () => {
      videoRef.removeEventListener("timeupdate", sync);
      videoRef.removeEventListener("loadedmetadata", sync);
    };
  }, [videoRef, loopA, loopB]);

  useEffect(() => {
    if (videoRef) videoRef.playbackRate = rate;
  }, [videoRef, rate]);

  useEffect(() => {
    if (tab !== "insights" || !isOwner) return;
    let active = true;
    setInsightLoading(true);
    const toLocalDate = (date: Date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return year + "-" + month + "-" + day;
    };
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 29);
    void Promise.all([
      (supabase as any).rpc("get_creator_analytics_attribution", {
        p_start_date: toLocalDate(start),
        p_end_date: toLocalDate(end),
      }),
      (supabase as any).rpc("get_reel_retention_curve", {
        p_post_id: postId,
        p_days: 30,
      }),
    ]).then(([analyticsResult, retentionResult]: any[]) => {
      if (!active) return;
      if (analyticsResult.error) {
        toast.error("Could not load Reel insights.");
        setInsight(null);
      } else {
        const row = (analyticsResult.data?.content ?? []).find((item: any) => item.post_id === postId);
        setInsight(row ? {
          impressions: Number(row.impressions ?? 0),
          unique_reach: Number(row.unique_reach ?? 0),
          attributed_views: Number(row.attributed_views ?? 0),
          average_watch_seconds: Number(row.average_watch_seconds ?? 0),
          completion_rate: Number(row.completion_rate ?? 0),
          replay_rate: Number(row.replay_rate ?? 0),
        } : null);
      }
      if (retentionResult.error) {
        console.warn("Could not load Reel retention curve:", retentionResult.error.message);
        setRetentionBuckets([]);
        setRetentionStarts(0);
      } else {
        setRetentionBuckets(Array.isArray(retentionResult.data?.buckets) ? retentionResult.data.buckets : []);
        setRetentionStarts(Number(retentionResult.data?.started_sessions ?? 0));
      }
      setInsightLoading(false);
    });
    return () => { active = false; };
  }, [tab, isOwner, postId]);

  async function persistMetadata(
    nextHotspots: Hotspot[] = hotspots,
    nextCuts: Cut[] = cuts,
    nextFingerprint: string = fingerprint,
  ) {
    if (!isOwner) return;
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user?.id) return;
    const claimMap: Record<string, string> = {
      "Camera original · creator declared": "camera_original",
      "AI-assisted · creator declared": "ai_assisted",
      "Remixed / forked · creator declared": "remixed",
      "Edited · creator declared": "edited",
    };
    const { error } = await (supabase as any).from("reel_studio_metadata").upsert({
      post_id: postId,
      creator_id: authData.user.id,
      scene_markers: nextHotspots,
      alternate_cuts: nextCuts,
      provenance_claim: claimMap[nextFingerprint] ?? "camera_original",
      updated_at: new Date().toISOString(),
    }, { onConflict: "post_id" });
    if (error) {
      console.warn("Could not sync Reels studio metadata:", error.message);
      toast.error("Saved on this device; cloud sync failed.");
    }
  }

  function saveHotspots(next: Hotspot[]) {
    setHotspots(next);
    localStorage.setItem(key + ":hotspots", JSON.stringify(next));
    void persistMetadata(next, cuts, fingerprint);
  }

  function addHotspot() {
    if (!isOwner) return toast.message("Only the creator can add scene markers.");
    const label = window.prompt("Marker name (for example: Torque wrench)");
    if (!label?.trim()) return;
    const detail = window.prompt("What should viewers inspect?") || "Creator note";
    const next = [...hotspots, { id: crypto.randomUUID(), label: label.trim().slice(0, 48), detail: detail.slice(0, 240), at: videoRef?.currentTime ?? 0 }];
    saveHotspots(next);
    toast.success("Scene marker saved on this device.");
  }

  function addCut() {
    if (!isOwner) return toast.message("Only the creator can attach alternate cuts.");
    const label = window.prompt("Alternate cut name (Raw Take, Fix Applied, etc.)");
    if (!label?.trim()) return;
    const url = window.prompt("Paste a direct video URL for this alternate cut");
    if (!url?.trim()) return;
    try {
      const parsed = new URL(url.trim());
      if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("Invalid protocol");
      const next = [...cuts, { id: crypto.randomUUID(), label: label.trim().slice(0, 32), url: parsed.toString() }];
      setCuts(next);
      localStorage.setItem(key + ":cuts", JSON.stringify(next));
      void persistMetadata(hotspots, next, fingerprint);
      toast.success("Alternate cut saved.");
    } catch {
      toast.error("Enter a valid http or https video URL.");
    }
  }

  function switchCut(cut: Cut | null) {
    if (!videoRef) return;
    const url = cut?.url;
    const targetUrl = url || originalUrl;
    if (!targetUrl) return;
    videoRef.pause();
    videoRef.src = targetUrl;
    videoRef.load();
    videoRef.playbackRate = rate;
    setActiveCut(cut?.id ?? "main");
    void videoRef.play().catch(() => toast.message("Tap the video to start this cut."));
  }

  function captureFrame() {
    if (!videoRef || !videoRef.videoWidth) return toast.error("Wait until the video frame is ready.");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = videoRef.videoWidth;
      canvas.height = videoRef.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.drawImage(videoRef, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return toast.error("This source does not allow frame export.");
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "nexora-frame-" + Math.floor(videoRef.currentTime) + "s.png";
        anchor.click();
        URL.revokeObjectURL(url);
        toast.success("Frame exported as PNG.");
      }, "image/png");
    } catch {
      toast.error("Frame export is blocked by this video source. Try an uploaded NEXORA video.");
    }
  }

  function saveDraftNote() {
    if (!draftNote.trim()) return;
    const queue = readLocal<Array<{ postId: string; note: string; savedAt: string }>>("nexora-reels-offline-drafts", []);
    queue.unshift({ postId, note: draftNote.trim().slice(0, 500), savedAt: new Date().toISOString() });
    localStorage.setItem("nexora-reels-offline-drafts", JSON.stringify(queue.slice(0, 50)));
    setDraftNote("");
    toast.success("Draft note saved locally on this device.");
  }

  function setProvenance(value: string) {
    setFingerprint(value);
    localStorage.setItem(key + ":fingerprint", value);
    void persistMetadata(hotspots, cuts, value);
  }

  const tabs: { id: StudioTab; label: string; icon: typeof Info }[] = [
    { id: "inspect", label: "Inspect", icon: Info },
    { id: "playback", label: "Playback", icon: SlidersHorizontal },
    { id: "chapters", label: "Chapters", icon: MessageSquareText },
    { id: "creator", label: "Studio", icon: Layers3 },
    { id: "trust", label: "Trust", icon: ShieldCheck },
    { id: "insights", label: "Insights", icon: BarChart3 },
  ];

  return (
    <>
      <div className="absolute right-3 top-[calc(64px+env(safe-area-inset-top))] z-30 flex flex-col items-end gap-2">
        <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Open spatial reel inspector"
          className={`grid h-10 w-10 place-items-center rounded-full border bg-black/65 text-cyan-200 shadow-lg backdrop-blur-xl transition ${open ? "border-cyan-300/80" : "border-white/20"}`}>
          <span className="relative grid h-5 w-5 place-items-center"><span className="absolute inset-0 border border-current/70" /><span className="h-1.5 w-1.5 rounded-full bg-current" /></span>
        </button>
        <span className="rounded-full border border-cyan-300/25 bg-black/65 px-2 py-1 text-[8px] font-black tracking-[.16em] text-cyan-100">{sceneLabel}</span>
        {cuts.length > 0 && <div className="flex max-w-[180px] flex-wrap justify-end gap-1">
          <button type="button" onClick={() => switchCut(null)}
            className="rounded-full border border-white/20 bg-black/70 px-2 py-1 text-[9px] font-bold">Original</button>
          {cuts.map((cut) => <button key={cut.id} type="button" onClick={() => switchCut(cut)}
            className={`rounded-full border px-2 py-1 text-[9px] font-bold ${activeCut === cut.id ? "border-cyan-300/70 bg-cyan-400/20 text-cyan-100" : "border-white/20 bg-black/70"}`}>{cut.label}</button>)}
        </div>}
      </div>

      {open && <div className="absolute inset-x-2 bottom-3 z-[70] mx-auto flex max-h-[66%] max-w-[420px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#090d1b]/95 text-white shadow-2xl shadow-black/60 backdrop-blur-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
          <div><p className="text-[11px] font-black tracking-[.14em] text-cyan-200">NEXORA SPATIAL STUDIO</p><p className="text-[9px] text-slate-400">Context tools · {Math.floor(currentTime)}s / {Math.floor(duration)}s</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close inspector" className="grid h-8 w-8 place-items-center rounded-full bg-white/5"><X className="h-4 w-4" /></button>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 py-2">
          {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1.5 text-[9px] font-bold ${tab === id ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-100" : "border-white/10 bg-white/[.03] text-slate-400"}`}><Icon className="h-3 w-3" />{label}</button>)}
        </nav>
        <div className="min-h-0 space-y-3 overflow-y-auto p-3">
          {tab === "inspect" && <>
            <div className="flex items-center justify-between"><div><p className="text-xs font-bold">Interactive frame regions</p><p className="text-[10px] text-slate-400">Hidden scene markers at selected moments</p></div>{isOwner && <button type="button" onClick={addHotspot} className="flex items-center gap-1 rounded-full bg-cyan-500/15 px-2.5 py-1.5 text-[9px] font-bold text-cyan-100"><Plus className="h-3 w-3" /> Add marker</button>}</div>
            {hotspots.length ? hotspots.map((spot) => <button key={spot.id} type="button" onClick={() => { if (videoRef) videoRef.currentTime = spot.at; }}
              className="flex w-full items-start gap-2 rounded-xl border border-white/10 bg-white/[.04] p-2.5 text-left"><span className="rounded-lg bg-cyan-400/10 px-2 py-1 text-[9px] font-bold text-cyan-200">{Math.floor(spot.at)}s</span><span className="min-w-0 flex-1"><span className="block text-[11px] font-bold">{spot.label}</span><span className="block text-[10px] text-slate-400">{spot.detail}</span></span></button>) : <p className="rounded-xl border border-dashed border-white/15 p-3 text-[10px] text-slate-400">No scene markers have been added to this Reel yet.</p>}
            <div className="flex flex-wrap gap-2"><button type="button" onClick={captureFrame} className="flex items-center gap-1 rounded-full border border-white/15 px-3 py-2 text-[10px] font-bold"><Camera className="h-3 w-3" /> Freeze frame PNG</button><button type="button" onClick={() => { void navigator.clipboard?.writeText(caption).then(() => toast.success("Caption copied.")); }} className="flex items-center gap-1 rounded-full border border-white/15 px-3 py-2 text-[10px] font-bold"><Copy className="h-3 w-3" /> Copy context</button></div>
          </>}

          {tab === "playback" && <>
            <div><p className="mb-2 text-xs font-bold">Playback speed</p><div className="grid grid-cols-4 gap-1">{[0.5, 1, 1.5, 2].map((value) => <button key={value} type="button" onClick={() => setRate(value)} className={`rounded-lg border py-2 text-[10px] font-bold ${rate === value ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-100" : "border-white/10 bg-white/[.03]"}`}>{value}×</button>)}</div></div>
            <div><p className="mb-2 text-xs font-bold">A / B study loop</p><div className="flex gap-2"><button type="button" onClick={() => setLoopA(currentTime)} className="flex-1 rounded-lg border border-white/10 bg-white/[.04] p-2 text-[10px]">Set A · {loopA === null ? "—" : loopA.toFixed(1) + "s"}</button><button type="button" onClick={() => setLoopB(currentTime)} className="flex-1 rounded-lg border border-white/10 bg-white/[.04] p-2 text-[10px]">Set B · {loopB === null ? "—" : loopB.toFixed(1) + "s"}</button><button type="button" onClick={() => { setLoopA(null); setLoopB(null); }} className="rounded-lg border border-white/10 px-3"><RotateCcw className="h-3 w-3" /></button></div><p className="mt-1 text-[9px] text-slate-500">Loop repeats between A and B once both points are set.</p></div>
            <div className="rounded-xl border border-amber-300/15 bg-amber-300/[.05] p-2.5"><p className="text-[10px] font-bold text-amber-100">Audio stem balance</p><p className="mt-1 text-[9px] text-slate-400">Voice, ambient, and music controls require separately uploaded audio stems. This source is a single mixed track, so independent balancing is not available for it.</p></div>
          </>}

          {tab === "chapters" && <>
            <div><p className="text-xs font-bold">Timestamped discussion</p><p className="text-[10px] text-slate-400">Open comments with the current playback position attached.</p></div>
            <button type="button" onClick={() => onOpenComments(currentTime)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500/15 px-3 py-3 text-[10px] font-bold text-cyan-100"><MessageSquareText className="h-4 w-4" /> Comment at {Math.floor(currentTime / 60)}:{String(Math.floor(currentTime % 60)).padStart(2, "0")}</button>
            <div className="rounded-xl border border-white/10 p-3 text-[10px] text-slate-400">The timestamp is passed into the comments composer. Existing comments remain unchanged.</div>
          </>}

          {tab === "creator" && <>
            <div className="flex items-center justify-between"><div><p className="text-xs font-bold">Alternate cuts</p><p className="text-[10px] text-slate-400">Attach a direct video URL for a fork</p></div><button type="button" onClick={addCut} disabled={!isOwner} className="flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-1.5 text-[9px] font-bold text-violet-100 disabled:opacity-40"><GitBranch className="h-3 w-3" /> Add cut</button></div>
            <div className="rounded-xl border border-white/10 p-2.5"><p className="text-[10px] font-bold">Offline-first creator notes</p><textarea value={draftNote} onChange={(event) => setDraftNote(event.target.value)} placeholder="Metadata, shot notes, or publish checklist…" rows={2} className="mt-2 w-full resize-none rounded-lg border border-white/10 bg-black/30 p-2 text-[10px] outline-none focus:border-cyan-300/50" /><button type="button" onClick={saveDraftNote} className="mt-2 rounded-lg border border-white/15 px-3 py-2 text-[9px] font-bold">Save local draft note</button></div>
            <p className="text-[9px] text-slate-500">Scene markers, alternate cuts, and provenance labels sync to your NEXORA account when online. Draft notes remain local; resumable chunk uploads and cross-device draft recovery are not enabled by this panel.</p>
          </>}

          {tab === "insights" && <>
            <div><p className="text-xs font-bold">Creator intelligence · last 30 days</p><p className="text-[10px] text-slate-400">Aggregated from NEXORA's existing attributed views and watch signals.</p></div>
            {!isOwner ? <p className="rounded-xl border border-white/10 p-3 text-[10px] text-slate-400">Insights are visible only to the Reel owner.</p> : insightLoading ? <p className="p-3 text-[10px] text-slate-400">Loading creator metrics…</p> : insight ? <>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ["Impressions", insight.impressions.toLocaleString()],
                  ["Unique reach", insight.unique_reach.toLocaleString()],
                  ["Attributed views", insight.attributed_views.toLocaleString()],
                  ["Avg. watch", insight.average_watch_seconds.toFixed(1) + "s"],
                  ["Completion", insight.completion_rate.toFixed(1) + "%"],
                  ["Replay rate", insight.replay_rate.toFixed(1) + "%"],
                ].map(([label, value]) => <div key={label} className="rounded-xl border border-white/10 bg-white/[.03] p-3"><p className="text-[9px] text-slate-400">{label}</p><p className="mt-1 text-base font-black text-cyan-100">{value}</p></div>)}
              </div>
              <div className="mt-3 rounded-xl border border-white/10 p-3">
                <div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-bold">Audience retention · 5-second checkpoints</p><span className="text-[9px] text-slate-500">{retentionStarts} starts</span></div>
                {retentionBuckets.length ? <div className="space-y-1.5">
                  {retentionBuckets.slice(0, 12).map((bucket) => <div key={bucket.second} className="grid grid-cols-[38px_1fr_34px] items-center gap-2 text-[9px]">
                    <span className="text-slate-400">{Math.floor(bucket.second / 60)}:{String(bucket.second % 60).padStart(2, "0")}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-400" style={{ width: Math.max(0, Math.min(100, bucket.retention_percent)) + "%" }} /></div>
                    <span className="text-right text-cyan-100">{bucket.retention_percent}%</span>
                  </div>)}
                </div> : <p className="text-[9px] text-slate-500">Retention checkpoints will appear as viewers watch this Reel. Historical checkpoints are not backfilled.</p>}
                <p className="mt-2 text-[9px] text-slate-500">Counts unique playback sessions reaching each checkpoint. This shows audience drop-off, not individual viewer identities.</p>
              </div>
            </> : <p className="rounded-xl border border-dashed border-white/15 p-3 text-[10px] text-slate-400">No attributed insights are available for this Reel in the selected period.</p>}
          </>}

          {tab === "trust" && <>
            <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-300" /><div><p className="text-xs font-bold">Media provenance</p><p className="text-[9px] text-slate-400">Creator-declared source label · not cryptographic verification</p></div></div>
            <select value={fingerprint} onChange={(event) => setProvenance(event.target.value)} disabled={!isOwner} className="w-full rounded-xl border border-white/10 bg-black/30 p-2.5 text-[10px] text-white"><option>Camera original · creator declared</option><option>AI-assisted · creator declared</option><option>Remixed / forked · creator declared</option><option>Edited · creator declared</option></select>
            <div className="rounded-xl border border-white/10 p-2.5 text-[9px] text-slate-400">A verified fingerprint needs server-side hashing and a signed edit-history record. This label is informational and can be changed by the creator.</div>
            <button type="button" onClick={() => toast.message("Remix attribution graph will appear when a source-to-fork relationship is recorded.")} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[10px]"><Link2 className="h-3 w-3" /> Provenance / remix chain</button>
          </>}
        </div>
        <footer className="flex items-center justify-between border-t border-white/10 px-3 py-2 text-[9px] text-slate-500"><span className="flex items-center gap-1"><Sparkles className="h-3 w-3" /> Context tools stay tucked away</span><span>REELS STUDIO</span></footer>
      </div>}
    </>
  );
}
