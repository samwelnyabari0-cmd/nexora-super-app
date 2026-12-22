import { useEffect, useMemo, useState } from "react";
import { BookOpen, Bookmark, Check, ChevronDown, Pause, Play, Search, Send, Sparkles, Store } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

const SCRIPTURE = {
  John: [{ n: 1, t: "In the beginning was the Word, and the Word was with God, and the Word was God." }, { n: 4, t: "In him was life; and the life was the light of men." }, { n: 5, t: "And the light shineth in darkness; and the darkness comprehended it not." }],
  Psalms: [{ n: 1, t: "The LORD is my shepherd; I shall not want." }, { n: 2, t: "He maketh me to lie down in green pastures: he leadeth me beside the still waters." }, { n: 3, t: "He restoreth my soul: he leadeth me in the paths of righteousness for his name's sake." }],
  Proverbs: [{ n: 5, t: "Trust in the LORD with all thine heart; and lean not unto thine own understanding." }, { n: 6, t: "In all thy ways acknowledge him, and he shall direct thy paths." }],
} as const;
type Book = keyof typeof SCRIPTURE;
type Highlight = "cyan" | "amber" | "violet";
type BibleState = { highlights: Record<string, Highlight>; vault: string[]; theme: number };
const STORAGE_KEY = "nexora.bible.v1";
const themes = [{ cyan: "#22d3ee", violet: "#8b5cf6" }, { cyan: "#10b981", violet: "#06b6d4" }, { cyan: "#f59e0b", violet: "#ec4899" }];
const defaults: BibleState = { highlights: {}, vault: [], theme: 0 };

function readState(): BibleState {
  if (typeof window === "undefined") return defaults;
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<BibleState> | null;
    return { highlights: value?.highlights && typeof value.highlights === "object" ? value.highlights : {}, vault: Array.isArray(value?.vault) ? value.vault.filter((x): x is string => typeof x === "string") : [], theme: Number.isInteger(value?.theme) ? Math.max(0, Math.min(2, value!.theme!)) : 0 };
  } catch { return defaults; }
}

