import { useEffect, useMemo, useState } from "react";
import { Bookmark, ChevronDown, Pause, Play, Search, Send, Store } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

const SCRIPTURE = {
  John: [
    { n: 1, t: "In the beginning was the Word, and the Word was with God, and the Word was God.", web: "In the beginning was the Word, and the Word was with God, and the Word was God." },
    { n: 4, t: "In him was life; and the life was the light of men.", web: "In him was life, and the life was the light of men." },
    { n: 5, t: "And the light shineth in darkness; and the darkness comprehended it not.", web: "The light shines in the darkness, and the darkness hasn’t overcome it." },
  ],
  Psalms: [
    { n: 1, t: "The LORD is my shepherd; I shall not want.", web: "Yahweh is my shepherd; I shall lack nothing." },
    { n: 2, t: "He maketh me to lie down in green pastures: he leadeth me beside the still waters.", web: "He makes me lie down in green pastures. He leads me beside still waters." },
    { n: 3, t: "He restoreth my soul: he leadeth me in the paths of righteousness for his name's sake.", web: "He restores my soul. He guides me in the paths of righteousness for his name's sake." },
  ],
  Proverbs: [
    { n: 5, t: "Trust in the LORD with all thine heart; and lean not unto thine own understanding.", web: "Trust in Yahweh with all your heart, and don't lean on your own understanding." },
    { n: 6, t: "In all thy ways acknowledge him, and he shall direct thy paths.", web: "In all your ways acknowledge him, and he will make your paths straight." },
  ],
} as const;
type Book = keyof typeof SCRIPTURE;
type Highlight = "cyan" | "amber" | "violet";
type BibleState = { highlights: Record<string, Highlight>; vault: string[]; theme: number; streak: number; lastRead: string; notes: Record<string, string> };
const STORAGE_KEY = "nexora.bible.v2";
const themes = [
  { cyan: "#22d3ee", violet: "#8b5cf6", aura: "rgba(34,211,238,.12)" },
  { cyan: "#10b981", violet: "#06b6d4", aura: "rgba(16,185,129,.13)" },
  { cyan: "#f59e0b", violet: "#eab308", aura: "rgba(245,158,11,.12)" },
];
const defaults: BibleState = { highlights: {}, vault: [], theme: 0, streak: 0, lastRead: "", notes: {} };
const crossRefs: Record<string, { refs: string[]; root: string; note: string }> = {
  "John:1": { refs: ["Genesis 1:1", "1 John 1:1", "Revelation 19:13"], root: "Logos (λόγος) · word, message, expression", note: "John opens by echoing the creation account in Genesis." },
  "John:4": { refs: ["John 5:26", "John 8:12", "1 John 5:11"], root: "Zōē (ζωή) · life", note: "Life and light are recurring themes throughout John." },
  "John:5": { refs: ["John 3:19", "John 8:12", "1 John 2:8"], root: "Phōs (φῶς) · light", note: "The light imagery contrasts revelation with darkness." },
  "Psalms:1": { refs: ["John 10:11", "Isaiah 40:11", "Ezekiel 34:11"], root: "Rō‘eh · shepherd (Hebrew)", note: "A picture of guidance, care, and provision." },
  "Psalms:2": { refs: ["Ezekiel 34:14", "Isaiah 49:10", "Revelation 7:17"], root: "Nāwāh · pleasant pasture (Hebrew)", note: "Rest and refreshment are central images in this verse." },
  "Psalms:3": { refs: ["Proverbs 3:6", "Isaiah 58:11", "Psalm 23:3"], root: "Nefesh · soul, life (Hebrew)", note: "Restoration is paired with a guided path." },
  "Proverbs:5": { refs: ["Psalm 37:5", "Jeremiah 17:7", "Matthew 6:25"], root: "Bāṭaḥ · trust, rely (Hebrew)", note: "Trust is presented as whole-hearted reliance." },
  "Proverbs:6": { refs: ["Psalm 25:4", "Isaiah 30:21"], root: "Yāḏa‘ · know, acknowledge (Hebrew)", note: "Acknowledging God shapes the direction of one's path." },
};

