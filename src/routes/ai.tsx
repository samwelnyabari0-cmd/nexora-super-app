import { AIStudioHistory } from "@/components/nexora/AIStudioHistory";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import ReactMarkdown from "react-markdown";
import {
  Send,
  Copy,
  Trash2,
  Bot,
  FileText,
  Clapperboard,
  Mic,
  Square,
  Loader2,
  Menu,
  X,
  Plus,
  Search,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Avatar } from "@/components/nexora/ui";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/session";
import { aiChat, aiTask, aiTranscribe } from "@/lib/ai.functions";

export const Route = createFileRoute("/ai")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "AI Studio — NEXORA" },
      {
        name: "description",
        content:
          "AI companion, summarizer, creator copilot and voice-note transcriber powered by OpenAI.",
      },
      { property: "og:title", content: "AI Studio — NEXORA" },
      {
        property: "og:description",
        content: "Chat, summarize, write captions and transcribe voice notes with AI.",
      },
    ],
  }),
  component: AIPage,
});

type Tab = "chat" | "summarize" | "caption" | "voice";
const TABS: { id: Tab; label: string; icon: typeof Bot }[] = [
  { id: "chat", label: "Companion", icon: Bot },
  { id: "summarize", label: "Summarizer", icon: FileText },
  { id: "caption", label: "Creator Copilot", icon: Clapperboard },
  { id: "voice", label: "Voice notes", icon: Mic },
];

function copy(text: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success("Copied"),
    () => toast.error("Clipboard unavailable"),
  );
}