export function NexoraBible() {
  const [book, setBook] = useState<Book>("John");
  const [query, setQuery] = useState("");
  const [onlyVault, setOnlyVault] = useState(false);
  const [state, setState] = useState<BibleState>(readState);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [progress, setProgress] = useState(0);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }, [state]);
  useEffect(() => {
    const palette = themes[state.theme];
    document.documentElement.style.setProperty("--bible-cyan", palette.cyan);
    document.documentElement.style.setProperty("--bible-violet", palette.violet);
  }, [state.theme]);
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);

  const rows = useMemo(() => {
    const source = query.trim() ? Object.entries(SCRIPTURE).flatMap(([name, verses]) => verses.map((verse) => ({ ...verse, book: name as Book }))) : SCRIPTURE[book].map((verse) => ({ ...verse, book }));
    return source.filter((verse) => {
      const key = `${verse.book}:${verse.n}`;
      return (!onlyVault || state.vault.includes(key)) && (!query.trim() || `${key} ${verse.t}`.toLowerCase().includes(query.trim().toLowerCase()));
    });
  }, [book, onlyVault, query, state.vault]);

  const setHighlight = (key: string, color: Highlight) => setState((current) => {
    const highlights = { ...current.highlights };
    if (highlights[key] === color) delete highlights[key]; else highlights[key] = color;
    return { ...current, highlights };
  });
  const toggleVault = (key: string) => setState((current) => ({ ...current, vault: current.vault.includes(key) ? current.vault.filter((item) => item !== key) : [...current.vault, key] }));
  const speak = () => {
    if (!("speechSynthesis" in window)) { toast.error("Audio reading is not supported on this device."); return; }
    if (playing) { window.speechSynthesis.cancel(); setPlaying(false); return; }
    if (!rows.length) return;
    const utterance = new SpeechSynthesisUtterance(rows.map((verse) => `${verse.book} chapter 1 verse ${verse.n}. ${verse.t}`).join(" "));
    utterance.rate = speed;
    utterance.onend = () => { setPlaying(false); setProgress(100); };
    utterance.onerror = () => setPlaying(false);
    utterance.onboundary = (event) => { if (utterance.text.length) setProgress(Math.min(99, Math.round((event.charIndex / utterance.text.length) * 100))); };
    setProgress(0); setPlaying(true); window.speechSynthesis.speak(utterance);
  };
  const cycleSpeed = () => setSpeed((current) => current === 1 ? 1.5 : current === 1.5 ? 2 : 1);
  const sendToForge = async (reference: string, text: string) => {
    try { await navigator.clipboard.writeText(`${reference} — ${text}`); toast.success(`${reference} copied for Creator Forge`); }
    catch { toast.error("Clipboard access is unavailable."); }
  };

  return (
    <section className="relative overflow-hidden rounded-[24px] border border-violet-300/20 bg-[#060711] text-slate-100 shadow-2xl" data-testid="nexora-bible">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_5%,rgba(139,92,246,.22),transparent_42%),radial-gradient(circle_at_90%_8%,rgba(34,211,238,.16),transparent_40%)]" />
      <div className="relative">
        <header className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-black/20 px-3 py-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-sm font-black text-slate-950">N</span>
          <div className="min-w-0 flex-1"><p className="text-xs font-black tracking-wide">NEXORA · Bible</p><p className="text-[10px] text-slate-400">{book} · KJV · Sanctuary</p></div>
          <Link to="/hub" search={{}} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-bold text-slate-300"><Store className="h-3 w-3" /> Mini-Apps</Link>
          <label className="relative"><span className="sr-only">Choose Bible book</span><select value={book} onChange={(event) => setBook(event.target.value as Book)} className="max-w-[116px] appearance-none rounded-full border border-cyan-300/30 bg-cyan-300/10 py-2 pl-3 pr-7 text-[10px] font-bold text-cyan-200"><option value="John">John 1</option><option value="Psalms">Psalms 23</option><option value="Proverbs">Proverbs 3</option></select><ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-3 w-3 text-cyan-200" /></label>
        </header>
        <div className="flex gap-2 border-b border-white/10 bg-slate-950/40 p-3">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3"><Search className="h-4 w-4 shrink-0 text-cyan-300" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search verses, words..." className="w-full min-w-0 bg-transparent py-2 text-xs outline-none placeholder:text-slate-500" /></label>
          <button type="button" onClick={() => setOnlyVault((value) => !value)} aria-pressed={onlyVault} className={`rounded-full border px-3 text-[10px] font-bold ${onlyVault ? "border-cyan-300/50 bg-cyan-300/10 text-cyan-200" : "border-white/10 bg-white/5 text-slate-400"}`}><Bookmark className="mr-1 inline h-3 w-3" />Vault</button>
          <button type="button" onClick={() => setState((current) => ({ ...current, theme: (current.theme + 1) % themes.length }))} className="rounded-full border border-white/10 bg-white/5 px-3 text-[10px] font-bold text-slate-300">Theme</button>
        </div>
        <div className="relative grid max-h-[min(62dvh,680px)] gap-2 overflow-y-auto p-3">
          {rows.length ? rows.map((verse) => {
            const key = `${verse.book}:${verse.n}`, highlight = state.highlights[key], saved = state.vault.includes(key);
            return <article key={key} className={`rounded-2xl border border-white/10 bg-[#0d1226]/90 p-3 shadow-lg ${highlight === "cyan" ? "border-l-[3px] border-l-cyan-400 bg-cyan-400/10" : highlight === "amber" ? "border-l-[3px] border-l-amber-400 bg-amber-400/10" : highlight === "violet" ? "border-l-[3px] border-l-violet-400 bg-violet-400/10" : ""}`}>
              <div className="flex items-center justify-between text-[10px] font-black text-cyan-300"><span>{verse.book} 1:{verse.n}</span>{saved && <span className="text-amber-300">★ IN VAULT</span>}</div>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-100">{verse.t}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(["cyan", "amber", "violet"] as const).map((color) => <button key={color} type="button" onClick={() => setHighlight(key, color)} aria-label={`Highlight ${verse.book} ${verse.n} ${color}`} className={`rounded-full border px-2.5 py-1 text-[9px] font-bold ${highlight === color ? "border-white/40 bg-white/15 text-white" : "border-white/10 bg-white/[0.03] text-slate-400"}`}>{color[0].toUpperCase() + color.slice(1)}</button>)}
                <button type="button" onClick={() => toggleVault(key)} className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[9px] font-bold text-slate-300">{saved ? "Saved" : "☆ Vault"}</button>
                <button type="button" onClick={() => void sendToForge(`${verse.book} 1:${verse.n}`, verse.t)} className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[9px] font-bold text-slate-300"><Send className="mr-1 inline h-3 w-3" />Forge</button>
              </div>
            </article>;
          }) : <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-xs text-slate-400">No verses matched your search.</div>}
        </div>
        <footer className="flex items-center gap-3 border-t border-white/10 bg-slate-950/70 px-3 py-3">
          <button type="button" onClick={speak} aria-label={playing ? "Pause Bible audio" : "Play Bible audio"} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-slate-950">{playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}</button>
          <div className="min-w-0 flex-1"><p className="text-[10px] font-bold">{playing ? `Reading ${book}` : "Audio · Ready"}</p><div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all" style={{ width: `${progress}%` }} /></div></div>
          <button type="button" onClick={cycleSpeed} className="rounded-full border border-white/10 px-3 py-2 text-[10px] font-bold text-slate-300">{speed}x</button>
          <span className="text-cyan-300"><Sparkles className="h-4 w-4" /></span>
        </footer>
        <p className="border-t border-white/5 px-3 py-2 text-center text-[9px] text-slate-500">Nexora Bible · Your reading highlights and Vault are saved on this device.</p>
      </div>
    </section>
  );
}