function readState(): BibleState {
  if (typeof window === "undefined") return defaults;
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<BibleState> | null;
    return {
      highlights: value?.highlights && typeof value.highlights === "object" ? value.highlights : {},
      vault: Array.isArray(value?.vault) ? value.vault.filter((x): x is string => typeof x === "string") : [],
      theme: Number.isInteger(value?.theme) ? Math.max(0, Math.min(2, value!.theme!)) : 0,
      streak: Number.isInteger(value?.streak) ? Math.max(0, value!.streak!) : 0,
      lastRead: typeof value?.lastRead === "string" ? value.lastRead : "",
      notes: value?.notes && typeof value.notes === "object" ? value.notes : {},
    };
  } catch { return defaults; }
}
function localDay() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function NexoraBible() {
  const [book, setBook] = useState<Book>("John");
  const [query, setQuery] = useState("");
  const [onlyVault, setOnlyVault] = useState(false);
  const [parallel, setParallel] = useState(true);
  const [focus, setFocus] = useState(false);
  const [state, setState] = useState<BibleState>(readState);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sleepTimer, setSleepTimer] = useState(false);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }, [state]);
  useEffect(() => {
    const palette = themes[state.theme];
    document.documentElement.style.setProperty("--bible-cyan", palette.cyan);
    document.documentElement.style.setProperty("--bible-violet", palette.violet);
    return () => {
      document.documentElement.style.removeProperty("--bible-cyan");
      document.documentElement.style.removeProperty("--bible-violet");
    };
  }, [state.theme]);
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  useEffect(() => {
    if (!sleepTimer || !playing) return;
    const timer = window.setTimeout(() => {
      window.speechSynthesis?.cancel();
      setPlaying(false);
      setSleepTimer(false);
      toast.message("Sleep timer finished");
    }, 15 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [sleepTimer, playing]);

  const markRead = () => {
    const today = localDay();
    if (state.lastRead === today) return;
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const y = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
    setState((current) => ({ ...current, lastRead: today, streak: current.lastRead === y ? current.streak + 1 : 1 }));
  };

  const rows = useMemo(() => {
    const source = query.trim()
      ? Object.entries(SCRIPTURE).flatMap(([name, verses]) => verses.map((verse) => ({ ...verse, book: name as Book })))
      : SCRIPTURE[book].map((verse) => ({ ...verse, book }));
    return source.filter((verse) => {
      const key = `${verse.book}:${verse.n}`;
      return (!onlyVault || state.vault.includes(key)) && (!query.trim() || `${key} ${verse.t} ${verse.web}`.toLowerCase().includes(query.trim().toLowerCase()));
    });
  }, [book, onlyVault, query, state.vault]);

  const setHighlight = (key: string, color: Highlight) => {
    markRead();
    setState((current) => {
      const highlights = { ...current.highlights };
      if (highlights[key] === color) delete highlights[key]; else highlights[key] = color;
      return { ...current, highlights };
    });
  };
  const toggleVault = (key: string) => setState((current) => ({ ...current, vault: current.vault.includes(key) ? current.vault.filter((item) => item !== key) : [...current.vault, key] }));
  const speak = () => {
    if (!("speechSynthesis" in window)) { toast.error("Audio reading is not supported on this device."); return; }
    if (playing) { window.speechSynthesis.cancel(); setPlaying(false); return; }
    if (!rows.length) return;
    markRead();
    const utterance = new SpeechSynthesisUtterance(rows.map((verse) => `${verse.book} chapter 1 verse ${verse.n}. ${verse.t}`).join(" "));
    utterance.rate = speed;
    utterance.onend = () => { setPlaying(false); setProgress(100); };
    utterance.onerror = () => setPlaying(false);
    utterance.onboundary = (event) => { if (utterance.text.length) setProgress(Math.min(99, Math.round((event.charIndex / utterance.text.length) * 100))); };
    setProgress(0); setPlaying(true); window.speechSynthesis.speak(utterance);
  };
  const cycleSpeed = () => setSpeed((current) => current === 0.75 ? 1 : current === 1 ? 1.5 : current === 1.5 ? 2 : 0.75);
  const sendToForge = async (reference: string, text: string) => {
    try { await navigator.clipboard.writeText(`${reference} — ${text}`); toast.success(`${reference} copied for Creator Forge`); }
    catch { toast.error("Clipboard access is unavailable."); }
  };

  return (
    <section data-testid="nexora-bible" data-reading-mode={focus ? "clean" : "study"} className="relative flex h-[min(78dvh,820px)] min-h-[440px] flex-col overflow-hidden rounded-[24px] border border-violet-300/20 bg-[#060711] text-slate-100 shadow-2xl" style={{ backgroundImage: `radial-gradient(circle at 12% 4%, ${themes[state.theme].aura}, transparent 43%),radial-gradient(circle at 92% 7%,rgba(139,92,246,.13),transparent 42%)` }}>
      <header data-testid="bible-compact-header" className="relative z-10 flex shrink-0 items-center gap-2 border-b border-white/10 bg-black/25 px-3 py-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-400 text-xs font-black text-slate-950">N</span>
        <div className="min-w-0 flex-1"><p className="truncate whitespace-nowrap text-xs font-black tracking-wide">NEXORA · Sanctuary</p><p className="truncate whitespace-nowrap text-[10px] text-slate-400">{book} · KJV {parallel ? "+ WEB" : ""} · Streak {state.streak}/7d</p></div>
        <Link to="/hub" search={{}} aria-label="Mini-Apps" className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px] font-bold text-slate-300"><Store className="mr-1 inline h-3 w-3" />Mini-Apps</Link>
        <label className="relative shrink-0"><span className="sr-only">Choose Bible book</span><select value={book} onChange={(event) => setBook(event.target.value as Book)} className="max-w-[92px] appearance-none rounded-full border border-cyan-300/30 bg-cyan-300/10 py-1.5 pl-2 pr-6 text-[10px] font-bold text-cyan-200"><option value="John">John 1</option><option value="Psalms">Psalms 23</option><option value="Proverbs">Proverbs 3</option></select><ChevronDown className="pointer-events-none absolute right-1.5 top-2 h-3 w-3 text-cyan-200" /></label>
      </header>
      <div className="relative z-10 flex shrink-0 items-center gap-1.5 border-b border-white/10 bg-slate-950/40 p-2">
        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5"><Search className="h-3.5 w-3.5 shrink-0 text-cyan-300" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search verses..." className="w-full min-w-0 bg-transparent py-1.5 text-[11px] outline-none placeholder:text-slate-500" /></label>
        <button type="button" aria-label={parallel ? "Show KJV only" : "Show KJV and WEB"} aria-pressed={parallel} onClick={() => setParallel((value) => !value)} className="shrink-0 rounded-full border border-cyan-300/30 bg-cyan-300/10 px-2 py-1.5 text-[9px] font-bold text-cyan-200">KJV|WEB</button>
        <button type="button" aria-label="Clean reading mode" aria-pressed={focus} onClick={() => { setFocus((value) => !value); markRead(); }} className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold ${focus ? "border-emerald-300/50 bg-emerald-300/10 text-emerald-200" : "border-white/10 bg-white/5 text-slate-300"}`}><svg className="h-4 w-4 -rotate-90" viewBox="0 0 24 24" aria-label={`Reading streak ${state.streak} of 7 days`}><circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2.5" /><circle cx="12" cy="12" r="9" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="56.5" strokeDashoffset={56.5 * (1 - Math.min(1, state.streak / 7))} /></svg>Focus</button>
        <button type="button" onClick={() => setOnlyVault((value) => !value)} aria-pressed={onlyVault} className={`shrink-0 rounded-full border px-2 py-1.5 text-[9px] font-bold ${onlyVault ? "border-amber-300/50 bg-amber-300/10 text-amber-200" : "border-white/10 bg-white/5 text-slate-400"}`}><Bookmark className="mr-0.5 inline h-3 w-3" />Vault</button>
      </div>
      <main data-testid="bible-verse-list" className="relative min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-2.5">
        {rows.length ? rows.map((verse) => {
          const key = `${verse.book}:${verse.n}`, highlight = state.highlights[key], saved = state.vault.includes(key), opened = expanded === key;
          const cross = crossRefs[key];
          return <article key={key} className={`rounded-2xl border border-white/10 bg-[#0d1226]/90 p-2.5 shadow-lg ${highlight === "cyan" ? "border-l-[3px] border-l-cyan-400 bg-cyan-400/10" : highlight === "amber" ? "border-l-[3px] border-l-amber-400 bg-amber-400/10" : highlight === "violet" ? "border-l-[3px] border-l-violet-400 bg-violet-400/10" : ""}`}>
            <div className="flex items-center justify-between text-[10px] font-black text-cyan-300"><button type="button" aria-label={`Cross references for ${verse.book} 1:${verse.n}`} aria-expanded={opened} onClick={() => setExpanded(opened ? null : key)} className="rounded-sm text-left">{verse.book} 1:{verse.n} <span className="ml-1 text-slate-500">⌄</span></button>{saved && <span className="text-amber-300">★ VAULT</span>}</div>
            <div className={`mt-2 grid gap-2 ${parallel ? "grid-cols-2" : "grid-cols-1"}`}>
              <p className="text-[12px] leading-relaxed text-slate-100">{parallel && <span className="mb-1 block text-[8px] font-black tracking-widest text-slate-500">KJV</span>}{verse.t}</p>
              {parallel && <p className="border-l border-white/10 pl-2 text-[12px] leading-relaxed text-slate-300"><span className="mb-1 block text-[8px] font-black tracking-widest text-slate-500">WEB</span>{verse.web}</p>}
            </div>
            {opened && <div data-testid={`bible-cross-reference-${verse.book.toLowerCase()}-${verse.n}`} className="mt-2 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.05] p-2"><p className="text-[9px] font-black uppercase tracking-wider text-cyan-200">Parallel · Cross references</p><p className="mt-1 text-[10px] text-slate-300">{cross?.refs.join(" · ") ?? "Related passages: explore the surrounding chapter."}</p><p className="mt-1 text-[9px] text-violet-200">{cross?.root ?? "Original-language study note"}</p><p className="mt-1 text-[10px] text-slate-400">{cross?.note ?? "Compare the verse with its wider chapter context."}</p><textarea aria-label={`Margin note for ${verse.book} 1:${verse.n}`} value={state.notes[key] ?? ""} onChange={(event) => setState((current) => ({ ...current, notes: { ...current.notes, [key]: event.target.value } }))} placeholder="Add a personal margin note..." rows={2} className="mt-2 w-full resize-y rounded-lg border border-white/10 bg-black/20 p-2 text-[10px] text-slate-200 outline-none placeholder:text-slate-500" /></div>}
            {!focus && <div className="mt-2 flex min-w-0 items-center gap-1.5">
              {(["cyan", "amber", "violet"] as const).map((color) => <button key={color} type="button" onClick={() => setHighlight(key, color)} aria-label={`Highlight ${verse.book} ${verse.n} ${color}`} aria-pressed={highlight === color} className={`h-3.5 w-3.5 shrink-0 rounded-full border ${highlight === color ? "border-white" : "border-white/30"} ${color === "cyan" ? "bg-cyan-400" : color === "amber" ? "bg-amber-400" : "bg-violet-400"}`} />)}
              <span className="flex-1" />
              <button type="button" onClick={() => toggleVault(key)} className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-2 py-1 text-[9px] font-bold text-slate-300">{saved ? "★ Saved" : "☆ Vault"}</button>
              <button type="button" onClick={() => void sendToForge(`${verse.book} 1:${verse.n}`, verse.t)} className="shrink-0 rounded-full border border-cyan-300/20 bg-cyan-300/[0.06] px-2 py-1 text-[9px] font-bold text-cyan-200"><Send className="mr-0.5 inline h-2.5 w-2.5" />Forge ↗</button>
            </div>}
          </article>;
        }) : <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-xs text-slate-400">No verses matched your search.</div>}
      </main>
      <footer data-testid="bible-audio-dock" className="relative z-10 flex shrink-0 items-center gap-2 border-t border-white/10 bg-slate-950/95 px-2.5 py-2">
        <button type="button" onClick={speak} aria-label={playing ? "Pause Bible audio" : "Play Bible audio"} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-slate-950">{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}</button>
        <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-bold">{playing ? `Reading ${book}` : "Audio · Ready"}{sleepTimer ? " · Sleep timer · 15m" : ""}</p><div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all" style={{ width: `${progress}%` }} /></div></div>
        <button type="button" aria-label={speed === 1 ? "Playback speed" : `${speed}x`} onClick={cycleSpeed} className="shrink-0 rounded-full border border-white/10 px-2 py-1 text-[9px] font-bold text-slate-300">{speed}x</button>
        <button type="button" aria-label="15 minute sleep timer" aria-pressed={sleepTimer} onClick={() => setSleepTimer((value) => !value)} className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold ${sleepTimer ? "border-amber-300/40 text-amber-200" : "border-white/10 text-slate-400"}`}>15m</button>
      </footer>
      <p className="shrink-0 border-t border-white/5 px-2 py-1 text-center text-[8px] text-slate-500">Nexora Bible · Highlights, notes and Vault are saved on this device.</p>
    </section>
  );
}