function AIPage() {
  const session = useSession();
  const [tab, setTab] = useState<Tab>("chat");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState("");
  const [chatVersion, setChatVersion] = useState(0);
  const modes = [
    { id: "chat" as const, label: "Companion", description: "Ask anything", icon: Bot },
    { id: "summarize" as const, label: "Summarizer", description: "Turn notes into action", icon: FileText },
    { id: "caption" as const, label: "Creator Copilot", description: "Create captions and hooks", icon: Clapperboard },
    { id: "voice" as const, label: "Voice Notes", description: "Record and transcribe", icon: Mic },
  ];
  const filteredModes = modes.filter((mode) =>
    mode.label.toLowerCase().includes(threadSearch.toLowerCase())
  );
  const selectMode = (next: Tab) => {
    setTab(next);
    setDrawerOpen(false);
  };
  const newChat = () => {
    setChatVersion((version) => version + 1);
    setTab("chat");
    setDrawerOpen(false);
  };

  return (
    <section className="-mx-4 -mt-5 min-w-0 overflow-hidden border-y border-violet-400/10 bg-[#080611] text-slate-100 md:mx-0 md:mt-0 md:rounded-3xl md:border md:shadow-[0_24px_90px_rgba(0,0,0,0.32)]">
      <div className="relative mx-auto flex h-[calc(100dvh-126px)] min-h-[540px] w-full max-w-[1120px] flex-col overflow-hidden bg-[radial-gradient(circle_at_86%_8%,rgba(20,184,166,0.13),transparent_34%),radial-gradient(circle_at_15%_0%,rgba(124,58,237,0.2),transparent_42%),linear-gradient(180deg,#120b22_0%,#0b0816_48%,#080611_100%)] md:h-[min(820px,calc(100dvh-120px))] md:min-h-[620px] md:flex-row">
        <aside className="hidden w-[250px] shrink-0 flex-col border-r border-violet-300/10 bg-[#0d0919]/70 p-4 md:flex">
          <div className="mb-7 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-purple-500 via-indigo-500 to-sky-400 font-display text-lg font-extrabold shadow-[0_0_24px_rgba(139,92,246,.35)]">N</div>
            <div><p className="text-sm font-extrabold tracking-[0.12em]">NEXORA AI</p><p className="text-[11px] text-violet-200/55">Your creative workspace</p></div>
          </div>
          <button type="button" onClick={newChat} className="mb-6 flex h-11 items-center justify-center gap-2 rounded-xl border border-teal-300/30 bg-gradient-to-r from-violet-500/25 to-teal-400/15 text-sm font-bold text-white transition hover:border-teal-200/60">
            <Plus className="h-4 w-4" /> New chat
          </button>
          <p className="mb-2 px-2 text-[10px] font-extrabold tracking-[0.16em] text-violet-100/45">STUDIO MODES</p>
          <div className="space-y-1">
            {modes.map((mode) => {
              const Icon = mode.icon;
              return <button key={mode.id} type="button" onClick={() => selectMode(mode.id)} className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition", tab === mode.id ? "border-violet-300/35 bg-violet-500/15 text-white" : "border-transparent text-violet-100/65 hover:bg-white/5 hover:text-white")}>
                <Icon className="h-4 w-4 shrink-0" /><span className="min-w-0"><span className="block text-sm font-semibold">{mode.label}</span><span className="block text-[10px] text-violet-100/45">{mode.description}</span></span>
              </button>;
            })}
          </div>
          <div className="mt-auto rounded-2xl border border-teal-300/15 bg-teal-300/[0.06] p-3">
            <div className="mb-1 flex items-center gap-2 text-xs font-bold text-teal-200"><Sparkles className="h-3.5 w-3.5" /> NEXORA AI</div>
            <p className="text-[11px] leading-relaxed text-violet-100/55">Powered by your connected AI service. Double-check important information.</p>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-violet-300/10 px-3 pb-3 pt-3 sm:px-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open AI Studio menu" className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-violet-300/15 bg-white/[0.04] text-violet-100 md:hidden"><Menu className="h-4 w-4" /></button>
                <div className="min-w-0">
                  <h1 className="font-display text-[22px] font-extrabold leading-tight tracking-tight text-white sm:text-2xl">AI Studio</h1>
                  <p className="mt-1 max-w-[270px] text-[11px] leading-relaxed text-violet-100/55 sm:max-w-none sm:text-xs">Your AI companion for ideas, learning and creating.</p>
                </div>
              </div>
              <button type="button" onClick={newChat} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-violet-300/25 bg-violet-400/10 px-3 text-xs font-bold text-violet-50 transition hover:bg-violet-400/20"><Plus className="h-3.5 w-3.5" /> New chat</button>
            </div>
            <div className="no-scrollbar mt-4 flex min-w-0 gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="AI Studio modes">
              {modes.map((mode) => {
                const Icon = mode.icon;
                return <button key={mode.id} type="button" role="tab" aria-selected={tab === mode.id} onClick={() => selectMode(mode.id)} className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-bold transition sm:px-4 sm:text-[13px]", tab === mode.id ? "border-white bg-white text-[#110c21] shadow-[0_4px_20px_rgba(255,255,255,.12)]" : "border-violet-300/20 bg-[#19132c]/90 text-violet-100/80 hover:border-violet-200/50")}>
                  <Icon className="h-4 w-4" />{mode.label}
                </button>;
              })}
            </div>
          </div>

          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5 sm:py-5">
            {!session.user && session.ready ? (
              <div className="mx-auto mt-8 max-w-md rounded-2xl border border-violet-300/20 bg-[#211735]/80 p-6 text-center">
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-violet-500/20"><Bot className="h-6 w-6 text-violet-200" /></div>
                <p className="mb-2 font-semibold text-white">Sign in to use AI tools</p>
                <p className="mb-4 text-sm text-violet-100/60">AI runs on secure servers, so an account is required.</p>
                <Button asChild className="bg-brand text-primary-foreground"><Link to="/auth">Sign in with Google</Link></Button>
              </div>
            ) : tab === "chat" ? (
              <Chat key={chatVersion} onVoice={() => selectMode("voice")} />
            ) : tab === "voice" ? (
              <Voice />
            ) : (
              <TaskTool key={tab + "-" + chatVersion} task={tab} />
            )}
          </div>
        </div>

        {drawerOpen && <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-[3px] md:hidden" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
        <aside className={cn("absolute inset-y-0 left-0 z-50 flex w-[min(84%,330px)] flex-col gap-5 border-r border-violet-300/20 bg-gradient-to-b from-[#130e24] to-[#0d0919] p-4 shadow-2xl transition-transform duration-300 md:hidden", drawerOpen ? "translate-x-0" : "-translate-x-full")} aria-label="AI Studio menu" aria-hidden={!drawerOpen}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-purple-500 via-indigo-500 to-sky-400 font-extrabold">N</div><span className="text-sm font-extrabold tracking-widest">NEXORA AI</span></div>
            <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu" className="grid h-9 w-9 place-items-center rounded-xl text-violet-100/75 hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
          <button type="button" onClick={newChat} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-teal-300/35 bg-gradient-to-r from-violet-500/30 to-teal-400/20 text-sm font-extrabold"><Plus className="h-4 w-4" /> New Chat</button>
          <div>
            <p className="mb-2 text-[10px] font-extrabold tracking-[0.15em] text-violet-100/50">STUDIO MODES</p>
            <div className="space-y-1">
              {modes.map((mode) => { const Icon = mode.icon; return <button key={mode.id} type="button" onClick={() => selectMode(mode.id)} className={cn("flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold", tab === mode.id ? "border border-violet-300/45 bg-violet-500/20 text-white" : "text-violet-100/70 hover:bg-white/5")}><Icon className="h-4 w-4" />{mode.label}<ChevronRight className="ml-auto h-4 w-4 opacity-40" /></button>; })}
            </div>
          </div>
          <div className="min-h-0 flex-1">
            <p className="mb-2 text-[10px] font-extrabold tracking-[0.15em] text-violet-100/50">FIND A STUDIO TOOL</p>
            <div className="flex h-10 items-center gap-2 rounded-xl border border-violet-300/20 bg-white/[0.04] px-3"><Search className="h-4 w-4 text-violet-100/45" /><input value={threadSearch} onChange={(event) => setThreadSearch(event.target.value)} placeholder="Search modes..." className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-violet-100/35" /></div>
            <div className="mt-2 space-y-1">
              {filteredModes.map((mode) => <button key={mode.id} type="button" onClick={() => selectMode(mode.id)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-violet-100/65 hover:bg-white/5"><span>{mode.label}</span><span className="text-[10px] text-violet-100/35">{mode.description}</span></button>)}
              {filteredModes.length === 0 && <p className="px-3 py-3 text-xs text-violet-100/45">No matching tools.</p>}
            </div>
          </div>
          <div className="rounded-xl border border-violet-300/15 bg-white/[0.035] p-3"><p className="text-xs font-bold text-violet-100/80">Prompt history</p><p className="mt-1 text-[11px] leading-relaxed text-violet-100/45">Saved prompts appear inside Summarizer and Creator Copilot after you use them.</p></div>
        </aside>
      </div>
    </section>
  );
}

type M = { role: "user" | "assistant"; content: string };
function Chat({ onVoice }: { onVoice: () => void }) {
  const chat = useServerFn(aiChat);
  const [msgs, setMsgs] = useState<M[]>([]);
  const [t, setT] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);
  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    const next = [...msgs, { role: "user" as const, content: q.trim() }];
    setMsgs(next);
    setT("");
    setError("");
    setBusy(true);
    window.requestAnimationFrame(() => {
      if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
    });
    try {
      const r = await chat({ data: { messages: next } });
      if (r.error) setError(r.error);
      else setMsgs((m) => [...m, { role: "assistant", content: r.text }]);
    } catch {
      setError("AI request failed. Please try again.");
    } finally {
      setBusy(false);
      window.requestAnimationFrame(() => {
        if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
      });
    }
  };
  const suggestions = ["Plan my Saturday in Nairobi", "Write a birthday message", "Budget tips for students"];
  return (
    <div className="flex min-h-full flex-col">
      <div ref={feedRef} className="flex min-h-[220px] flex-1 flex-col gap-3 overflow-y-auto pb-4" aria-live="polite">
        {!msgs.length && <div className="rounded-[20px] border border-violet-300/30 bg-[#22173e]/75 p-4 text-sm leading-relaxed text-violet-50 shadow-[0_12px_35px_rgba(0,0,0,.12)] sm:p-5">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-teal-200"><Sparkles className="h-3.5 w-3.5" /> Welcome to Nexora AI</div>
          Ask anything — plan your day, draft a message, learn something new or get ideas for Nairobi weekends.
        </div>}
        {msgs.map((m, i) => <div key={i} className={cn("min-w-0 max-w-[90%] break-words rounded-[18px] px-4 py-3 text-sm leading-relaxed sm:max-w-[82%]", m.role === "user" ? "ml-auto rounded-br-sm bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-[0_8px_24px_rgba(99,102,241,.2)]" : "mr-auto rounded-bl-sm border border-violet-300/20 bg-[#1f1636]/95 text-violet-50")}>
          {m.role === "assistant" ? <><span className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-teal-200"><Bot className="h-3.5 w-3.5" /> Nexora AI</span><div className="prose prose-sm prose-invert max-w-full break-words [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto"><ReactMarkdown>{m.content}</ReactMarkdown></div><Button size="sm" variant="ghost" className="mt-2 h-7 px-2 text-violet-100/60 hover:text-white" onClick={() => copy(m.content)}><Copy className="mr-1 h-3.5 w-3.5" /> Copy</Button></> : m.content}
        </div>)}
        {busy && <div className="mr-auto flex items-center gap-2 rounded-2xl border border-violet-300/15 bg-[#1f1636]/80 px-4 py-3 text-xs text-violet-100/65"><Loader2 className="h-4 w-4 animate-spin text-teal-300" /> Nexora AI is thinking…</div>}
      </div>
      {error && <p role="alert" className="mb-3 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
      {!msgs.length && <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 sm:-mx-5 sm:px-5">{suggestions.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="h-9 shrink-0 rounded-full border border-violet-300/25 bg-[#18132b]/90 px-3.5 text-xs font-semibold text-violet-100/85 transition hover:border-teal-200/50 hover:bg-violet-500/10">{s}</button>)}</div>}
      <form onSubmit={(e) => { e.preventDefault(); void ask(t); }} className="sticky bottom-0 flex items-center gap-2 bg-gradient-to-t from-[#0b0816] via-[#0b0816]/95 to-transparent pb-1 pt-2">
        <div className="flex h-[50px] min-w-0 flex-1 items-center gap-2 rounded-full border border-transparent bg-[linear-gradient(#130e24,#130e24),linear-gradient(90deg,#8b5cf6,#38bdf8)] bg-clip-padding px-4 shadow-[0_0_24px_rgba(139,92,246,.09)] [background-origin:border-box] [background-clip:padding-box,border-box]">
          <input id="ai-input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Ask anything…" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-violet-100/35" />
          <button type="button" onClick={onVoice} aria-label="Open voice notes" title="Voice notes" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-violet-100/75 transition hover:bg-white/10 hover:text-white"><Mic className="h-[18px] w-[18px]" /></button>
        </div>
        <Button disabled={busy || !t.trim()} aria-label="Send message" size="icon" className="h-12 w-12 shrink-0 rounded-full bg-gradient-to-br from-indigo-500 to-sky-400 text-white shadow-[0_0_22px_rgba(56,189,248,.25)] disabled:opacity-40"><Send className="h-4 w-4" /></Button>
      </form>
    </div>
  );
}

function Result({ text }: { text: string }) {
  return (
    <div className="mt-4 min-w-0 max-w-full overflow-hidden rounded-2xl border bg-card p-4 text-sm">
      <div className="prose prose-sm prose-invert max-w-none">
        <ReactMarkdown>{text}</ReactMarkdown>
      </div>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => copy(text)}>
        <Copy className="mr-1 h-3.5 w-3.5" /> Copy
      </Button>
    </div>
  );
}


function TaskTool({ task }: { task: "summarize" | "caption" }) {
  const run = useServerFn(aiTask);
  const session = useSession();

  const [text, setText] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyDraft, setHistoryDraft] = useState<{
    prompt: string;
    mode: "summarize" | "caption";
    resultPreview?: string;
    savedAt: number;
  } | null>(null);

  const go = async () => {
    if (!text.trim() || busy) return;

    setBusy(true);
    setError("");
    setOut("");

    try {
      const promptUsed = text.trim();
      const r = await run({ data: { task, text: promptUsed } });

      if (r.error) {
        setError(r.error);
      } else {
        setOut(r.text);
        setHistoryDraft({
          prompt: promptUsed,
          mode: task,
          resultPreview: r.text,
          savedAt: Date.now(),
        });
      }
    } catch {
      setError("AI request failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (f?: File) => {
    if (!f) return;

    if (f.size > 500_000) {
      toast.error("File too large — paste up to ~500 KB of text.");
      return;
    }

    setText(await f.text());
  };

  return (
    <div>
      <label htmlFor="task-in" className="mb-2 block text-sm font-medium">
        {task === "summarize"
          ? "Paste notes, an article or a document"
          : "Describe your video or post idea"}
      </label>

      <textarea
        id="task-in"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder={
          task === "summarize"
            ? "Paste long text here…"
            : "e.g. A day exploring street food in Nairobi CBD under KES 500"
        }
        className="w-full min-w-0 max-w-full rounded-2xl border bg-card p-3 text-sm"
      />

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          disabled={busy || !text.trim()}
          onClick={go}
          className="bg-brand text-primary-foreground"
        >
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
          {task === "summarize" ? "Summarize" : "Generate captions"}
        </Button>

        {task === "summarize" && (
          <label className="cursor-pointer text-sm text-accent underline">
            Upload .txt / .md
            <input
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              className="sr-only"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {out && <Result text={out} />}

      <AIStudioHistory
        userId={session.user?.id}
        mode={task}
        draft={historyDraft}
        onReuse={(prompt) => {
          setText(prompt);
          setOut("");
          setError("");
        }}
      />
    </div>
  );
          }


function Voice() {
  const run = useServerFn(aiTranscribe);
  const rec = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [res, setRes] = useState<{ transcript: string; summary: string } | null>(null);

  const send = async (blob: Blob, name: string) => {
    setBusy(true);
    setError("");
    setRes(null);
    try {
      const fd = new FormData();
      fd.append("file", new File([blob], name, { type: blob.type || "audio/webm" }));
      const r = await run({ data: fd });
      if (r.error) setError(r.error);
      else setRes({ transcript: r.transcript, summary: r.summary });
    } catch {
      setError("Transcription failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        send(new Blob(chunks, { type: mr.mimeType }), "voice.webm");
      };
      mr.start();
      rec.current = mr;
      setRecording(true);
    } catch {
      setError("Microphone blocked or unavailable. Allow mic access or upload an audio file.");
    }
  };
  const stop = () => {
    rec.current?.stop();
    setRecording(false);
  };

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border bg-card p-4 sm:p-5">
      <p className="mb-4 text-sm text-muted-foreground">
        Record or upload a voice note — get a transcript plus summary, action items and tags.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {recording ? (
          <Button onClick={stop} variant="destructive">
            <Square className="mr-1 h-4 w-4" /> Stop & transcribe
          </Button>
        ) : (
          <Button onClick={start} disabled={busy} className="bg-brand text-primary-foreground">
            <Mic className="mr-1 h-4 w-4" /> Record
          </Button>
        )}
        <label className="cursor-pointer text-sm text-accent underline">
          Upload audio
          <input
            type="file"
            accept="audio/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) send(f, f.name);
            }}
          />
        </label>
        {recording && <span className="animate-pulse text-sm text-destructive">● Recording…</span>}
        {busy && (
          <span className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Transcribing…
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {res && (
        <>
          <div className="mt-4 rounded-xl border p-3 text-sm">
            <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Transcript</p>
            <p className="whitespace-pre-line">{res.transcript}</p>
          </div>
          <Result text={res.summary} />
        </>
      )}
    </div>
  );
}
