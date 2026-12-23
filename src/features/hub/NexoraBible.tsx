import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bookmark, ChevronDown, Download, Pause, Play, Search, Send } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

const CATALOG = {
  Popular: { chapters: 1, refs: ["John 3:16", "John 14:6", "Psalms 23:1", "Psalms 46:1", "Proverbs 3:5", "Proverbs 3:6", "Revelation 21:4"] },
  John: { chapters: 21, code: "JHN" },
  Psalms: { chapters: 150, code: "PSA" },
  Proverbs: { chapters: 31, code: "PRO" },
  Revelation: { chapters: 22, code: "REV" },
} as const;
type Book = Exclude<keyof typeof CATALOG, "Popular">;
type VerseRow = { n: number; chapter: number; kjv: string; web: string; book: Book };
const BIBLE_CACHE_PREFIX = "nx_bib_v3_";
async function cachedJson<T>(key: string, url: string): Promise<T> {
  const cached = localStorage.getItem(key);
  if (cached) {
    try { return JSON.parse(cached) as T; } catch { localStorage.removeItem(key); }
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Scripture request failed (${response.status})`);
  const data = await response.json() as T;
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* Storage may be full; the fetched chapter remains usable. */ }
  return data;
}
async function loadChapter(version: "kjv" | "web", book: Book, chapter: number) {
  const key = `${BIBLE_CACHE_PREFIX}${version}_${book}_${chapter}`;
  const url = `https://bible-api.com/data/${version}/${CATALOG[book].code}/${chapter}`;
  const data = await cachedJson<{ verses?: Array<{ verse: number; text: string }> }>(key, url);
  return (data.verses ?? []).map((verse) => ({ n: verse.verse, text: verse.text.trim() }));
}
async function loadPopular(version: "kjv" | "web", ref: string) {
  const key = `${BIBLE_CACHE_PREFIX}${version}_ref_${ref}`;
  const data = await cachedJson<{ text?: string }>(key, `https://bible-api.com/${encodeURIComponent(ref.replace(/^Psalms\s/, "Psalm "))}?translation=${version}`);
  return (data.text ?? "").trim();
}
type Highlight = "cyan" | "amber" | "violet";
type Theme = "cyan" | "emerald" | "solar" | "obsidian";
type BibleState = { highlights: Record<string, Highlight>; vault: string[]; notes: Record<string, string>; theme: Theme; streak: number; lastRead: string };
const STORAGE_KEY = "nexora.bible.v2";
const palettes: Record<Theme, { cyan: string; violet: string; amber: string }> = {
  cyan: { cyan: "#22d3ee", violet: "#8b5cf6", amber: "#f59e0b" },
  emerald: { cyan: "#10b981", violet: "#06b6d4", amber: "#34d399" },
  solar: { cyan: "#f59e0b", violet: "#ec4899", amber: "#fbbf24" },
  obsidian: { cyan: "#cbd5e1", violet: "#64748b", amber: "#94a3b8" },
};
const defaults: BibleState = { highlights: {}, vault: [], notes: {}, theme: "cyan", streak: 0, lastRead: "" };
function readState(): BibleState {
  if (typeof window === "undefined") return defaults;
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<BibleState> | null;
    return { ...defaults, ...value, highlights: value?.highlights ?? {}, vault: Array.isArray(value?.vault) ? value.vault.filter((x): x is string => typeof x === "string") : [], notes: value?.notes ?? {}, theme: value?.theme && value.theme in palettes ? value.theme : "cyan" };
  } catch { return defaults; }
}
const dayKey = () => new Date().toLocaleDateString("en-CA");
function recordReading(current: BibleState): BibleState {
  const today = dayKey();
  if (current.lastRead === today) return current;
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const prior = yesterday.toLocaleDateString("en-CA");
  return { ...current, lastRead: today, streak: current.lastRead === prior ? current.streak + 1 : 1 };
}
const crossRefs: Record<string, string[]> = {
  "John:1:1": ["Genesis 1:1", "John 1:14", "1 John 1:1"],
  "John:1:4": ["John 5:26", "John 6:63", "1 John 5:11"],
  "John:1:5": ["John 3:19", "John 8:12", "1 John 2:8"],
  "Psalms:23:1": ["Isaiah 40:11", "John 10:11", "1 Peter 2:25"],
  "Proverbs:3:5": ["Psalm 37:5", "Jeremiah 17:7", "Matthew 6:25"],
};
const themes: Theme[] = ["cyan", "emerald", "solar", "obsidian"];
const speeds = [0.75, 1, 1.5, 2];

