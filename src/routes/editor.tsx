import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, Clapperboard, Film, Layers3, Sparkles, WandSparkles } from "lucide-react";

export const Route = createFileRoute("/editor")({
  head: () => ({ meta: [
    { title: "NEXORA Editor — Creative Command Center" },
    { name: "description", content: "Open NEXORA Motion Studio, CHRONO or Edits Lite from one creative workspace." },
  ] }),
  component: NexoraEditorHome,
});

const destinations = [
  { title: "NEXORA Motion Studio", eyebrow: "Timeline video editor", description: "Import a clip, trim it, add timed captions, change speed, apply effects and filters, choose a frame ratio and export.", to: "/cutstudio", Icon: WandSparkles, tone: "from-cyan-400/20 via-violet-500/15 to-fuchsia-500/15", primary: true },
  { title: "NEXORA CHRONO", eyebrow: "Advanced multi-track editor", description: "Open the existing full editing workspace with multi-track timelines, audio, masks, transitions and creator handoff.", to: "/chrono", Icon: Layers3, tone: "from-violet-400/20 via-indigo-500/15 to-cyan-500/15", primary: false },
  { title: "Edits Lite", eyebrow: "Creative editing suite", description: "Open the existing Edits Lite workspace for multi-clip editing, templates, motion and creator workflows.", to: "/edits", Icon: Film, tone: "from-fuchsia-400/20 via-rose-500/10 to-cyan-400/15", primary: false },
];

function NexoraEditorHome() {
  return (
    <div data-testid="nexora-editor-command-center" className="relative mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#080914] text-white">
      <div aria-hidden className="pointer-events-none absolute -left-24 top-16 h-72 w-72 rounded-full bg-violet-600/15 blur-[100px]" />
      <div aria-hidden className="pointer-events-none absolute -right-20 bottom-12 h-72 w-72 rounded-full bg-cyan-500/10 blur-[100px]" />
      <header className="relative flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-6">
        <Link to="/hub" search={{}} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300 hover:text-white"><ArrowLeft className="h-4 w-4" /> Tools &amp; Services</Link>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/20 bg-cyan-300/[0.07] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-cyan-200"><Sparkles className="h-3 w-3" /> Creative suite</span>
      </header>
      <main className="relative flex flex-1 flex-col justify-center px-4 py-6 sm:px-8 sm:py-9">
        <div className="mx-auto w-full max-w-4xl">
          <p className="text-[10px] font-black uppercase tracking-[.32em] text-cyan-200">NEXORA · Creator workspace</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">NEXORA <span className="bg-gradient-to-r from-cyan-200 via-violet-200 to-fuchsia-300 bg-clip-text text-transparent">Editor</span></h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">Choose your editing workspace. Motion Studio is the quick-start video editor; your existing advanced tools remain available here.</p>
          <section aria-label="Available editors" className="mt-6 grid gap-3 sm:grid-cols-2">
            {destinations.map(({ title, eyebrow, description, to, Icon, tone, primary }) => (
              <Link key={to} to={to as never} className={"group relative flex min-h-40 flex-col overflow-hidden rounded-2xl border p-4 transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:p-5 " + (primary ? "border-cyan-300/30 bg-gradient-to-br from-[#172438] via-[#17162e] to-[#111323] sm:col-span-2" : "border-white/10 bg-gradient-to-br from-[#1b172b] to-[#101321]")}>
                <div aria-hidden className={"pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-gradient-to-br " + tone + " blur-2xl"} />
                <div className="relative flex items-start justify-between">
                  <span className={"grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-gradient-to-br " + tone}><Icon className="h-5 w-5" /></span>
                  <ArrowUpRight className="h-4 w-4 text-slate-500 transition group-hover:text-cyan-200" />
                </div>
                <div className="relative mt-auto pt-5">
                  <p className="text-[9px] font-black uppercase tracking-[.2em] text-cyan-200/80">{eyebrow}</p>
                  <h2 className="mt-1 text-base font-extrabold">{title}</h2>
                  <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-400">{description}</p>
                  <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-cyan-200">Open editor <ArrowUpRight className="h-3 w-3" /></span>
                </div>
              </Link>
            ))}
          </section>
          <p className="mt-4 text-[10px] leading-relaxed text-slate-500">CHRONO remains available from Create and as a shortcut here. Edits Lite is unchanged.</p>
        </div>
      </main>
    </div>
  );
}