export function NexoraBible({ syncState = "device" }: { syncState?: string }) {
  const [book, setBook] = useState<Book>("John");
  const [chapter, setChapter] = useState(1);
  const [popular, setPopular] = useState(false);
  const [loadedRows, setLoadedRows] = useState<VerseRow[]>([]);
  const [bibStatus, setBibStatus] = useState("Choose a chapter to begin");
  const [query, setQuery] = useState("");
  const [onlyVault, setOnlyVault] = useState(false);
  const [parallel, setParallel] = useState(true);
  const [focus, setFocus] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [state, setState] = useState<BibleState>(readState);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sleepTimer, setSleepTimer] = useState(false);
  const [progress, setProgress] = useState(0);
  const [offlineProgress, setOfflineProgress] = useState(0);
  const [downloadingOffline, setDownloadingOffline] = useState(false);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }, [state]);
  useEffect(() => {
    const palette = palettes[state.theme];
    const root = document.documentElement;
    root.style.setProperty("--bible-cyan", palette.cyan);
    root.style.setProperty("--bible-violet", palette.violet);
    root.style.setProperty("--bible-amber", palette.amber);
  }, [state.theme]);
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);

  useEffect(() => {
    let active = true;
    setBibStatus("Loading KJV" + (parallel ? " + WEB" : "") + "…");
    setLoadedRows([]);
    const run = async () => {
      try {
        let next: VerseRow[];
        if (popular) {
          const refs = CATALOG.Popular.refs;
          const pairs = await Promise.all(refs.map(async (ref) => {
            const [kjv, web] = await Promise.all([loadPopular("kjv", ref), parallel ? loadPopular("web", ref) : Promise.resolve("")]);
            const match = /^(John|Psalms|Proverbs|Revelation)\s+(\d+):(\d+)/.exec(ref);
            return { book: (match?.[1] ?? "John") as Book, chapter: Number(match?.[2] ?? 1), n: Number(match?.[3] ?? 1), kjv, web };
          }));
          next = pairs;
        } else {
          const [kjv, web] = await Promise.all([loadChapter("kjv", book, chapter), parallel ? loadChapter("web", book, chapter) : Promise.resolve([])]);
          const webByVerse = new Map(web.map((verse) => [verse.n, verse.text]));
          next = kjv.map((verse) => ({ book, chapter, n: verse.n, kjv: verse.text, web: webByVerse.get(verse.n) ?? "" }));
        }
        if (active) { setLoadedRows(next); setBibStatus(`${popular ? "Most Liked" : `${book} ${chapter}`} · ${parallel ? "KJV + WEB" : "KJV"}`); }
      } catch {
        if (active) setBibStatus("Offline or rate-limited. Previously cached chapters remain available.");
      }
    };
    void run();
    return () => { active = false; };
  }, [book, chapter, parallel, popular]);

  const rows = useMemo(() => loadedRows.filter((verse) => {
    const key = `${verse.book}:${verse.chapter}:${verse.n}`;
    return (!onlyVault || state.vault.includes(key)) && (!query.trim() || `${key} ${verse.kjv} ${verse.web}`.toLowerCase().includes(query.trim().toLowerCase()));
  }), [loadedRows, onlyVault, query, state.vault]);

  const markRead = () => setState((current) => recordReading(current));
  const setHighlight = (key: string, color: Highlight) => setState((current) => {
    const highlights = { ...current.highlights };
    if (highlights[key] === color) delete highlights[key]; else highlights[key] = color;
    return recordReading({ ...current, highlights });
  });
  const toggleVault = (key: string) => setState((current) => ({ ...current, vault: current.vault.includes(key) ? current.vault.filter((item) => item !== key) : [...current.vault, key] }));
  const updateNote = (key: string, note: string) => setState((current) => ({ ...current, notes: { ...current.notes, [key]: note } }));
  const cycleTheme = () => setState((current) => ({ ...current, theme: themes[(themes.indexOf(current.theme) + 1) % themes.length] }));
  const speak = () => {
    if (!("speechSynthesis" in window)) { toast.error("Audio reading is not supported on this device."); return; }
    if (playing) { window.speechSynthesis.cancel(); setPlaying(false); return; }
    if (!rows.length) return;
    const utterance = new SpeechSynthesisUtterance(rows.map((verse) => `${verse.book} chapter ${verse.chapter} verse ${verse.n}. ${verse.kjv}`).join(" "));
    utterance.rate = speed;
    utterance.onend = () => { setPlaying(false); setProgress(100); };
    utterance.onerror = () => setPlaying(false);
    utterance.onboundary = (event) => { if (utterance.text.length) setProgress(Math.min(99, Math.round((event.charIndex / utterance.text.length) * 100))); };
    setProgress(0); setPlaying(true); markRead(); window.speechSynthesis.speak(utterance);
  };
  const cycleSpeed = () => setSpeed((current) => speeds[(speeds.indexOf(current) + 1) % speeds.length]);
  const downloadBookOffline = async () => {
    if (popular || downloadingOffline) return;
    setDownloadingOffline(true);
    setOfflineProgress(0);
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    try {
      const total = CATALOG[book].chapters;
      for (let index = 1; index <= total; index += 1) {
        await loadChapter("kjv", book, index);
        await pause(2200);
        await loadChapter("web", book, index);
        setOfflineProgress(Math.round((index / total) * 100));
        if (index < total) await pause(2200);
      }
      toast.success(`${book} saved for offline reading.`);
    } catch {
      toast.error("Offline download paused. Check your connection and try again.");
    } finally {
      setDownloadingOffline(false);
    }
  };
  const toggleSleepTimer = () => {
    if (sleepTimer) { setSleepTimer(false); toast.info("Sleep timer cancelled."); return; }
    setSleepTimer(true);
    window.setTimeout(() => {
      window.speechSynthesis?.cancel();
      setPlaying(false);
      setSleepTimer(false);
      toast.info("15-minute sleep timer finished.");
    }, 15 * 60 * 1000);
    toast.success("Sleep timer set for 15 minutes.");
  };
  const sendToForge = async (reference: string, text: string) => {
    try { await navigator.clipboard.writeText(`${reference} — ${text}`); toast.success(`${reference} copied for Creator Forge`); }
    catch { toast.error("Clipboard access is unavailable."); }
  };

  return (
    <section data-testid="nexora-bible" data-theme={state.theme} className="nx-bible-reader relative flex h-[calc(100dvh-var(--app-header-h,0px))] min-h-[360px] w-full min-w-0 flex-col overflow-hidden rounded-none border-0 bg-[#060711] text-slate-100 shadow-none" style={{ backgroundImage: "radial-gradient(circle at 12% 4%, color-mix(in srgb, var(--bible-violet, #8b5cf6) 20%, transparent), transparent 42%), radial-gradient(circle at 88% 8%, color-mix(in srgb, var(--bible-cyan, #22d3ee) 16%, transparent), transparent 40%)" }}>
      <div aria-hidden="true" className="pointer-events-none absolute left-2 top-2 h-4 w-4 border-l border-t border-[var(--bible-cyan)]/60" />
      <div aria-hidden="true" className="pointer-events-none absolute right-2 top-2 h-4 w-4 border-r border-t border-[var(--bible-cyan)]/60" />
      <header data-testid="bible-compact-header" className="relative z-30 flex min-w-0 shrink-0 items-center gap-2 border-b border-white/10 bg-[rgba(7,11,24,0.98)] px-2 py-1.5">
        <Link to="/hub" search={{}} aria-label="Back to Mini-App Store" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.045] text-slate-300"><ArrowLeft className="h-4 w-4" /></Link>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[var(--bible-violet)] to-[var(--bible-cyan)] text-xs font-black text-slate-950">N</span>
        <div className="min-w-0 flex-1"><p className="truncate whitespace-nowrap text-[12px] font-black">NEXORA · Sanctuary</p><p className="truncate whitespace-nowrap text-[9px] text-slate-400">{popular ? "Most Liked" : book} · KJV{parallel ? " + WEB" : ""} · {state.streak}/7 day streak</p></div>
        <span aria-label={syncState === "synced" ? "Cloud synced" : syncState === "error" ? "Cloud sync issue" : syncState === "syncing" ? "Cloud syncing" : "Device storage"} title={syncState} className={`h-2 w-2 shrink-0 rounded-full ${syncState === "synced" ? "bg-emerald-400" : syncState === "error" ? "bg-rose-400" : syncState === "syncing" ? "animate-pulse bg-amber-300" : "bg-slate-500"}`} />
        <label className="relative shrink-0"><span className="sr-only">Choose Bible book</span><select value={popular ? "Popular" : book} onChange={(event) => { const value = event.target.value; if (value === "Popular") { setPopular(true); } else { setPopular(false); setBook(value as Book); setChapter(1); } }} className="max-w-[88px] appearance-none rounded-full border border-[var(--bible-cyan)]/40 bg-slate-950/80 py-1.5 pl-2 pr-5 text-[10px] font-bold text-[var(--bible-cyan)]"><option value="John">John</option><option value="Psalms">Psalms</option><option value="Proverbs">Proverbs</option><option value="Revelation">Revelation</option><option value="Popular">Most Liked</option></select><ChevronDown className="pointer-events-none absolute right-1 top-2 h-3 w-3 text-[var(--bible-cyan)]" /></label>
        {!popular && <label className="relative shrink-0"><span className="sr-only">Choose chapter</span><select aria-label="Choose chapter" value={chapter} onChange={(event) => setChapter(Number(event.target.value))} className="max-w-[58px] appearance-none rounded-full border border-white/10 bg-slate-950/80 py-1.5 pl-2 pr-5 text-[10px] font-bold text-slate-200">{Array.from({ length: CATALOG[book].chapters }, (_, index) => <option key={index + 1} value={index + 1}>Ch {index + 1}</option>)}</select><ChevronDown className="pointer-events-none absolute right-1 top-2 h-3 w-3 text-slate-400" /></label>}
      </header>

      <div data-testid="bible-filter-toolbar" className="relative z-20 flex shrink-0 items-center gap-1.5 border-b border-white/10 bg-[rgba(7,11,24,0.96)] px-2 pt-1.5 pb-2">
        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5"><Search className="h-3.5 w-3.5 shrink-0 text-[var(--bible-cyan)]" /><input aria-label="Search verses" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search verses..." className="w-full min-w-0 bg-transparent py-1.5 text-[10px] outline-none placeholder:text-slate-500" /></label>
        <span aria-live="polite" className="sr-only">{bibStatus}</span>
        <button type="button" aria-label={parallel ? "Single translation" : "Parallel translations"} aria-pressed={parallel} onClick={() => setParallel((value) => !value)} className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-1.5 text-[9px] font-bold text-slate-300">KJV|WEB</button>
        <button type="button" aria-label={focus ? "Study mode" : "Clean reading mode"} aria-pressed={focus} onClick={() => { setFocus((value) => !value); markRead(); }} className="shrink-0 rounded-full border border-[var(--bible-cyan)]/40 bg-[var(--bible-cyan)]/10 px-2 py-1.5 text-[9px] font-bold text-[var(--bible-cyan)]"><span className="mr-1">◌</span>{focus ? "Clean" : "Focus"} <span className="ml-1 text-emerald-300">{state.streak}/7</span></button>
        <button type="button" aria-pressed={onlyVault} onClick={() => setOnlyVault((value) => !value)} className={`shrink-0 rounded-full border px-2 py-1.5 text-[9px] font-bold ${onlyVault ? "border-amber-300/50 bg-amber-300/10 text-amber-200" : "border-white/10 bg-white/5 text-slate-300"}`}><Bookmark className="inline h-3 w-3" /></button>
        <button type="button" onClick={cycleTheme} aria-label="Change reading theme" className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-1.5 text-[9px] font-bold text-slate-300">◐</button>
      </div>

      <main data-testid="bible-verse-list" className="relative z-0 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 py-2 pb-[calc(var(--app-dock-h,72px)+env(safe-area-inset-bottom,0px)+16px)] [scroll-padding-bottom:calc(var(--app-dock-h,72px)+env(safe-area-inset-bottom,0px)+16px)] [scrollbar-width:thin]">
        <div className="sticky top-0 z-10 -mx-0.5 rounded-lg border border-white/10 bg-slate-950/90 px-2 py-1 text-[9px] text-slate-400">{bibStatus}</div>
        {rows.length ? rows.map((verse) => {
          const key = `${verse.book}:${verse.chapter}:${verse.n}`, highlight = state.highlights[key], saved = state.vault.includes(key), isExpanded = expanded === key;
          return <article key={key} data-bible-verse className={`rounded-xl border border-white/10 bg-[#0d1226]/90 p-2.5 shadow-lg ${highlight === "cyan" ? "border-l-[3px] border-l-[var(--bible-cyan)] bg-cyan-400/[0.07]" : highlight === "amber" ? "border-l-[3px] border-l-[var(--bible-amber)] bg-amber-400/[0.07]" : highlight === "violet" ? "border-l-[3px] border-l-[var(--bible-violet)] bg-violet-400/[0.09]" : ""}`}>
            <div className="flex items-center justify-between gap-2 text-[10px] font-black text-[var(--bible-cyan)]"><button type="button" aria-label={`Show cross references for ${verse.book} ${verse.chapter}:${verse.n}`} aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : key)}>{verse.book} {verse.chapter}:{verse.n} <span className="ml-1 text-slate-500">⌄</span></button>{saved && <span className="text-amber-300">★ VAULT</span>}</div>
            <div className={`mt-2 grid gap-2 ${parallel ? "grid-cols-1 min-[430px]:grid-cols-2" : "grid-cols-1"}`}>
              <div className="min-w-0 text-[12px] leading-relaxed text-slate-100"><span className="mb-0.5 block text-[8px] font-black tracking-widest text-slate-500">KJV</span>{verse.kjv}</div>
              {parallel && <div className="min-w-0 border-t border-white/10 pt-2 text-[12px] leading-relaxed text-slate-300 min-[430px]:border-l min-[430px]:border-t-0 min-[430px]:border-white/10 min-[430px]:pl-2 min-[430px]:pt-0"><span className="mb-0.5 block text-[8px] font-black tracking-widest text-slate-500">WEB</span>{verse.web}</div>}
            </div>
            {isExpanded && <div className="mt-2 space-y-2 rounded-lg border border-[var(--bible-cyan)]/20 bg-slate-950/70 p-2">
              <p className="text-[9px] font-black uppercase tracking-wider text-[var(--bible-cyan)]">Parallel references</p>
              <div className="flex flex-wrap gap-1">{(crossRefs[key] ?? ["Open a study Bible for additional references"]).map((ref) => <span key={ref} className="rounded-full border border-white/10 px-2 py-1 text-[9px] text-slate-300">{ref}</span>)}</div>
              <label className="block text-[9px] font-bold text-slate-400">Personal margin note<textarea aria-label={`Margin note for ${verse.book} ${verse.chapter}:${verse.n}`} value={state.notes[key] ?? ""} onChange={(event) => updateNote(key, event.target.value)} placeholder="Write a note for this verse..." rows={2} className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-white/[0.04] p-2 text-[11px] font-normal text-slate-100 outline-none focus:border-[var(--bible-cyan)]/50" /></label>
            </div>}
            {!focus && <div className="mt-2 flex min-w-0 items-center gap-1.5">
              {(["cyan", "amber", "violet"] as const).map((color) => <button key={color} type="button" aria-label={`Highlight ${verse.book} ${verse.n} ${color}`} aria-pressed={highlight === color} onClick={() => setHighlight(key, color)} className={`h-3.5 w-3.5 shrink-0 rounded-full border border-white/30 ${color === "cyan" ? "bg-[var(--bible-cyan)]" : color === "amber" ? "bg-[var(--bible-amber)]" : "bg-[var(--bible-violet)]"}`} />)}
              <span className="flex-1" />
              <button type="button" onClick={() => toggleVault(key)} aria-label={saved ? `Remove ${verse.book} ${verse.n} from Vault` : `Save ${verse.book} ${verse.n} to Vault`} className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[9px] font-bold text-slate-300">{saved ? "★ Vault" : "☆ Vault"}</button>
              <button type="button" onClick={() => void sendToForge(`${verse.book} ${verse.chapter}:${verse.n}`, verse.kjv)} className="shrink-0 rounded-full border border-[var(--bible-cyan)]/30 bg-[var(--bible-cyan)]/10 px-2 py-1 text-[9px] font-bold text-[var(--bible-cyan)]"><Send className="mr-0.5 inline h-2.5 w-2.5" />Forge ↗</button>
            </div>}
          </article>;
        }) : <div className="rounded-xl border border-dashed border-white/15 p-7 text-center text-xs text-slate-400">No verses matched your search.</div>}
      </main>

      <footer data-testid="bible-audio-dock" className="relative z-10 flex shrink-0 items-center gap-2 border-t border-white/10 bg-slate-950/95 px-2.5 py-2">
        <button type="button" onClick={speak} aria-label={playing ? "Pause Bible audio" : "Play Bible audio"} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[var(--bible-violet)] to-[var(--bible-cyan)] text-slate-950">{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}</button>
        <div className="min-w-0 flex-1"><p className="truncate text-[9px] font-bold">Audio · {playing ? `Reading ${book}` : "Ready"}</p><div className="mt-1 flex h-2 items-center gap-[2px] overflow-hidden">{Array.from({ length: 32 }, (_, i) => <span key={i} className="w-[2px] shrink-0 rounded-full bg-[var(--bible-cyan)]/70" style={{ height: `${3 + ((i * 7) % 8)}px`, opacity: playing ? 1 : 0.45 }} />)}</div><div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-gradient-to-r from-[var(--bible-violet)] to-[var(--bible-cyan)]" style={{ width: `${progress}%` }} /></div></div>
        <button type="button" aria-label="Audio speed" onClick={cycleSpeed} className="shrink-0 rounded-full border border-white/10 px-2 py-1 text-[9px] font-bold text-slate-300">{speed}×</button>
        <button type="button" aria-label="15 minute sleep timer" aria-pressed={sleepTimer} onClick={toggleSleepTimer} className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold ${sleepTimer ? "border-amber-300/50 text-amber-200" : "border-white/10 text-slate-400"}`}>15m</button>
        <button type="button" onClick={() => void downloadBookOffline()} disabled={popular || downloadingOffline} aria-label={downloadingOffline ? `Downloading ${book} for offline reading` : `Download ${book} for offline reading`} title={downloadingOffline ? `Offline download ${offlineProgress}%` : `Download ${book} offline`} className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--bible-cyan)]/30 bg-[var(--bible-cyan)]/10 px-2 py-1 text-[9px] font-bold text-[var(--bible-cyan)] disabled:opacity-40"><Download className="h-3 w-3" />{downloadingOffline ? `${offlineProgress}%` : "Offline"}</button>
      </footer>
    </section>
  );
}
