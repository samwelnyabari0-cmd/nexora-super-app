import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  Mic,
  MapPin,
  Timer,
  Trash2,
  Ghost,
  Search,
  Pin,
  Archive,
  Pencil,
  X,
  Sparkles,
  ArrowLeft, BrainCircuit, BarChart3, Bookmark, CheckSquare, CircleHelp,
  Clapperboard, Compass, GraduationCap, Handshake, MessageCircle, Phone,
  PlayCircle, Radio, Server, Settings, StickyNote, Users, Video, Wallet, Bell, LayoutGrid,
  type LucideIcon,
  Home, UserRound, Plus, ShieldCheck, Cloud, ArrowUpRight,
} from "lucide-react";
import { toast } from "sonner";
import { DemoBadge, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fmtKES } from "@/features/core/data";
import {
  allModules,
  splitBill,
  monthlyCost,
  nextRenewal,
  daysUntil,
  extractTasks,
  extractTags,
  type Cycle,
  type ModuleId,
  moduleBranding,
  focusProgress,
  hubSyncLabel,
  type ModuleAccent,
} from "@/features/hub/logic";
import { useHub, newId, type HubData, type TrustListing } from "@/features/hub/useHub";
import { Tasks } from "@/features/hub/Tasks";

export const Route = createFileRoute("/hub")({
  validateSearch: (search: Record<string, unknown>) => ({
    module: typeof search.module === "string" ? search.module : undefined,
    note: typeof search.note === "string" ? search.note : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Hub — mini-apps, tasks & budget — NEXORA" },
      {
        name: "description",
        content:
          "Customisable mini-apps: tasks, notes, subscriptions, split bills, deals, focus timer and workflows, saved on your device.",
      },
      { property: "og:title", content: "NEXORA Hub" },
      {
        property: "og:description",
        content: "Tasks, notes, budget, deals and focus tools in one customisable hub.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HubPage,
});

const input = "w-full rounded-xl border bg-background px-3 py-2 text-sm";
type Update = (fn: (d: HubData) => HubData) => void;

function HubPage() {
  const hub = useHub();
  const { data } = hub;
  const visible = data.modules.filter((m) => !data.hidden.includes(m));
  const selectedModule = Route.useSearch().module;
  const [serviceQuery, setServiceQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");
  const validModules: ModuleId[] = ["tasks", "notes", "budget", "deals", "tools", "focus", "workflow"];
  if (selectedModule && validModules.includes(selectedModule as ModuleId)) {
    return <HubModulePage moduleId={selectedModule as ModuleId} />;
  }

  const query = serviceQuery.trim().toLowerCase();
  const serviceGroups = [
    { title: "Create & discover", subtitle: "Your publishing and entertainment universe", items: [
      { label: "Create", description: "Make a post, story or upload", to: "/create", Icon: Clapperboard, tone: "from-fuchsia-500/25 to-violet-500/10" },
      { label: "Reels", description: "Short-form vertical video", to: "/reels", Icon: Video, tone: "from-pink-500/25 to-rose-500/10" },
      { label: "Videos", description: "Your long-form video library", to: "/videos", Icon: PlayCircle, tone: "from-cyan-500/25 to-blue-500/10" },
      { label: "Watch", description: "Explore what is playing", to: "/watch", Icon: Radio, tone: "from-indigo-500/25 to-violet-500/10" },
      { label: "Explore", description: "Find creators and trends", to: "/explore", Icon: Compass, tone: "from-teal-500/25 to-cyan-500/10" },
      { label: "Go LIVE", description: "Broadcast to your audience", to: "/live", Icon: Radio, tone: "from-rose-500/25 to-orange-500/10" },
    ] },
    { title: "Connect", subtitle: "People, conversations and places", items: [
      { label: "Messages", description: "Private chats and channels", to: "/messages", Icon: MessageCircle, tone: "from-sky-500/25 to-cyan-500/10" },
      { label: "Calls", description: "Voice, video and group rooms", to: "/calls", Icon: Phone, tone: "from-emerald-500/25 to-teal-500/10" },
      { label: "Clubs", description: "Communities and shared interests", to: "/clubs", Icon: Users, tone: "from-violet-500/25 to-indigo-500/10" },
      { label: "Maps", description: "Discover places around you", to: "/maps", Icon: MapPin, tone: "from-lime-500/25 to-emerald-500/10" },
    ] },
    { title: "Workspace", subtitle: "Intelligence, learning, money and account controls", items: [
      { label: "Nexora AI", description: "AI assistant and creative tools", to: "/ai", Icon: BrainCircuit, tone: "from-violet-500/25 to-fuchsia-500/10" },
      { label: "Wallet", description: "Payments, balance and payouts", to: "/wallet", Icon: Wallet, tone: "from-amber-500/25 to-yellow-500/10" },
      { label: "Academy Hub", description: "Learn, practise and grow", to: "/learn", Icon: GraduationCap, tone: "from-blue-500/25 to-indigo-500/10" },
      { label: "Creator Dashboard", description: "Performance and publishing tools", to: "/dashboard", Icon: BarChart3, tone: "from-cyan-500/25 to-blue-500/10" },
      { label: "Saved", description: "Your saved posts and collections", to: "/saved", Icon: Bookmark, tone: "from-pink-500/25 to-purple-500/10" },
      { label: "Platform", description: "Services and device controls", to: "/platform", Icon: Server, tone: "from-slate-400/20 to-slate-500/10" },
      { label: "Settings", description: "Privacy and app preferences", to: "/settings", Icon: Settings, tone: "from-slate-400/20 to-violet-500/10" },
      { label: "Notifications", description: "Your activity and updates", to: "/notifications", Icon: Bell, tone: "from-orange-500/25 to-amber-500/10" },
      { label: "Help & support", description: "Guides and assistance", to: "/help", Icon: CircleHelp, tone: "from-teal-500/25 to-cyan-500/10" },
    ] },
  ];
  const moduleIcons: Record<ModuleId, LucideIcon> = {
    tasks: CheckSquare, notes: StickyNote, budget: Wallet, deals: Handshake,
    tools: LayoutGrid, focus: Timer, workflow: Sparkles,
  };
  const allServices = serviceGroups.flatMap((group) => group.items);
  const filteredServices = allServices.filter((item) =>
    (!query || `${item.label} ${item.description}`.toLowerCase().includes(query)) &&
    (activeCategory === "All" ||
      (activeCategory === "Create & Discover" && ["/create", "/reels", "/videos", "/watch", "/explore", "/live"].includes(item.to)) ||
      (activeCategory === "Connect" && ["/messages", "/calls", "/clubs", "/maps"].includes(item.to)) ||
      (activeCategory === "Workspace" && ["/ai", "/wallet", "/learn", "/dashboard", "/saved", "/platform", "/settings", "/notifications", "/help"].includes(item.to)))
  );
  const filteredModules = visible.filter((id) => !query || `${moduleBranding[id].name} ${moduleBranding[id].feature} ${moduleBranding[id].description}`.toLowerCase().includes(query));
  const showSandbox = activeCategory === "All" || activeCategory === "Sandbox";
  const showModules = (activeCategory === "All" || activeCategory === "Mini-Apps (7)") && filteredModules.length > 0;
  const categories = [
    { label: "All", count: allServices.length + visible.length },
    { label: "Create & Discover", count: 6 },
    { label: "Connect", count: 4 },
    { label: "Workspace", count: 9 },
    { label: "Mini-Apps (7)", count: visible.length },
    { label: "Sandbox", count: 1 },
  ];
  const syncText = hubSyncLabel(hub.cloud);

  return (
    <div data-testid="nexora-tools-services" className="relative mx-auto min-h-[calc(100dvh-5rem)] max-w-6xl overflow-hidden bg-[#080914] pb-28 text-white sm:rounded-[30px] sm:border sm:border-white/10 sm:pb-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-28 top-20 h-72 w-72 rounded-full bg-violet-700/15 blur-[100px]" />
        <div className="absolute -right-24 top-96 h-72 w-72 rounded-full bg-cyan-500/10 blur-[100px]" />
      </div>
      <div className="relative">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.08] bg-[#090a16]/95 px-4 py-3 backdrop-blur-2xl sm:px-6">
          <Link to="/profile" search={{ handle: "", explore: false }} aria-label="Back to profile" data-testid="hub-back-to-profile" className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 transition hover:border-violet-300/40 hover:bg-violet-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex min-w-0 items-center gap-2 rounded-full border border-violet-300/20 bg-violet-400/[0.08] px-3 py-2">
            <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(103,232,249,.9)]" />
            <span className="truncate text-[10px] font-black uppercase tracking-[.2em] text-violet-100 sm:text-xs">NEXORA · COMMAND DECK</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 sm:inline-flex"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" /> Online</span>
            <Link to="/notifications" aria-label="Notifications" className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 hover:bg-white/10"><Bell className="h-4 w-4" /><span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-fuchsia-400" /></Link>
          </div>
        </header>

        <main className="relative space-y-5 px-3 pb-8 pt-4 sm:px-6 sm:pt-6">
          <section className="relative overflow-hidden rounded-[26px] border border-violet-300/20 bg-gradient-to-br from-[#24113e] via-[#14152b] to-[#0e2530] p-5 shadow-[0_18px_60px_rgba(67,36,130,.22)] sm:p-7">
            <div aria-hidden="true" className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-fuchsia-500/20 blur-[65px]" />
            <div aria-hidden="true" className="absolute -bottom-20 left-1/3 h-44 w-44 rounded-full bg-cyan-400/15 blur-[60px]" />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase tracking-[.32em] text-cyan-200">One ecosystem. Every possibility.</p>
                <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">Tools <span className="bg-gradient-to-r from-fuchsia-300 via-violet-200 to-cyan-200 bg-clip-text text-transparent">&amp; Services</span></h1>
                <p className="mt-2 max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm">Your Nexora universe. Create, connect, discover, learn and manage from one command deck.</p>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-[10px] text-slate-200 backdrop-blur-xl">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-violet-400/15 text-violet-200"><LayoutGrid className="h-4 w-4" /></span>
                <span><strong className="block text-sm text-white">{allServices.length + visible.length}</strong><span className="text-slate-400">connected tools</span></span>
              </div>
            </div>
            <div className="relative mt-5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setActiveCategory("Sandbox")} className="inline-flex items-center gap-2 rounded-xl border border-violet-200/25 bg-violet-300/10 px-3 py-2 text-[11px] font-bold text-violet-100 transition hover:bg-violet-300/20"><Ghost className="h-4 w-4" /> ShadowBox <ArrowUpRight className="h-3 w-3" /></button>
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-2 text-[10px] text-slate-300">{visible.length} mini-apps</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/15 bg-emerald-300/[0.07] px-3 py-2 text-[10px] text-emerald-200"><Cloud className="h-3 w-3" /> {syncText}</span>
            </div>
          </section>

          <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#121426]/90 px-4 py-3 shadow-lg transition focus-within:border-cyan-300/50 focus-within:shadow-[0_0_0_3px_rgba(103,232,249,.08)]">
            <Search className="h-5 w-5 shrink-0 text-cyan-200" />
            <input aria-label="Search tools and services" value={serviceQuery} onChange={(event) => setServiceQuery(event.target.value)} placeholder="Search tools, services and mini-apps..." className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500" />
            {serviceQuery && <button type="button" onClick={() => setServiceQuery("")} aria-label="Clear search" className="text-xs font-semibold text-slate-400 hover:text-white">Clear</button>}
          </label>

          <nav aria-label="Service categories" className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-2 scrollbar-none sm:-mx-6 sm:px-6">
            {categories.map((category) => <button key={category.label} type="button" onClick={() => setActiveCategory(category.label)} aria-pressed={activeCategory === category.label} className={"shrink-0 rounded-full border px-3.5 py-2 text-[10px] font-bold transition " + (activeCategory === category.label ? "border-violet-300/50 bg-gradient-to-r from-violet-500/25 to-cyan-400/15 text-white shadow-[0_0_20px_rgba(139,92,246,.12)]" : "border-white/10 bg-white/[0.035] text-slate-400 hover:border-white/20 hover:text-slate-200")}>{category.label} <span className="ml-1 text-[9px] opacity-65">{category.count}</span></button>)}
          </nav>

          <section className="space-y-3" aria-label="Available services">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-sm font-extrabold tracking-wide text-white">{activeCategory === "All" ? "Explore your tools" : activeCategory === "Mini-Apps (7)" ? "Mini-app laboratory" : activeCategory === "Sandbox" ? "Safe environment" : activeCategory}</h2><p className="mt-0.5 text-[10px] text-slate-500">{filteredServices.length + (showModules ? filteredModules.length : 0)} destinations ready to open</p></div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">Nexora services</span>
            </div>
            {filteredServices.length > 0 && <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {filteredServices.map(({ label, description, to, Icon, tone }) => <Link key={to} to={to as never} className="group relative flex min-h-[126px] min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#17182b] to-[#101321] p-3 shadow-[0_8px_24px_rgba(0,0,0,.16)] transition duration-200 hover:-translate-y-0.5 hover:border-violet-300/35 hover:shadow-[0_12px_32px_rgba(91,65,180,.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:p-4">
                <div aria-hidden="true" className={"pointer-events-none absolute -right-7 -top-7 h-24 w-24 rounded-full bg-gradient-to-br " + tone + " opacity-80 blur-2xl transition group-hover:opacity-100"} />
                <div className="relative flex items-start justify-between"><span className={"grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-gradient-to-br " + tone + " text-white"}><Icon className="h-5 w-5" /></span><ArrowUpRight className="h-3.5 w-3.5 text-slate-600 transition group-hover:text-cyan-200" /></div>
                <div className="relative mt-3 min-w-0"><h3 className="truncate text-xs font-extrabold text-white sm:text-sm">{label}</h3><p className="mt-1 line-clamp-2 text-[9px] leading-relaxed text-slate-400 sm:text-[10px]">{description}</p></div>
              </Link>)}
            </div>}
            {showModules && <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {filteredModules.map((id) => { const brand = moduleBranding[id]; const Icon = moduleIcons[id]; return <Link key={id} to="/hub" search={{ module: id }} className="group flex min-h-[126px] flex-col justify-between rounded-2xl border border-violet-300/15 bg-gradient-to-br from-[#1b1730] to-[#101321] p-3 transition hover:-translate-y-0.5 hover:border-violet-300/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 sm:p-4"><span className="grid h-10 w-10 place-items-center rounded-xl border border-violet-200/15 bg-violet-400/10 text-violet-200"><Icon className="h-5 w-5" /></span><span className="mt-3 block"><span className="block text-xs font-extrabold text-white sm:text-sm">{brand.name} · {brand.feature}</span><span className="mt-1 block text-[9px] leading-relaxed text-slate-400 sm:text-[10px]">{brand.description}</span></span></Link>; })}
            </div>}
            {showSandbox && <article className="relative overflow-hidden rounded-2xl border border-violet-300/20 bg-gradient-to-br from-[#21163b] via-[#15152b] to-[#101421] p-4">
              <div aria-hidden="true" className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-violet-400/20 blur-2xl" />
              <div className="relative flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-violet-200/20 bg-violet-300/10 text-violet-200"><Ghost className="h-5 w-5" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-white">ShadowBox</h3><span className="rounded-full bg-violet-300/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet-200">Safe sandbox</span></div><p className="mt-1 text-[10px] leading-relaxed text-slate-300">{hub.ghostOn ? "Temporary sandbox is active. Your test changes are isolated." : "Experiment with changes safely before committing them."}</p></div></div>
              <div className="relative mt-4 flex flex-wrap gap-2">{hub.ghostOn ? <><Button size="sm" onClick={() => { hub.commitGhost(); toast.success("ShadowBox changes committed"); }}>Commit changes</Button><Button size="sm" variant="outline" onClick={() => { hub.discardGhost(); toast("ShadowBox changes discarded"); }}>Discard</Button></> : <Button size="sm" variant="outline" onClick={hub.enterGhost}>Launch ShadowBox <Sparkles className="ml-1 h-3.5 w-3.5" /></Button>}</div>
            </article>}
            {filteredServices.length === 0 && !showModules && !showSandbox && <p className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-xs text-slate-400">No tools match “{serviceQuery}”. Try another search.</p>}
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-4 text-[9px] text-slate-500"><span>NEXORA · One ecosystem, many possibilities.</span><span>{allServices.length + visible.length} destinations · {syncText}</span></footer>
        </main>
      </div>

      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#090a16]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-2xl sm:absolute sm:rounded-b-[30px]">
        <div className="mx-auto flex max-w-xl items-center justify-around">
          <Link to="/" className="flex min-w-0 flex-1 flex-col items-center gap-1 py-1 text-slate-500 hover:text-white"><Home className="h-4 w-4" /><span className="text-[9px] font-semibold">Home</span></Link>
          <Link to="/explore" className="flex min-w-0 flex-1 flex-col items-center gap-1 py-1 text-slate-500 hover:text-white"><Compass className="h-4 w-4" /><span className="text-[9px] font-semibold">Explore</span></Link>
          <Link to="/create" className="-mt-5 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-violet-200/30 bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-[0_8px_28px_rgba(139,92,246,.38)]" aria-label="Create"><Plus className="h-6 w-6" /></Link>
          <Link to="/messages" className="flex min-w-0 flex-1 flex-col items-center gap-1 py-1 text-slate-500 hover:text-white"><MessageCircle className="h-4 w-4" /><span className="text-[9px] font-semibold">Messages</span></Link>
          <Link to="/profile" search={{ handle: "", explore: false }} className="flex min-w-0 flex-1 flex-col items-center gap-1 py-1 text-cyan-200"><UserRound className="h-4 w-4" /><span className="text-[9px] font-semibold">Profile</span></Link>
        </div>
      </nav>
    </div>
  );
}

export function HubModulePage({ moduleId }: { moduleId: ModuleId }) {
  const hub = useHub();
  const { data, update } = hub;
  const [searchOpen, setSearchOpen] = useState(false);
  const module = allModules.find((item) => item.id === moduleId);
  const brand = moduleBranding[moduleId];
  if (!module || !brand) return <div className="p-6">Mini-app not found.</div>;
  const blocks: Record<ModuleId, ReactElement> = {
    tasks: <Tasks data={data} update={update} />,
    notes: <Notes data={data} update={update} searchOpen={searchOpen} />,
    budget: <Budget data={data} update={update} />,
    deals: <Deals data={data} update={update} />,
    tools: <QuickTools />,
    focus: <Focus data={data} update={update} />,
    workflow: <Workflow update={update} />,
  };
  return (
    <div className="mx-auto max-w-3xl">
      {moduleId === "notes" || moduleId === "tasks" || moduleId === "budget" || moduleId === "deals" || moduleId === "tools" || moduleId === "focus" || moduleId === "workflow" ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/70 px-2 py-2">
          <Link to="/hub" search={{}} className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-violet-300/40 bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-md shadow-violet-950/20 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 focus-visible:ring-offset-2"><ArrowLeft className="h-4 w-4 stroke-[2.75]" aria-hidden="true" /><span>Store</span></Link>
          <div className="flex items-center gap-1 rounded-full bg-muted/60 p-1">
            {moduleId === "budget" ? <span className="px-3 py-1 text-xs font-semibold">PesaVault</span> : moduleId === "deals" ? <span className="px-3 py-1 text-xs font-semibold text-amber-400">TrustSpot</span> : moduleId === "tools" ? <span className="px-3 py-1 text-xs font-semibold text-cyan-300">ShareTab</span> : moduleId === "focus" ? <span className="px-3 py-1 text-xs font-semibold text-violet-300">DeepPulse</span> : moduleId === "workflow" ? <span className="px-3 py-1 text-xs font-semibold text-indigo-300">TaskForge</span> : <><Link to="/hub" search={{ module: "notes" }} className={`rounded-full px-3 py-1 text-xs font-medium ${moduleId === "notes" ? "bg-violet-600 text-white shadow" : "text-muted-foreground"}`}>Notes</Link><Link to="/hub" search={{ module: "tasks" }} className={`rounded-full px-3 py-1 text-xs font-medium ${moduleId === "tasks" ? "bg-violet-600 text-white shadow" : "text-muted-foreground"}`}>Tasks</Link></>}
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={async () => {
              const result = await hub.syncNow();
              if (result.ok) toast.success(result.message);
              else toast.error(result.message);
            }} title={hub.syncMessage || ("Sync " + brand.name + " with your Nexora account")} aria-label={`Sync ${brand.name} now`} className="rounded-full border px-2.5 py-1.5 text-[11px] hover:bg-muted">
              <span className={hub.cloud === "error" ? "mr-1 text-rose-400" : hub.cloud === "synced" ? "mr-1 text-emerald-400" : "mr-1 text-amber-400"}>●</span>
              {hub.cloud === "synced" ? "Synced" : hub.cloud === "syncing" ? "Syncing" : hub.cloud === "error" ? "Issue" : "Device"}
            </button>
            {moduleId === "notes" && <Button size="icon" variant="ghost" aria-label="Search notes" onClick={() => setSearchOpen((v) => !v)}>{searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}</Button>}
          </div>
          {hub.syncMessage && <p role="status" className={`w-full text-right text-[10px] ${hub.cloud === "error" ? "text-rose-400" : "text-muted-foreground"}`}>{hub.syncMessage}</p>}
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-between gap-3">
            <Link to="/hub" search={{}} className="inline-flex items-center gap-2 rounded-xl border border-violet-300/40 bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2.5 text-sm font-bold text-white shadow-md shadow-violet-950/20 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 focus-visible:ring-offset-2"><ArrowLeft className="h-4 w-4 stroke-[2.75]" aria-hidden="true" /><span>Mini-App Store</span></Link>
            <DemoBadge className="normal-case tracking-normal">{hubSyncLabel(hub.cloud)}</DemoBadge>
          </div>
          <div className="mb-4 rounded-2xl border bg-card p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{brand.feature}</p>
            <h1 className="mt-1 text-2xl font-bold">{brand.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{brand.description}</p>
          </div>
        </>
      )}
      <Panel>{blocks[moduleId]}</Panel>
    </div>
  );
}

const brandAccent: Record<ModuleAccent, string> = {
  emerald: "text-emerald-400",
  cyan: "text-cyan-400",
  violet: "text-violet-400",
  indigo: "text-indigo-400",
  slate: "text-slate-300",
  amber: "text-amber-400",
};

function Title({
  children,
  badge,
  brandId,
}: {
  children: string;
  badge?: string;
  brandId?: ModuleId;
}) {
  const brand = brandId ? moduleBranding[brandId] : null;
  return (
    <div className="mb-3 flex items-center justify-between">
      <div>
        <h2 className={`font-display font-semibold ${brand ? brandAccent[brand.accent] : ""}`}>{brand?.name ?? children}</h2>
        {brand && <p className="text-xs text-muted-foreground">{brand.feature} · {brand.description}</p>}
      </div>
      {badge && <DemoBadge>{badge}</DemoBadge>}
    </div>
  );
}

function Notes({
  data,
  update,
  searchOpen,
}: {
  data: HubData;
  update: Update;
  searchOpen: boolean;
}) {
  const [t, setT] = useState("");
  const [title, setTitle] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "actionable" | "pinned" | "drafts" | "archived">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [openedNoteId, setOpenedNoteId] = useState<string | null>(null);
  const requestedNoteId = Route.useSearch().note;
  useEffect(() => { if (requestedNoteId) setOpenedNoteId(requestedNoteId); }, [requestedNoteId]);
  const items = extractTasks(t);
  const tags = extractTags(t);
  const allTags = [...new Set(data.notes.flatMap((note) => extractTags(note.text)))].sort();
  const activeNotes = data.notes.filter((note) => {
    if (filter === "archived") return !!note.archived;
    if (note.archived) return false;
    if (filter === "pinned" && !note.pinned) return false;
    if (filter === "drafts" && !note.draft) return false;
    if (filter === "actionable" && !extractTasks(note.text).length) return false;
    if (filter === "all" && note.draft) return false;
    return true;
  }).filter((note) => !query.trim() || `${note.title ?? ""} ${note.text}`.toLowerCase().includes(query.trim().toLowerCase()));

  const resetEditor = () => {
    setT("");
    setTitle("");
    setEditingId(null);
    setSelected([]);
  };
  const saveNote = (draft = false) => {
    if (!t.trim()) return;
    const noteTitle = title.trim() || t.trim().split("\n")[0].replace(/^#\s*/, "").slice(0, 72) || "Untitled note";
    const note = {
      id: editingId ?? newId(),
      title: noteTitle,
      text: t.trim(),
      at: Date.now(),
      pinned: editingId ? !!data.notes.find((n) => n.id === editingId)?.pinned : false,
      archived: false,
      draft,
    };
    update((d) => ({
      ...d,
      notes: editingId
        ? d.notes.map((n) => n.id === editingId ? { ...n, ...note } : n)
        : [note, ...d.notes],
    }));
    toast.success(draft ? "Draft saved" : editingId ? "Note updated" : "Note saved");
    resetEditor();
  };
  const editNote = (note: HubData["notes"][number]) => {
    setEditingId(note.id);
    setTitle(note.title ?? "");
    setT(note.text);
    setSelected([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggleChecklist = (noteId: string, lineIndex: number) => {
    update((d) => ({
      ...d,
      notes: d.notes.map((note) => {
        if (note.id !== noteId) return note;
        let index = -1;
        const text = note.text.split("\n").map((line) => {
          if (/^\s*[-*]\s*\[[ xX]\]/.test(line)) index += 1;
          if (index === lineIndex) return line.replace(/\[([ xX])\]/, (_, mark: string) => mark.trim() ? "[ ]" : "[x]");
          return line;
        }).join("\n");
        return { ...note, text };
      }),
    }));
  };
  const toggleSelected = (item: string) => setSelected((current) =>
    current.includes(item) ? current.filter((x) => x !== item) : [...current, item]
  );
  const extractSelected = () => {
    const tasks = selected.length ? selected : items;
    if (!tasks.length) return;
    update((d) => ({
      ...d,
      tasks: [...tasks.map((text) => ({ id: newId(), text, done: false, sourceNoteId: editingId ?? undefined, sourceNoteTitle: editingId ? (data.notes.find((note) => note.id === editingId)?.title ?? title) : undefined })), ...d.tasks],
    }));
    toast.success(`${tasks.length} tasks added to MindGrid Tasks`);
    setSelected([]);
  };
  const insertTemplate = (kind: string) => {
    const templates: Record<string, { title: string; text: string }> = {
      meeting: { title: "Meeting Notes", text: "## Meeting\nDate:\nAttendees:\n\n## Discussion\n- \n\n## Decisions\n- \n\n## Action items\n- [ ] " },
      standup: { title: "Daily Standup", text: "## Yesterday\n- \n\n## Today\n- [ ] \n\n## Blockers\n- " },
      brain: { title: "Brain Dump", text: "## Thoughts\n\n## Ideas\n- \n\n## Next actions\n- [ ] " },
      brief: { title: "Project Brief", text: "## Goal\n\n## Audience\n\n## Key points\n- \n\n## Next steps\n- [ ] " },
    };
    const template = templates[kind];
    if (template) { setTitle(template.title); setT(template.text); }
    setShowTemplates(false);
  };
  const applyCommand = (value: string) => {
    if (value.startsWith("/task ")) setT((current) => `${current}${current ? "\n" : ""}- [ ] ${value.slice(6)}`);
    else if (value === "/meeting") insertTemplate("meeting");
    else if (value === "/idea") { setTitle("Idea"); setT((current) => `${current}${current ? "\n" : ""}## Idea\n`); }
  };

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div><p className="text-sm font-semibold">Quick capture</p><p className="text-xs text-muted-foreground">Capture a thought. Turn it into a next action.</p></div>
        <Button type="button" variant="outline" size="sm" onClick={() => setShowTemplates((v) => !v)}>Templates</Button>
      </div>
      {searchOpen && <input aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, notes and tags…" className={input + " mb-3"} />}
      {showTemplates && (
        <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border p-2">
          <Button variant="outline" size="sm" onClick={() => insertTemplate("meeting")}>Meeting notes</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("standup")}>Daily standup</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("brain")}>Brain dump</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("brief")}>Project brief</Button>
        </div>
      )}
      <div className="rounded-2xl border bg-card p-3 shadow-sm">
        <input aria-label="Note title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional — generated from first line)" className={input + " mb-2 font-semibold"} />
        <textarea
          aria-label="Note"
          value={t}
          onChange={(e) => {
            setT(e.target.value);
          }}
          rows={5}
          placeholder="Write a thought… use #tags, @mentions, - bullets or - [ ] checklists."
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const command = t.split("\n").at(-1) ?? "";
              if (command.startsWith("/")) {
                e.preventDefault();
                setT((current) => current.split("\n").slice(0, -1).join("\n"));
                applyCommand(command);
              }
            }
          }}
          className={input + " resize-y"}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <VoiceButton onText={(value) => setT((current) => `${current}${current ? "\n" : ""}${value}`)} />
          <span className="text-xs text-muted-foreground">Voice to text</span>
          <span className="ml-auto text-xs text-muted-foreground">{t.trim() ? t.trim().split(/\s+/).length : 0} words</span>
        </div>
        {t && (
          <div className="mt-2 rounded-xl bg-muted/40 p-2 text-xs">
            <div className="flex flex-wrap gap-1">{tags.map((tag) => <span key={tag} className="rounded-full bg-background px-2 py-1">#{tag}</span>)}</div>
            {items.length > 0 && (
              <div className="mt-2 space-y-1">
                <p className="text-muted-foreground">{items.length} possible action items detected · choose what to send</p>
                {items.map((item) => <label key={item} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(item)} onChange={() => toggleSelected(item)} /><span>{item}</span></label>)}
              </div>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={!t.trim()} onClick={() => saveNote(false)}>{editingId ? "Update note" : "Save note"}</Button>
          <Button variant="outline" disabled={!t.trim()} onClick={() => saveNote(true)}>Save draft</Button>
          <Button variant="outline" disabled={!items.length} onClick={extractSelected}><Sparkles className="mr-1 h-4 w-4" />Extract actions ({selected.length || items.length})</Button>
          {editingId && <Button variant="ghost" onClick={resetEditor}>Cancel edit</Button>}
        </div>
      </div>

      <div className="my-4 flex gap-2 overflow-x-auto pb-1">
        {(["all", "actionable", "pinned", "drafts", "archived"] as const).map((value) => (
          <button key={value} type="button" onClick={() => setFilter(value)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${filter === value ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted"}`}>
            {value === "all" ? "All notes" : value === "actionable" ? "Actionable" : value === "pinned" ? "Pinned 📌" : value === "drafts" ? "Drafts" : "Archived"}
          </button>
        ))}
      </div>
      {allTags.length > 0 && <div className="mb-3 flex gap-2 overflow-x-auto pb-1">{allTags.map((tag) => <button key={tag} type="button" onClick={() => { setQuery(`#${tag}`); }} className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs">#{tag}</button>)}</div>}

      <div className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-2xl border p-2 sm:p-3">
        {openedNoteId ? (() => {
          const note = activeNotes.find((item) => item.id === openedNoteId);
          if (!note) return (
            <div className="space-y-3">
              <Button size="sm" onClick={() => setOpenedNoteId(null)} className="border border-violet-300/40 bg-gradient-to-r from-violet-600 to-indigo-600 font-semibold text-white shadow-sm hover:brightness-110 focus-visible:ring-2 focus-visible:ring-violet-300"><ArrowLeft className="mr-2 h-4 w-4 stroke-[2.75]" aria-hidden="true" />All notes</Button>
              <p className="text-sm text-muted-foreground">This note is no longer in the current list.</p>
            </div>
          );
          return (
            <article className="space-y-3">
              <Button size="sm" variant="outline" onClick={() => setOpenedNoteId(null)}>← All notes</Button>
              <div>
                <p className="text-xs text-muted-foreground">Note details</p>
                <h3 className="mt-1 text-lg font-semibold">{note.title || note.text.split("\n")[0].slice(0, 72) || "Untitled note"}</h3>
                <p className="mt-1 text-[11px] text-muted-foreground">{new Date(note.at).toLocaleString()}</p>
              </div>
              {extractTags(note.text).length > 0 && (
                <div className="flex flex-wrap gap-1">{extractTags(note.text).map((tag) => <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-[10px]">#{tag}</span>)}</div>
              )}
              <div className="whitespace-pre-wrap break-words rounded-xl bg-muted/30 p-3 text-sm leading-relaxed">
                {note.text.split("\n").map((line, index) => {
                  const match = line.match(/^\s*[-*]\s*\[([ xX])\]\s*(.*)$/);
                  if (!match) return <p key={index}>{line || "\u00a0"}</p>;
                  return <label key={index} className="flex items-start gap-2 py-0.5">
                    <input type="checkbox" checked={match[1].toLowerCase() === "x"} onChange={() => toggleChecklist(note.id, note.text.split("\n").slice(0, index + 1).filter((row) => /^\s*[-*]\s*\[[ xX]\]/.test(row)).length - 1)} className="mt-1" />
                    <span className={match[1].toLowerCase() === "x" ? "text-muted-foreground line-through" : ""}>{match[2]}</span>
                  </label>;
                })}
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button size="sm" onClick={() => { editNote(note); setOpenedNoteId(null); }}> <Pencil className="mr-1 h-4 w-4" /> Edit note</Button>
                <Button size="sm" variant="outline" onClick={() => update((d) => ({ ...d, notes: d.notes.map((n) => n.id === note.id ? { ...n, pinned: !n.pinned } : n) }))}>{note.pinned ? "Unpin" : "Pin"} note</Button>
              </div>
            </article>
          );
        })() : (
          <div className="space-y-2">
            <p className="px-1 pb-1 text-xs text-muted-foreground">Saved notes · select a numbered title to open it</p>
            {activeNotes.map((note, index) => (
              <div key={note.id} className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-sm font-semibold tabular-nums text-primary">{index + 1}</span>
                <button type="button" onClick={() => setOpenedNoteId(note.id)} className="min-w-0 flex-1 text-left text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
                  <span className="block truncate">{note.title || note.text.split("\n")[0].slice(0, 72) || "Untitled note"}</span>
                  <span className="mt-1 block text-[11px] font-normal text-muted-foreground">{new Date(note.at).toLocaleString()}{note.pinned ? " · 📌 Pinned" : ""}</span>
                </button>
                <Button size="icon" variant="ghost" aria-label={`Edit ${note.title || "note"}`} onClick={() => editNote(note)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${note.title || "note"}`} onClick={() => {
                  update((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== note.id) }));
                  toast("Note deleted", { action: { label: "Undo", onClick: () => update((d) => ({ ...d, notes: [note, ...d.notes] })) } });
                }}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            {!activeNotes.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No notes in this view yet. Capture your first thought above.</p>}
          </div>
        )}
      </div>
    </>
  );
}

function Budget({ data, update }: { data: HubData; update: Update }) {
  const [tab, setTab] = useState<"subscriptions" | "split" | "history">("subscriptions");
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState(""); const [amt, setAmt] = useState("");
  const [cycle, setCycle] = useState<Cycle>("monthly"); const [start, setStart] = useState("");
  const [category, setCategory] = useState("other"); const [trial, setTrial] = useState(false);
  const [receipt, setReceipt] = useState(""); const [pasteOpen, setPasteOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null); const [annual, setAnnual] = useState(false);
  const [total, setTotal] = useState(""); const [tip, setTip] = useState("0"); const [fee, setFee] = useState("0");
  const [names, setNames] = useState("Person 1, Person 2"); const [customShares, setCustomShares] = useState("");
  const [shareMode, setShareMode] = useState<"equal" | "custom">("equal");
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  type RichSub = typeof data.subs[number] & { category?: string; paused?: boolean; trial?: boolean; trialChargeDate?: string };
  const subs = data.subs as RichSub[];
  const active = subs.filter((s) => !s.paused);
  const monthly = active.reduce((sum, s) => sum + monthlyCost(s.amount, s.cycle), 0);
  const yearly = monthly * 12;
  const dueItems = today ? active.map((s) => ({ sub: s, date: nextRenewal(s.trial && s.trialChargeDate ? s.trialChargeDate : s.start, s.cycle, today) })).sort((a, b) => a.date.getTime() - b.date.getTime()) : [];
  const nextDays = dueItems.length && today ? daysUntil(dueItems[0].date, today) : null;
  const dueSoon = dueItems.filter((x) => daysUntil(x.date, today!) <= (x.sub.trial ? 1 : 3));
  const categoryTotals = active.reduce<Record<string, number>>((a, s) => { const k = s.category || "other"; a[k] = (a[k] || 0) + monthlyCost(s.amount, s.cycle); return a; }, {});
  const categoryMeta: Record<string, { icon: string; color: string; label: string }> = {
    fitness: { icon: "🏋️", color: "bg-emerald-500/15 text-emerald-300", label: "Fitness" },
    education: { icon: "🎓", color: "bg-violet-500/15 text-violet-300", label: "Education" },
    streaming: { icon: "🎬", color: "bg-rose-500/15 text-rose-300", label: "Streaming" },
    utilities: { icon: "⚡", color: "bg-amber-500/15 text-amber-300", label: "Utilities" },
    other: { icon: "🔁", color: "bg-slate-500/15 text-slate-300", label: "Other" },
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault(); const amount = Number(amt);
    if (!name.trim() || !(amount > 0) || !start) { toast.error("Enter a name, amount and next billing date."); return; }
    update((d) => ({ ...d, subs: [...d.subs, { id: newId(), name: name.trim(), amount, cycle, start, category, paused: false, trial, trialChargeDate: trial ? start : undefined }] }));
    setName(""); setAmt(""); setStart(""); setCategory("other"); setTrial(false); setFormOpen(false); toast.success("Subscription added");
  };
  const parseReceipt = () => {
    const amount = receipt.match(/(?:KES|KSh)\s?([\d,]+(?:\.\d{1,2})?)/i) || receipt.match(/([\d,]+(?:\.\d{1,2})?)\s?(?:KES|KSh)/i);
    const merchant = receipt.match(/(?:to|at|paid to|merchant)\s+([A-Za-z0-9 &.'-]{2,40})/i);
    const date = receipt.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (amount) setAmt(amount[1].replace(/,/g, ""));
    if (merchant) setName(merchant[1].trim());
    if (date) setStart(date[1]);
    if (amount || merchant) toast.success("Extracted details — review them before saving."); else toast.error("No amount or merchant detected.");
    setPasteOpen(false);
  };
  const markPaid = (s: RichSub) => {
    if (!today) return;
    const next = nextRenewal(s.trial && s.trialChargeDate ? s.trialChargeDate : s.start, s.cycle, today);
    if (s.cycle === "weekly") next.setDate(next.getDate() + 7); else if (s.cycle === "monthly") next.setMonth(next.getMonth() + 1); else next.setFullYear(next.getFullYear() + 1);
    const date = next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0") + "-" + String(next.getDate()).padStart(2, "0");
    update((d) => ({ ...d, subs: d.subs.map((x) => x.id === s.id ? { ...x, start: date, trialChargeDate: s.trial ? date : x.trialChargeDate } : x), paymentHistory: [...(d.paymentHistory || []), { id: newId(), subscriptionId: s.id, name: s.name, amount: s.amount, paidAt: new Date().toISOString() }] }));
    toast.success(s.name + " marked paid. Next cycle scheduled.");
  };
  const splitTotal = Number(total) * (1 + (Number(tip) + Number(fee)) / 100);
  const splitNames = names.split(",").map((x) => x.trim()).filter(Boolean);
  const shares = splitBill(splitTotal, Math.max(1, splitNames.length));
  const manual = customShares.split(",").map((x) => Number(x.trim())).filter(Number.isFinite);
  const valid = shareMode === "equal" ? shares.length > 0 : manual.length > 0 && Math.abs(manual.reduce((a, b) => a + b, 0) - splitTotal) < .011;
  const shareText = "Nexora bill split: Total " + fmtKES(splitTotal) + ". " + (shareMode === "equal" ? shares.map((v, i) => (splitNames[i] || ("Person " + (i + 1))) + ": " + fmtKES(v)).join(" · ") : manual.map((v, i) => (splitNames[i] || ("Person " + (i + 1))) + ": " + fmtKES(v)).join(" · ")) + " — Pay via M-Pesa.";
  const copySplit = async () => { try { await navigator.clipboard.writeText(shareText); toast.success("Split copied. Share it in Nexora Messages."); } catch { toast.error("Copy isn't available here."); } };
  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-2xl border border-emerald-900/40 bg-gradient-to-br from-[#064E3B] to-[#111827] p-4 text-white shadow-lg">
        <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-emerald-100/70">Monthly recurring</p><p className="mt-1 text-2xl font-bold tabular-nums">{fmtKES(annual ? yearly : monthly)}<span className="ml-1 text-xs font-medium text-emerald-100/70">/{annual ? "yr" : "mo"}</span></p><button type="button" onClick={() => setAnnual((v) => !v)} className="mt-1 text-[11px] text-emerald-100 underline">{annual ? "Show monthly" : "Show yearly cost"}</button></div><Button size="sm" className="shrink-0 bg-emerald-300 text-emerald-950 hover:bg-emerald-200" onClick={() => setFormOpen(true)}>＋ Add</Button></div>
        <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-2"><span className="text-xs text-emerald-50/80">Next up</span><span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold">{nextDays === null ? "No upcoming bills" : nextDays === 0 ? "Due today" : "Next bill in " + nextDays + " days"}</span></div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/15">{Object.entries(categoryTotals).map(([k, v]) => <span key={k} className={k === "fitness" ? "bg-emerald-400" : k === "education" ? "bg-violet-400" : k === "streaming" ? "bg-rose-400" : k === "utilities" ? "bg-amber-400" : "bg-slate-400"} style={{ width: (monthly ? v / monthly * 100 : 0) + "%" }} />)}</div>
        <p className="mt-1 text-right text-[10px] text-emerald-100/65">{active.length} active recurring item{active.length === 1 ? "" : "s"}</p>
      </section>
      {dueSoon.length > 0 && <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"><p className="mb-2 text-xs font-semibold text-amber-300">⚠ Payment coming up</p>{dueSoon.map(({ sub, date }) => <div key={sub.id} className="flex flex-wrap items-center gap-2 border-t border-amber-500/15 py-2 first:border-0"><span className="min-w-0 flex-1 text-xs">{sub.name} · {daysUntil(date, today!) === 0 ? "Due today" : sub.trial ? "Trial charge tomorrow" : "Due in " + daysUntil(date, today!) + "d"}</span><Button size="sm" className="h-7" onClick={() => markPaid(sub)}>Mark paid</Button><Button size="sm" variant="ghost" className="h-7 text-amber-200" onClick={() => update((d) => ({ ...d, subs: d.subs.map((x) => x.id === sub.id ? { ...x, start: date.getFullYear() + "-" + String(date.getMonth()+1).padStart(2,"0") + "-" + String(date.getDate()+1).padStart(2,"0") } : x) }))}>Snooze 1 day</Button></div>)}</section>}
      <div className="flex rounded-full bg-muted/70 p-1">{([["subscriptions", "Subscriptions (" + subs.length + ")"], ["split", "Split Bill"], ["history", "History"]] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setTab(id)} className={"flex-1 rounded-full px-2 py-2 text-xs font-semibold " + (tab === id ? "bg-background text-foreground shadow" : "text-muted-foreground")}>{label}</button>)}</div>
      {tab === "subscriptions" && <div className="space-y-2">{subs.map((s) => {
        const meta = categoryMeta[s.category || "other"] || categoryMeta.other; const due = today ? nextRenewal(s.trial && s.trialChargeDate ? s.trialChargeDate : s.start, s.cycle, today) : null; const days = due && today ? daysUntil(due, today) : 99;
        const countdown = days <= 3 ? "bg-amber-500/15 text-amber-300" : days <= 14 ? "bg-violet-500/15 text-violet-300" : "bg-slate-500/15 text-slate-300";
        return <article key={s.id} className={"rounded-xl border p-3 " + (s.paused ? "opacity-60" : "bg-card")}><div className="flex items-center gap-3"><span className={"grid h-9 w-9 shrink-0 place-items-center rounded-xl text-lg " + meta.color}>{meta.icon}</span><button type="button" onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold">{s.name}</span><span className="block text-[11px] text-muted-foreground">{fmtKES(s.amount)} / {s.cycle} · {meta.label}{s.trial ? " · Free trial" : ""}</span></button><span className={"shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold " + countdown}>{s.paused ? "Paused" : due ? days === 0 ? "Today" : "in " + days + "d" : "—"}</span><button type="button" aria-label={"More actions for " + s.name} onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">⋮</button></div>
          {expanded === s.id && <div className="mt-3 flex flex-wrap gap-2 border-t pt-2">{!s.paused && <Button size="sm" onClick={() => markPaid(s)}>✓ Mark paid</Button>}<Button size="sm" variant="outline" onClick={() => update((d) => ({ ...d, subs: d.subs.map((x) => x.id === s.id ? { ...x, paused: !x.paused } : x) }))}>{s.paused ? "Resume" : "Pause"}</Button><Button size="sm" variant="outline" onClick={() => { setName(s.name); setAmt(String(s.amount)); setCycle(s.cycle); setStart(s.start); setCategory(s.category || "other"); setTrial(!!s.trial); update((d) => ({ ...d, subs: d.subs.filter((x) => x.id !== s.id) })); setFormOpen(true); }}>Edit</Button><Button size="sm" variant="ghost" className="text-rose-400" onClick={() => update((d) => ({ ...d, subs: d.subs.filter((x) => x.id !== s.id) }))}>Delete</Button></div>}
        </article>;
      })}{!subs.length && <div className="rounded-xl border border-dashed p-6 text-center"><p className="text-sm font-semibold">No subscriptions yet</p><p className="mt-1 text-xs text-muted-foreground">Add your first recurring bill to see your monthly spend.</p><Button size="sm" className="mt-3" onClick={() => setFormOpen(true)}>＋ Add subscription</Button></div>}</div>}
      {tab === "split" && <section className="space-y-3 rounded-xl border bg-card p-3"><div><h2 className="text-sm font-semibold">Split a bill fairly</h2><p className="text-xs text-muted-foreground">Calculator only — no money moves.</p></div><label className="block text-xs font-medium">Bill total (KES)<input aria-label="Bill total in KES" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g. 2,500" className={input + " mt-1"} /></label><div className="grid grid-cols-2 gap-2"><label className="text-xs font-medium">Tip (%)<input aria-label="Tip percent" type="number" min="0" value={tip} onChange={(e) => setTip(e.target.value)} className={input + " mt-1"} /></label><label className="text-xs font-medium">Fee (%)<input aria-label="Fee percent" type="number" min="0" value={fee} onChange={(e) => setFee(e.target.value)} className={input + " mt-1"} /></label></div><label className="block text-xs font-medium">People (names separated by commas)<input aria-label="Participant names" value={names} onChange={(e) => setNames(e.target.value)} className={input + " mt-1"} /></label><div className="flex gap-2"><Button size="sm" variant={shareMode === "equal" ? "default" : "outline"} onClick={() => setShareMode("equal")}>Equal split</Button><Button size="sm" variant={shareMode === "custom" ? "default" : "outline"} onClick={() => setShareMode("custom")}>Custom shares</Button></div>{shareMode === "custom" && <label className="block text-xs font-medium">Custom shares in KES (comma separated)<input aria-label="Custom shares" value={customShares} onChange={(e) => setCustomShares(e.target.value)} placeholder="1000, 1500" className={input + " mt-1"} /></label>}{Number(total) > 0 && <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Total including tip and fee</p><p className="text-xl font-bold">{fmtKES(splitTotal)}</p>{valid ? (shareMode === "equal" ? shares : manual).map((v, i) => <p key={i} className="flex justify-between border-t py-1 text-xs"><span>{splitNames[i] || "Person " + (i+1)}</span><strong>{fmtKES(v)}</strong></p>) : <p className="mt-2 text-xs text-amber-400">Custom shares must add up to the total.</p>}</div>}<div className="flex flex-wrap gap-2"><Button size="sm" disabled={!valid || !(Number(total) > 0)} onClick={() => void copySplit()}>Copy split</Button><Button size="sm" variant="outline" disabled={!valid || !(Number(total) > 0)} onClick={() => { if (navigator.share) void navigator.share({ title: "Nexora bill split", text: shareText }).catch(() => undefined); else void copySplit(); }}>Share</Button><Link to="/messages" className="inline-flex h-9 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted">Open Nexora Messages</Link></div></section>}
      {tab === "history" && <div className="space-y-2">{(data.paymentHistory || []).slice().reverse().map((p) => <div key={p.id} className="flex items-center justify-between rounded-xl border p-3"><div><p className="text-sm font-medium">{p.name}</p><p className="text-[11px] text-muted-foreground">{new Date(p.paidAt).toLocaleDateString()}</p></div><strong className="text-sm">{fmtKES(p.amount)}</strong></div>)}{!(data.paymentHistory || []).length && <p className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">Payments marked paid appear here.</p>}</div>}
      {formOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setFormOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="pesavault-add-title" className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border bg-background p-4 shadow-2xl sm:rounded-2xl"><div className="mb-3 flex items-center justify-between"><div><h2 id="pesavault-add-title" className="font-semibold">Add recurring bill</h2><p className="text-xs text-muted-foreground">Add details only when needed.</p></div><Button size="icon" variant="ghost" aria-label="Close form" onClick={() => setFormOpen(false)}>×</Button></div><form onSubmit={save} className="grid grid-cols-2 gap-3"><label className="col-span-2 text-xs font-medium">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gym membership" className={input + " mt-1"} /></label><label className="text-xs font-medium">Amount (KES)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1,000" className={input + " mt-1"} /></label><label className="text-xs font-medium">Cycle<select value={cycle} onChange={(e) => setCycle(e.target.value as Cycle)} className={input + " mt-1"}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label><label className="text-xs font-medium">Category<select value={category} onChange={(e) => setCategory(e.target.value)} className={input + " mt-1"}><option value="other">Other</option><option value="fitness">Fitness</option><option value="education">Education</option><option value="streaming">Streaming</option><option value="utilities">Utilities</option></select></label><label className="text-xs font-medium">Next billing date<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={input + " mt-1"} /></label><label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />Free trial (warning one day before charge)</label><div className="col-span-2 rounded-xl border border-dashed p-3"><button type="button" className="text-xs font-semibold text-emerald-400" onClick={() => setPasteOpen((v) => !v)}>＋ Paste M-Pesa / receipt SMS</button>{pasteOpen && <div className="mt-2 space-y-2"><textarea value={receipt} onChange={(e) => setReceipt(e.target.value)} rows={3} placeholder="Paste M-Pesa confirmation SMS" className={input} /><Button type="button" size="sm" variant="outline" onClick={parseReceipt}>Extract details</Button><p className="text-[10px] text-muted-foreground">Review before saving. Nothing is sent to M-Pesa.</p></div>}</div><div className="col-span-2 flex gap-2"><Button type="button" variant="outline" className="flex-1" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit" className="flex-1">Save subscription</Button></div></form></section></div>}
    </div>
  );
}
const starterDeals: TrustListing[] = [
  { id: "sample-java-coffee", title: "Two-for-one coffee", provider: "Java House", city: "Nairobi", area: "CBD", category: "Food & Deals", price: "KES 450", offer: "2 FOR 1", label: "sample", description: "Sample offer card. Confirm availability and terms with the provider before visiting." },
  { id: "sample-fixit-screen", title: "Phone screen repair", provider: "FixIt Westlands", city: "Nairobi", area: "Westlands", category: "Tech & Repair", price: "From KES 1,500", offer: "15% OFF", label: "sample", description: "Sample repair listing. Price and offer are illustrative and have not been confirmed." },
  { id: "sample-ferry-lunch", title: "Ferry-side lunch special", provider: "Old Town Café", city: "Mombasa", area: "Old Town / Ferry side", category: "Food & Deals", price: "KES 350", offer: "LUNCH DEAL", label: "sample", description: "Sample lunch offer. Ask the café to confirm current availability, hours and terms." },
  { id: "sample-pipepro", title: "Plumber callout service", provider: "PipePro", city: "Kisumu", area: "Kisumu Central", category: "Home Services", price: "Contact for quote", offer: "SERVICE", label: "sample", description: "Sample home-service listing. Provider identity and service coverage have not been checked." },
  { id: "sample-nakuru-walks", title: "Local art walk", provider: "Nakuru Walks", city: "Nakuru", area: "Nakuru Town", category: "Student & Local", price: "KES 500", offer: "LOCAL PICK", label: "sample", description: "Sample community activity. Confirm dates, meeting point and price before making plans." },
];
const trustCategories = ["All", "Food & Deals", "Tech & Repair", "Home Services", "Student & Local"] as const;

function Deals({ data, update }: { data: HubData; update: Update }) {
  const [category, setCategory] = useState<string>("All");
  const [query, setQuery] = useState("");
  const [hideSamples, setHideSamples] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [details, setDetails] = useState<TrustListing | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  const [locationStatus, setLocationStatus] = useState("");
  const [form, setForm] = useState({ title: "", provider: "", city: data.city, area: "", category: "Food & Deals", price: "", offer: "", description: "" });
  const listings = data.trustListings?.length ? data.trustListings : starterDeals;
  const savedIds = data.savedTrustListings ?? [];
  const filtered = listings.filter((item) => item.city === data.city && (category === "All" || item.category === category) && (!hideSamples || item.label !== "sample") && (!savedOnly || savedIds.includes(item.id)) && (!query.trim() || [item.title, item.provider, item.area, item.category].join(" ").toLowerCase().includes(query.trim().toLowerCase())));
  const saveListing = (id: string) => update((d) => ({ ...d, savedTrustListings: (d.savedTrustListings ?? []).includes(id) ? (d.savedTrustListings ?? []).filter((saved) => saved !== id) : [...(d.savedTrustListings ?? []), id] }));
  const shareListing = async (item: TrustListing) => {
    const message = `${item.title} — ${item.provider}\n${item.city} · ${item.area}\n${item.offer || item.price}\nTrustSpot: ${item.label === "sample" ? "DEMO LISTING" : "COMMUNITY POSTED"}`;
    try {
      if (navigator.share) await navigator.share({ title: item.title, text: message });
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(message); toast.success("Listing details copied to share"); }
      else toast.error("Sharing isn't available in this browser.");
    } catch (error) { if (error instanceof Error && error.name !== "AbortError") toast.error("Could not share this listing."); }
  };
  const locate = () => {
    if (!navigator.geolocation) { setLocationStatus("Location isn't supported here. Choose your town from the list."); return; }
    setLocationStatus("Updating nearby listings…");
    navigator.geolocation.getCurrentPosition(
      () => setLocationStatus("Location received. Choose the closest town below to browse listings."),
      (error) => setLocationStatus(error.code === 1 ? "Location permission was declined. You can still choose a town." : "Couldn't get your location. Choose a town instead."),
      { timeout: 8000, maximumAge: 60000 },
    );
  };
  const submitListing = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.title.trim() || !form.provider.trim() || !form.area.trim()) return;
    const item: TrustListing = { id: newId(), title: form.title.trim(), provider: form.provider.trim(), city: form.city, area: form.area.trim(), category: form.category, price: form.price.trim() || "Ask provider", offer: form.offer.trim(), label: "community", description: form.description.trim() || "Community-posted listing. Details have not been independently verified.", createdAt: new Date().toISOString() };
    update((d) => ({ ...d, trustListings: [item, ...(d.trustListings ?? starterDeals)] }));
    setPostOpen(false);
    setForm({ title: "", provider: "", city: data.city, area: "", category: "Food & Deals", price: "", offer: "", description: "" });
    toast.success("Community listing posted. It is not verified.");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border bg-background px-3 py-2"><MapPin className="h-4 w-4 shrink-0 text-amber-400" /><span className="sr-only">Town or city</span><select aria-label="Town or city" value={data.city} onChange={(e) => update((d) => ({ ...d, city: e.target.value }))} className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none">{["Nairobi", "Mombasa", "Machakos", "Kisumu", "Nakuru", "Eldoret", "Thika", "Nyeri", "Meru", "Kakamega", "Malindi", "Kitale"].map((city) => <option key={city}>{city}</option>)}</select></label>
        <Button type="button" size="sm" variant="outline" onClick={locate}><MapPin className="mr-1 h-4 w-4" />Use GPS</Button>
        <Button type="button" size="sm" onClick={() => { setForm((f) => ({ ...f, city: data.city })); setPostOpen(true); }}>+ Post</Button>
      </div>
      {locationStatus && <p role="status" className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{locationStatus}</p>}
      <label className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2"><Search className="h-4 w-4 text-muted-foreground" /><span className="sr-only">Search local listings</span><input aria-label="Search local listings" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search food, repair, tech, services…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />{query && <button type="button" onClick={() => setQuery("")} className="text-xs text-muted-foreground">Clear</button>}</label>
      <div className="flex gap-2 overflow-x-auto pb-1">{trustCategories.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${category === item ? "border-amber-400 bg-amber-400/10 text-amber-300" : "text-muted-foreground hover:bg-muted"}`}>{item}</button>)}</div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <button type="button" onClick={() => setHideSamples((v) => !v)} className={hideSamples ? "font-semibold text-amber-300" : "text-muted-foreground"}>{hideSamples ? "✓ Hiding demo listings" : "Hide demo listings"}</button>
        <button type="button" onClick={() => setSavedOnly((v) => !v)} className={savedOnly ? "font-semibold text-amber-300" : "text-muted-foreground"}>{savedOnly ? "★ Saved listings" : "☆ Saved"}</button>
        <button type="button" onClick={() => setDetails({ id: "trust-labels", title: "How trust labels work", provider: "TrustSpot", city: data.city, area: "Nexora", category: "Information", price: "", offer: "", label: "sample", description: "DEMO LISTING: illustrative content used to preview the interface. COMMUNITY POSTED: submitted by a Nexora user; not independently checked. BUSINESS CLAIMED: a business has requested control of its listing, but the claim alone is not proof of identity or offer accuracy. VERIFIED DEAL: only use this label after Nexora has completed and recorded its defined verification checks." })} className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">ⓘ How trust labels work</button>
      </div>
      <div className="space-y-2">
        {filtered.map((item) => <article key={item.id} className="rounded-2xl border bg-card p-3 shadow-sm">
          <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-xl">{item.category === "Food & Deals" ? "🍽️" : item.category === "Tech & Repair" ? "🛠️" : item.category === "Home Services" ? "🏠" : "🎓"}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold leading-snug">{item.title}</h3>{(item.offer || item.price) && <span className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-400">{item.offer || item.price}</span>}</div><p className="mt-1 text-sm text-muted-foreground">{item.provider} · {item.area}</p><div className="mt-2 flex flex-wrap items-center gap-2"><span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${item.label === "sample" ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-slate-400/40 bg-slate-400/10 text-slate-300"}`}>{item.label === "sample" ? "DEMO LISTING" : "COMMUNITY POSTED"}</span><span className="text-[10px] text-muted-foreground">{item.city} · {item.category}</span></div></div></div>
          <div className="mt-3 flex items-center justify-between border-t pt-2"><button type="button" onClick={() => saveListing(item.id)} className="rounded-lg px-2 py-1.5 text-xs hover:bg-muted" aria-pressed={savedIds.includes(item.id)}>{savedIds.includes(item.id) ? "★ Saved" : "☆ Save"}</button><button type="button" onClick={() => void shareListing(item)} className="rounded-lg px-2 py-1.5 text-xs hover:bg-muted">↗ Share</button><button type="button" onClick={() => setDetails(item)} className="rounded-lg px-2 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-400/10">View details →</button></div>
        </article>)}
        {!filtered.length && <div className="rounded-2xl border border-dashed p-5 text-center"><p className="font-semibold">No listings match this view yet</p><p className="mt-1 text-xs text-muted-foreground">Try another town or category, or add a local listing to help the community.</p><div className="mt-3 flex justify-center gap-2"><Button size="sm" variant="outline" onClick={() => { setCategory("All"); setQuery(""); setHideSamples(false); setSavedOnly(false); }}>Reset filters</Button><Button size="sm" onClick={() => { setForm((f) => ({ ...f, city: data.city })); setPostOpen(true); }}>Submit listing</Button></div></div>}
      </div>
      {details && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetails(null); }}><section role="dialog" aria-modal="true" aria-labelledby="trustspot-detail-title" className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs text-muted-foreground">TrustSpot listing details</p><h3 id="trustspot-detail-title" className="mt-1 text-lg font-bold">{details.title}</h3></div><button type="button" onClick={() => setDetails(null)} className="rounded-lg border px-2 py-1 text-sm">Close</button></div><p className="mt-2 text-sm text-muted-foreground">{details.provider} · {details.area} · {details.city}</p><p className="mt-3 text-sm leading-relaxed">{details.description}</p><div className="mt-3 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground"><p className="font-semibold text-foreground">Trust status</p><p className="mt-1">{details.label === "sample" ? "Demo listing — illustrative information only." : "Community posted — not independently verified."}</p></div>{details.id !== "trust-labels" && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => { toast("Report received locally. Moderation review is not connected yet."); setDetails(null); }}>Report outdated or inaccurate</Button>}</section></div>}
      {postOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setPostOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="trustspot-post-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl"><div className="mb-3 flex items-center justify-between"><div><p className="text-xs text-muted-foreground">Help people discover local places</p><h3 id="trustspot-post-title" className="text-lg font-bold">Post a local listing</h3></div><button type="button" onClick={() => setPostOpen(false)} className="rounded-lg border px-2 py-1 text-sm">Close</button></div>
        <form onSubmit={submitListing} className="grid grid-cols-2 gap-3">
          <label className="col-span-2 space-y-1 text-xs font-medium">Listing title<input required maxLength={90} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={input} placeholder="e.g. Laptop repair service" /></label>
          <label className="col-span-2 space-y-1 text-xs font-medium">Business / provider<input required maxLength={80} value={form.provider} onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value }))} className={input} placeholder="Provider name" /></label>
          <label className="space-y-1 text-xs font-medium">Town<select value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} className={input}>{["Nairobi", "Mombasa", "Machakos", "Kisumu", "Nakuru", "Eldoret", "Thika", "Nyeri", "Meru", "Kakamega", "Malindi", "Kitale"].map((city) => <option key={city}>{city}</option>)}</select></label>
          <label className="space-y-1 text-xs font-medium">Area / neighbourhood<input required maxLength={80} value={form.area} onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))} className={input} placeholder="e.g. CBD" /></label>
          <label className="col-span-2 space-y-1 text-xs font-medium">Category<select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} className={input}>{trustCategories.slice(1).map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="space-y-1 text-xs font-medium">Price<input maxLength={40} value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} className={input} placeholder="e.g. KES 500" /></label>
          <label className="space-y-1 text-xs font-medium">Offer<input maxLength={40} value={form.offer} onChange={(e) => setForm((f) => ({ ...f, offer: e.target.value }))} className={input} placeholder="e.g. 10% OFF" /></label>
          <label className="col-span-2 space-y-1 text-xs font-medium">Details / terms<textarea rows={3} maxLength={500} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={input} placeholder="Describe the service, offer and any conditions." /></label>
          <p className="col-span-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-300">This will be labelled COMMUNITY POSTED. It will not be shown as verified.</p>
          <div className="col-span-2 flex gap-2"><Button type="button" variant="outline" className="flex-1" onClick={() => setPostOpen(false)}>Cancel</Button><Button type="submit" className="flex-1">Post listing</Button></div>
        </form>
      </section></div>}
    </div>
  );
}

type ShareHistory = { id: string; createdAt: string; total: number; participants: { name: string; amount: number; paid: boolean }[]; receipt: string };

function QuickTools() {
  const [mode, setMode] = useState<"quick" | "items" | "group">("quick");
  const [splitMode, setSplitMode] = useState<"equal" | "exact" | "percent">("equal");
  const [bill, setBill] = useState("");
  const [tip, setTip] = useState("10");
  const [people, setPeople] = useState(["You", "Person 2"]);
  const [exact, setExact] = useState<string[]>(["", ""]);
  const [percent, setPercent] = useState<number[]>([50, 50]);
  const [roundTo, setRoundTo] = useState<"none" | "10" | "50">("none");
  const [items, setItems] = useState<{ id: string; name: string; amount: string; assigned: number[] }[]>([]);
  const [itemName, setItemName] = useState("");
  const [itemAmount, setItemAmount] = useState("");
  const [groupRows, setGroupRows] = useState<{ id: string; label: string; amount: string }[]>([]);
  const [groupLabel, setGroupLabel] = useState("");
  const [groupAmount, setGroupAmount] = useState("");
  const [payTo, setPayTo] = useState("");
  const [payType, setPayType] = useState("Phone");
  const [payNumber, setPayNumber] = useState("");
  const [history, setHistory] = useState<ShareHistory[]>(() => {
    try { return typeof window === "undefined" ? [] : JSON.parse(localStorage.getItem("nexora.sharetap.history") || "[]"); } catch { return []; }
  });
  const [showHistory, setShowHistory] = useState(false);
  useEffect(() => { try { localStorage.setItem("nexora.sharetap.history", JSON.stringify(history.slice(0, 10))); } catch { /* local storage unavailable */ } }, [history]);

  const subtotal = mode === "items" ? items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) : mode === "group" ? groupRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) : Number(bill) || 0;
  const fee = subtotal * Math.max(0, Number(tip) || 0) / 100;
  const total = subtotal + fee;
  const itemShares = people.map((_, index) => items.reduce((sum, item) => item.assigned.includes(index) ? sum + (Number(item.amount) || 0) / item.assigned.length : sum, 0));
  const exactValues = people.map((_, index) => Number(exact[index]) || 0);
  const rawShares = mode === "items" ? itemShares.map((amount) => subtotal ? amount * total / subtotal : 0) : mode === "quick" && splitMode === "exact" ? exactValues : mode === "quick" && splitMode === "percent" ? percent.map((value) => total * value / 100) : people.map(() => total / Math.max(1, people.length));
  const amounts = rawShares.map((amount) => roundTo === "none" ? Math.round(amount * 100) / 100 : Math.round(amount / Number(roundTo)) * Number(roundTo));
  const validExact = mode !== "quick" || splitMode !== "exact" || Math.abs(exactValues.reduce((a, b) => a + b, 0) - total) < 0.011;
  const valid = subtotal > 0 && (mode === "items" ? items.length > 0 && items.every((item) => item.assigned.length > 0) : mode === "group" ? groupRows.length > 0 : validExact);
  const money = (amount: number) => fmtKES(Math.max(0, amount));
  const receipt = ["NEXORA · ShareTab", ...people.map((name, index) => name + ": " + money(amounts[index] || 0)), "Subtotal: " + money(subtotal), "Tip / service fee (" + (Number(tip) || 0) + "%): " + money(fee), "Total: " + money(total), mode === "items" ? "Items: " + items.map((item) => item.name + " " + money(Number(item.amount) || 0) + " → " + item.assigned.map((index) => people[index]).join(", ")).join("; ") : "", mode === "group" ? "Group expenses: " + groupRows.map((row) => row.label + " " + money(Number(row.amount) || 0)).join("; ") : "", payTo || payNumber ? "Pay to: " + payTo + " · " + payType + ": " + payNumber : ""].filter(Boolean).join("\n");

  const setPeopleCount = (count: number) => {
    const next = Math.max(1, Math.min(20, count));
    setPeople((current) => Array.from({ length: next }, (_, index) => current[index] || (index === 0 ? "You" : "Person " + (index + 1))));
    setExact((current) => Array.from({ length: next }, (_, index) => current[index] || ""));
    setPercent(Array.from({ length: next }, () => 100 / next));
    setItems((current) => current.map((item) => ({ ...item, assigned: item.assigned.filter((index) => index < next) })));
  };
  const changePercent = (index: number, value: number) => setPercent((current) => current.map((_, i) => i === index ? value : current.length > 1 ? (100 - value) / (current.length - 1) : 0));
  const copyReceipt = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success("Receipt copied. Open Nexora Messages and paste it into your chat."); }
    catch { toast.error("Clipboard access is unavailable in this browser."); }
  };
  const saveSplit = () => {
    if (!valid || !validExact) { toast.error("Check the bill and participant amounts first."); return; }
    setHistory((current) => [{ id: newId(), createdAt: new Date().toISOString(), total, participants: people.map((name, index) => ({ name, amount: amounts[index] || 0, paid: false })), receipt }, ...current].slice(0, 10));
    toast.success("Split saved to recent history on this device.");
  };

  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-[#0E7490] via-[#164E63] to-[#111827] p-4 text-white shadow-lg shadow-cyan-950/20">
        <p className="text-[10px] font-semibold uppercase tracking-[.18em] text-cyan-100/80">ShareTab · Live split</p>
        <p className="mt-1 text-3xl font-bold tabular-nums">{valid ? money(amounts[0] || 0) : "KES 0.00"}<span className="ml-2 text-xs font-medium text-cyan-100/80">/ {mode === "quick" && splitMode === "equal" ? "person" : "first share"}</span></p>
        <p className="mt-2 text-xs text-cyan-50/85">Subtotal {money(subtotal)} + Tip/Fee {money(fee)} = Total {money(total)}</p>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/15 pt-3">
          <Button size="sm" disabled={!valid || !validExact} className="bg-cyan-300 text-slate-950 hover:bg-cyan-200" onClick={() => void copyReceipt(receipt)}>Copy / Send to Nexora Chat</Button>
          <Link to="/messages" className="inline-flex h-9 items-center rounded-md border border-white/30 px-3 text-xs font-semibold text-white hover:bg-white/10">Open Nexora Messages</Link>
          <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" onClick={saveSplit}>Save split</Button>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/70 p-1">{([["quick", "Quick Split"], ["items", "By Item"], ["group", "Group Tab"]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setMode(value)} className={"rounded-lg px-2 py-2 text-xs font-semibold " + (mode === value ? "bg-cyan-500 text-slate-950 shadow" : "text-muted-foreground hover:bg-background")}>{label}</button>)}</div>

      {mode === "quick" && <section className="space-y-3 rounded-2xl border p-3">
        <h3 className="text-sm font-semibold">Bill and split method</h3>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">{([["equal", "Equal"], ["exact", "Exact KES"], ["percent", "% Split"]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setSplitMode(value)} className={"rounded-lg py-2 text-xs font-semibold " + (splitMode === value ? "bg-cyan-500 text-slate-950" : "text-muted-foreground")}>{label}</button>)}</div>
        <label className="block space-y-1 text-xs font-medium">Bill amount (KES)<input aria-label="Bill amount in KES" inputMode="decimal" value={bill} onChange={(event) => setBill(event.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g. 2,500" className={input} /></label>
        {splitMode === "exact" && people.map((person, index) => <label key={index} className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1">{person} (KES)</span><input aria-label={person + " exact amount"} inputMode="decimal" value={exact[index] || ""} onChange={(event) => setExact((current) => current.map((value, i) => i === index ? event.target.value : value))} className={input + " max-w-32"} placeholder="0.00" /></label>)}
        {splitMode === "percent" && people.map((person, index) => <label key={index} className="block text-xs"><span className="mb-1 flex justify-between"><span>{person}</span><strong>{(percent[index] || 0).toFixed(1)}%</strong></span><input aria-label={person + " percentage"} type="range" min="0" max="100" value={percent[index] || 0} onChange={(event) => changePercent(index, Number(event.target.value))} className="w-full accent-cyan-400" /></label>)}
        {splitMode === "exact" && !validExact && <p className="text-xs text-rose-400">Exact shares must add up to {money(total)}.</p>}
      </section>}
      <section className="flex flex-wrap items-end justify-between gap-2 rounded-2xl border p-3"><label className="text-xs font-medium">Tip / service fee %<input aria-label="Tip or service fee percentage" type="number" min="0" max="100" value={tip} onChange={(event) => setTip(event.target.value)} className={input + " mt-1 w-28"} /></label><div className="flex gap-1">{[0, 5, 10, 15].map((value) => <button key={value} type="button" onClick={() => setTip(String(value))} className={"rounded-full border px-2.5 py-1.5 text-[11px] " + (Number(tip) === value ? "border-cyan-400 bg-cyan-500/15 text-cyan-300" : "text-muted-foreground")}>{value}%</button>)}</div></section>

      {mode === "items" && <section className="space-y-3 rounded-2xl border p-3"><div><h3 className="text-sm font-semibold">Itemized receipt</h3><p className="text-xs text-muted-foreground">Assign each dish or purchase to one or more people.</p></div>
        <div className="grid grid-cols-[1fr_6rem_auto] gap-2"><input aria-label="Item name" value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="Pizza, drinks…" className={input} /><input aria-label="Item amount KES" inputMode="decimal" value={itemAmount} onChange={(event) => setItemAmount(event.target.value.replace(/[^\d.]/g, ""))} placeholder="KES" className={input} /><Button size="sm" disabled={!itemName.trim() || !(Number(itemAmount) > 0)} onClick={() => { setItems((current) => [...current, { id: newId(), name: itemName.trim(), amount: itemAmount, assigned: [0] }]); setItemName(""); setItemAmount(""); }}>Add</Button></div>
        {items.map((item) => <div key={item.id} className="rounded-xl bg-muted/40 p-2"><div className="flex items-center gap-2"><span className="min-w-0 flex-1 text-sm font-medium">{item.name}</span><strong>{money(Number(item.amount) || 0)}</strong><button type="button" aria-label={"Remove " + item.name} onClick={() => setItems((current) => current.filter((row) => row.id !== item.id))}>×</button></div><div className="mt-2 flex flex-wrap gap-1">{people.map((person, index) => <button key={index} type="button" aria-pressed={item.assigned.includes(index)} onClick={() => setItems((current) => current.map((row) => row.id !== item.id ? row : { ...row, assigned: row.assigned.includes(index) ? row.assigned.filter((n) => n !== index) : [...row.assigned, index] }))} className={"rounded-full border px-2.5 py-1 text-[10px] " + (item.assigned.includes(index) ? "border-cyan-400 bg-cyan-500/15 text-cyan-300" : "text-muted-foreground")}>{person}</button>)}</div></div>)}
      </section>}

      {mode === "group" && <section className="space-y-3 rounded-2xl border p-3"><div><h3 className="text-sm font-semibold">Running group tab</h3><p className="text-xs text-muted-foreground">Add expenses for trips, events or shared apartments.</p></div>
        <div className="grid grid-cols-[1fr_6rem_auto] gap-2"><input aria-label="Expense description" value={groupLabel} onChange={(event) => setGroupLabel(event.target.value)} placeholder="Fuel, groceries…" className={input} /><input aria-label="Expense amount KES" inputMode="decimal" value={groupAmount} onChange={(event) => setGroupAmount(event.target.value.replace(/[^\d.]/g, ""))} placeholder="KES" className={input} /><Button size="sm" disabled={!groupLabel.trim() || !(Number(groupAmount) > 0)} onClick={() => { setGroupRows((current) => [...current, { id: newId(), label: groupLabel.trim(), amount: groupAmount }]); setGroupLabel(""); setGroupAmount(""); }}>Add</Button></div>
        {groupRows.map((row) => <div key={row.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm"><span className="min-w-0 flex-1">{row.label}</span><strong>{money(Number(row.amount) || 0)}</strong><button type="button" onClick={() => setGroupRows((current) => current.filter((item) => item.id !== row.id))}>×</button></div>)}<p className="text-xs text-muted-foreground">{groupRows.length} expenses · running subtotal {money(subtotal)}</p>
      </section>}

      <section className="space-y-3 rounded-2xl border p-3">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">People splitting the bill</h3><div className="flex items-center gap-2"><button type="button" disabled={people.length <= 1} onClick={() => setPeopleCount(people.length - 1)} className="grid h-8 w-8 place-items-center rounded-lg border disabled:opacity-40">−</button><strong className="tabular-nums">{people.length}</strong><button type="button" disabled={people.length >= 20} onClick={() => setPeopleCount(people.length + 1)} className="grid h-8 w-8 place-items-center rounded-lg border disabled:opacity-40">+</button></div></div>
        <div className="flex gap-2 overflow-x-auto pb-1">{people.map((person, index) => <div key={index} className="flex items-center gap-2 rounded-full bg-cyan-500/10 py-1 pl-1 pr-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-cyan-500 text-[10px] font-bold text-slate-950">{(person || "P").slice(0, 1).toUpperCase()}</span><input aria-label={"Participant " + (index + 1) + " name"} value={person} onChange={(event) => setPeople((current) => current.map((name, i) => i === index ? event.target.value : name))} className="w-20 min-w-0 bg-transparent text-xs outline-none" /></div>)}</div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium">Round transfer amounts</span><div className="flex gap-1">{([["none", "Off"], ["10", "KES 10"], ["50", "KES 50"]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setRoundTo(value)} className={"rounded-full border px-2.5 py-1.5 text-[10px] " + (roundTo === value ? "border-cyan-400 bg-cyan-500/15 text-cyan-300" : "text-muted-foreground")}>{label}</button>)}</div></div>
        <div className="space-y-2 border-t pt-3">{people.map((person, index) => <div key={index} className="flex items-center gap-2"><span className="min-w-0 flex-1 text-sm">{person || "Person " + (index + 1)}</span><strong className="text-sm tabular-nums">{money(amounts[index] || 0)}</strong><span className="text-[10px] text-muted-foreground">{mode === "quick" && splitMode === "percent" ? (percent[index] || 0).toFixed(1) + "%" : "share"}</span></div>)}</div>
      </section>

      <details className="rounded-2xl border p-3"><summary className="cursor-pointer text-sm font-semibold">M-Pesa payment details (optional)</summary><div className="mt-3 grid grid-cols-2 gap-2"><label className="col-span-2 space-y-1 text-xs font-medium">Pay to<input aria-label="Pay to name" value={payTo} onChange={(event) => setPayTo(event.target.value)} placeholder="Recipient or business name" className={input} /></label><label className="space-y-1 text-xs font-medium">Payment type<select aria-label="Payment type" value={payType} onChange={(event) => setPayType(event.target.value)} className={input}><option>Phone</option><option>Till</option><option>Paybill</option></select></label><label className="space-y-1 text-xs font-medium">Phone / Till / Paybill number<input aria-label="Payment number" value={payNumber} onChange={(event) => setPayNumber(event.target.value)} placeholder="Enter number" className={input} /></label></div><p className="mt-2 text-[10px] text-muted-foreground">ShareTab includes these details in the receipt; it does not initiate or verify M-Pesa payments.</p></details>

      <div className="flex items-center justify-between"><button type="button" onClick={() => setShowHistory((value) => !value)} className="text-xs font-semibold text-cyan-300">Recent splits ({history.length}) {showHistory ? "▲" : "▼"}</button><Button size="sm" variant="outline" onClick={() => { setBill(""); setTip("10"); setItems([]); setGroupRows([]); }}>New split / Clear</Button></div>
      {showHistory && (history.length ? <section className="space-y-2">{history.map((record) => <article key={record.id} className="rounded-xl border p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold">{money(record.total)} · {new Date(record.createdAt).toLocaleString()}</p><p className="text-[10px] text-muted-foreground">{record.participants.filter((person) => person.paid).length}/{record.participants.length} paid</p></div><button type="button" onClick={() => void copyReceipt(record.receipt)} className="text-xs text-cyan-300">Copy receipt</button></div><div className="mt-2 space-y-1">{record.participants.map((person, index) => <label key={index} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={person.paid} onChange={() => setHistory((current) => current.map((row) => row.id !== record.id ? row : { ...row, participants: row.participants.map((p, i) => i === index ? { ...p, paid: !p.paid } : p) }))} /><span className="min-w-0 flex-1">{person.name}</span><strong>{money(person.amount)}</strong><span>{person.paid ? "Paid ✓" : "Unpaid"}</span></label>)}</div></article>)}</section> : <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">Save a split to track payments here.</p>)}
      <p className="text-center text-[10px] text-muted-foreground">Recent splits are stored locally on this device. Copy the receipt, then paste it into Nexora Messages.</p>
    </div>
  );
}

function Focus({ data, update }: { data: HubData; update: Update }) {
  type Mode = "focus" | "break" | "deep" | "custom";
  const [mode, setMode] = useState<Mode>("focus");
  const [customMinutes, setCustomMinutes] = useState(35);
  const [left, setLeft] = useState(1500);
  const [running, setRunning] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [round, setRound] = useState(1);
  const [longBreak, setLongBreak] = useState(false);
  const [sound, setSound] = useState<"off" | "rain" | "brown" | "lofi">("off");
  const [volume, setVolume] = useState(22);
  const [selectedTask, setSelectedTask] = useState("");
  const [showWeek, setShowWeek] = useState(false);
  const audioRef = useRef<{ context: AudioContext; source: AudioBufferSourceNode; gain: GainNode } | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const durations: Record<Exclude<Mode, "custom">, number> = { focus: 25, break: 5, deep: 50 };
  const duration = mode === "custom" ? customMinutes : mode === "break" && longBreak ? 15 : durations[mode];
  const isBreak = mode === "break";
  const completed = Math.max(0, Math.min(100, Math.round((1 - left / (duration * 60)) * 100)));
  const task = data.tasks.find((item) => item.id === selectedTask);
  const todayKey = new Date().toLocaleDateString("en-CA");
  const dayKey = (value: string) => new Date(value).toLocaleDateString("en-CA");
  const todaySessions = data.focusSessions.filter((item) => dayKey(item.completedAt) === todayKey);
  const todayMinutes = todaySessions.reduce((sum, item) => sum + item.minutes, 0);
  const streak = (() => {
    const days = new Set(data.focusSessions.map((item) => dayKey(item.completedAt)));
    let count = 0; const date = new Date();
    if (!days.has(todayKey)) date.setDate(date.getDate() - 1);
    for (;;) { const key = date.toLocaleDateString("en-CA"); if (!days.has(key)) break; count += 1; date.setDate(date.getDate() - 1); }
    return count;
  })();
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - index)); const key = date.toLocaleDateString("en-CA");
    return { key, label: date.toLocaleDateString(undefined, { weekday: "short" }), minutes: data.focusSessions.filter((item) => dayKey(item.completedAt) === key).reduce((sum, item) => sum + item.minutes, 0) };
  });
  const stopAudio = () => { try { audioRef.current?.source.stop(); audioRef.current?.context.close(); } catch { /* Audio may already be stopped by the browser. */ } audioRef.current = null; };
  const startAudio = (kind: typeof sound) => {
    stopAudio(); if (kind === "off" || typeof window === "undefined") return;
    try {
      const context = new AudioContext(); const length = context.sampleRate * 3; const buffer = context.createBuffer(1, length, context.sampleRate); const channel = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) channel[i] = (Math.random() * 2 - 1) * (kind === "brown" ? 0.32 : 0.18);
      const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
      const filter = context.createBiquadFilter(); filter.type = kind === "rain" ? "highpass" : "lowpass"; filter.frequency.value = kind === "rain" ? 1600 : kind === "lofi" ? 700 : 240;
      const gain = context.createGain(); gain.gain.value = volume / 100; source.connect(filter); filter.connect(gain); gain.connect(context.destination); source.start();
      audioRef.current = { context, source, gain };
    } catch { toast.error("Audio is unavailable in this browser."); }
  };
  useEffect(() => { if (audioRef.current) audioRef.current.gain.gain.value = volume / 100; }, [volume]);
  useEffect(() => { startAudio(sound); return stopAudio; }, [sound]);
  const chime = () => {
    try { const context = new AudioContext(); const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.frequency.value = 660; gain.gain.setValueAtTime(0.12, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.7); oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.7); oscillator.onended = () => void context.close(); } catch { /* Completion chime is optional when audio is unavailable. */ }
    if ("vibrate" in navigator) navigator.vibrate([120, 70, 120]);
  };
  const switchMode = (next: Mode) => { setRunning(false); setDeadline(null); setMode(next); setLeft((next === "custom" ? customMinutes : next === "break" && longBreak ? 15 : durations[next]) * 60); };
  const finish = () => {
    setRunning(false); setDeadline(null); setLeft(0); chime();
    if (mode !== "break") {
      const record = { id: newId(), completedAt: new Date().toISOString(), minutes: duration, mode: mode === "deep" ? "deep" as const : "focus" as const, taskId: task?.id, taskText: task?.text };
      update((d) => ({ ...d, focusMinutes: d.focusMinutes + duration, focusSessions: [record, ...d.focusSessions].slice(0, 500) }));
      toast.success(duration + " focus minutes saved to your Nexora account.");
      if (task && window.confirm("Focus session complete. Mark " + task.text + " as done?")) update((d) => ({ ...d, tasks: d.tasks.map((item) => item.id === task.id ? { ...item, done: true } : item) }));
      const isLongBreak = round >= 4; const nextRound = isLongBreak ? 1 : round + 1; setRound(nextRound); setLongBreak(isLongBreak); switchMode("break"); if (isLongBreak) setLeft(15 * 60);
    } else { setLongBreak(false); switchMode("focus"); }
  };
  useEffect(() => {
    if (!running || deadline === null) return;
    const tick = () => { const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); setLeft(remaining); if (remaining <= 0) finish(); };
    tick(); const timer = window.setInterval(tick, 250); return () => window.clearInterval(timer);
  }, [running, deadline]);
  useEffect(() => {
    if (!running) { void wakeRef.current?.release(); wakeRef.current = null; return; }
    let active = true;
    const wake = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (wake) void wake.request("screen").then((lock) => { if (active) wakeRef.current = lock; else void lock.release(); }).catch(() => {});
    return () => { active = false; void wakeRef.current?.release(); wakeRef.current = null; };
  }, [running]);
  useEffect(() => () => { stopAudio(); void wakeRef.current?.release(); }, []);
  const start = () => { if (running) { setRunning(false); setDeadline(null); } else { setDeadline(Date.now() + left * 1000); setRunning(true); } };
  const reset = () => { setRunning(false); setDeadline(null); setLeft(duration * 60); };
  const skip = () => { setRunning(false); setDeadline(null); if (isBreak) { setLongBreak(false); switchMode("focus"); } else { if (mode !== "break") { const isLongBreak = round >= 4; setRound((value) => value >= 4 ? 1 : value + 1); setLongBreak(isLongBreak); } switchMode("break"); if (!isBreak && round >= 4) setLeft(15 * 60); } };
  const circumference = 2 * Math.PI * 54; const progress = completed / 100; const phaseColor = isBreak ? "#10B981" : "#6366F1";
  const modes: { id: Mode; label: string }[] = [{ id: "focus", label: "Focus · 25m" }, { id: "break", label: longBreak ? "Long Break · 15m" : "Break · 5m" }, { id: "deep", label: "Deep · 50m" }, { id: "custom", label: "Custom" }];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-full bg-muted/60 p-1">{modes.map((item) => <button key={item.id} type="button" onClick={() => switchMode(item.id)} aria-pressed={mode === item.id} className={"rounded-full px-2.5 py-1.5 text-[11px] font-semibold " + (mode === item.id ? "bg-indigo-600 text-white shadow" : "text-muted-foreground")}>{item.label}</button>)}</div>
        <span className="rounded-full border px-2.5 py-1 text-[10px] text-muted-foreground">Co-op room · Coming soon</span>
      </div>
      {mode === "custom" && <label className="flex items-center gap-2 text-xs">Custom minutes <input aria-label="Custom focus minutes" type="number" min="1" max="180" value={customMinutes} onChange={(event) => { const value = Math.max(1, Math.min(180, Number(event.target.value) || 1)); setCustomMinutes(value); if (!running) setLeft(value * 60); }} className="w-20 rounded-lg border bg-background px-2 py-1.5" /></label>}
      <div className="flex flex-wrap items-center justify-center gap-2"><span className="text-xs font-semibold" style={{ color: phaseColor }}>🎯 {task ? "Working on: " + task.text : "Working on: No task linked"}</span><select aria-label="Link a MindGrid task" value={selectedTask} onChange={(event) => setSelectedTask(event.target.value)} className="max-w-full rounded-full border bg-background px-3 py-1.5 text-xs"><option value="">Link a MindGrid task…</option>{data.tasks.filter((item) => !item.done).map((item) => <option key={item.id} value={item.id}>{item.text}</option>)}</select></div>
      <div className="relative mx-auto grid h-56 w-56 place-items-center" style={{ filter: "drop-shadow(0 0 16px rgba(99,102,241,.16))" }}>
        <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90" role="img" aria-label={"Focus timer " + completed + " percent complete"}><defs><linearGradient id="deeppulse-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={phaseColor} /><stop offset="100%" stopColor={isBreak ? "#34D399" : "#A855F7"} /></linearGradient></defs><circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="7" /><circle cx="60" cy="60" r="54" fill="none" stroke="url(#deeppulse-gradient)" strokeWidth="7" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-500" /></svg>
        <div className="text-center"><p className="font-display text-5xl font-bold tabular-nums" aria-live="polite">{String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</p><p className="mt-1 text-xs font-semibold" style={{ color: phaseColor }}>{isBreak ? "Recovery" : mode === "deep" ? "Deep work" : "Focus"} · Session {round} of 4</p><p className="text-[11px] text-muted-foreground">{completed}% complete</p></div>
      </div>
      <div className="flex items-center justify-center gap-2"><Button onClick={start}><Timer className="h-4 w-4" />{running ? "Pause" : "Start"}</Button><Button variant="outline" onClick={reset}>Reset</Button><Button variant="outline" size="icon" aria-label="Skip phase" title="Skip phase" onClick={skip}>⏭</Button></div>
      <div className="space-y-2 rounded-xl border bg-muted/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">Ambient soundscape</span><span className="text-[10px] text-muted-foreground">Generated on this device</span></div><div className="flex flex-wrap gap-1">{([{ id: "off", label: "🔇 Off" }, { id: "rain", label: "🌧️ Rain" }, { id: "brown", label: "🌊 Brown Noise" }, { id: "lofi", label: "☕ Lo-Fi" }] as const).map((item) => <button key={item.id} type="button" onClick={() => setSound(item.id)} aria-pressed={sound === item.id} className={"rounded-full border px-2.5 py-1.5 text-[10px] " + (sound === item.id ? "border-indigo-400 bg-indigo-500/15 text-indigo-300" : "text-muted-foreground")}>{item.label}</button>)}</div><label className="flex items-center gap-2 text-[10px] text-muted-foreground">Volume <input aria-label="Ambient sound volume" type="range" min="0" max="70" value={volume} onChange={(event) => setVolume(Number(event.target.value))} className="w-28 accent-indigo-500" />{volume}%</label></div>
      <div className="grid grid-cols-3 gap-2 rounded-xl border p-3 text-center"><div><strong className="block text-lg tabular-nums">{todayMinutes}m</strong><span className="text-[10px] text-muted-foreground">Today</span></div><div><strong className="block text-lg tabular-nums">{todaySessions.length}</strong><span className="text-[10px] text-muted-foreground">Sessions</span></div><div><strong className="block text-lg tabular-nums">{streak}d 🔥</strong><span className="text-[10px] text-muted-foreground">Streak</span></div></div>
      <button type="button" onClick={() => setShowWeek((value) => !value)} className="w-full rounded-xl border px-3 py-2 text-left text-xs font-semibold">7-day focus history {showWeek ? "▲" : "▼"}</button>
      {showWeek && <section className="rounded-xl border p-3"><div className="flex h-32 items-end justify-around gap-2">{week.map((day) => <div key={day.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1"><span className="text-[9px] tabular-nums">{day.minutes}m</span><div className="w-full max-w-8 rounded-t-md bg-gradient-to-t from-indigo-600 to-violet-400" style={{ height: Math.max(3, day.minutes / Math.max(60, ...week.map((item) => item.minutes)) * 78) + "%" }} /><span className="text-[10px] text-muted-foreground">{day.label}</span></div>)}</div><p className="mt-2 text-[10px] text-muted-foreground">{data.focusSessions.length} saved sessions · Synced with your Nexora account when online</p></section>}
    </div>
  );
}
type StagedStep = { id: string; text: string; keep: boolean; effort: string; tag: string; dueDate: string };
function splitWorkflowText(value: string): string[] {
  const cleaned = value
    .replace(/\b(um+|uh+|you know|basically|like)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  const pieces = cleaned
    .replace(/\s+(?=(?:[-*•]|\d+[.)])\s*)/g, "\n")
    .split(/\n+|(?<=[.!?])\s+|\s+then\s+|\s+and\s+(?=(?:call|email|send|buy|book|pay|finish|review|write|plan|schedule|fix|check|follow up|create|design|draft|open|visit|pick|collect|prepare|submit|research|outline|publish|test|deploy|install|download|update|cancel|renew|order|clean|organise|organize|meet|message|contact|compare|choose|set up)\b)/i);
  const verbs = /^(?:call|email|send|buy|book|pay|finish|review|write|plan|schedule|fix|check|follow up|create|design|draft|open|visit|pick|collect|prepare|submit|research|outline|publish|test|deploy|install|download|update|cancel|renew|order|clean|organise|organize|meet|message|contact|compare|choose|set up|launch|build|find|apply|read|watch|make|share|confirm|register|complete|start|ask|request|upload|record|edit|check)\b/i;
  return [...new Set(pieces.map((piece) => piece
    .replace(/^\s*(?:[-*•]\s*|\d+[.)]\s*|\[[ xX]\]\s*|todo:?\s*)/i, "")
    .replace(/^[,;:\s]+|[,;:\s]+$/g, "")
    .trim())
    .filter((piece) => piece.length > 2 && verbs.test(piece)))];
}
function guessEffort(text: string): string {
  if (/\b(call|email|message|text|send|pay|buy|book)\b/i.test(text)) return "Quick";
  if (/\b(launch|build|design|write|draft|review|research|prepare|organise|organize)\b/i.test(text)) return "30m";
  return "15m";
}
function Workflow({ update }: { update: Update }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"steps" | "goal">("steps");
  const [staged, setStaged] = useState<StagedStep[]>([]);
  const [listening, setListening] = useState(false);
  const [showRecent, setShowRecent] = useState(false);
  const [recent, setRecent] = useState<{ id: string; at: number; titles: string[] }[]>([]);
  const [lastCommit, setLastCommit] = useState<{ ids: string[]; batch: { id: string; at: number; titles: string[] } } | null>(null);
  const makeStep = (value: string): StagedStep => ({ id: newId(), text: value, keep: true, effort: guessEffort(value), tag: "", dueDate: "" });
  const run = () => {
    const extracted = mode === "goal"
      ? (text.trim() ? [
          "Define the outcome and success criteria",
          "Break the goal into small milestones",
          "Gather the tools, information and resources",
          "Complete the first milestone",
          "Review progress and finish the next milestone",
        ] : [])
      : splitWorkflowText(text);
    if (!extracted.length) { setStaged([]); toast.error("No clear action steps found. Try starting with a verb such as call, buy, create or send."); return; }
    setStaged(extracted.map(makeStep));
    toast.success(extracted.length + " steps ready to review");
  };
  const edit = (id: string, patch: Partial<StagedStep>) => setStaged((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  const move = (index: number, delta: number) => setStaged((items) => {
    const next = [...items]; const target = index + delta;
    if (target < 0 || target >= next.length) return items;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const commit = () => {
    const approved = staged.filter((step) => step.keep && step.text.trim());
    if (!approved.length) return;
    const tasks = approved.map((step) => ({
      id: newId(), text: step.text.trim(), done: false,
      priority: /urgent|asap|today/i.test(step.tag + " " + step.text) ? "high" as const : "medium" as const,
      tag: step.tag.trim() || undefined,
      dueDate: step.dueDate || undefined,
    }));
    const batch = { id: newId(), at: Date.now(), titles: tasks.map((task) => task.text) };
    update((data) => ({ ...data, tasks: [...tasks, ...data.tasks] }));
    setLastCommit({ ids: tasks.map((task) => task.id), batch });
    setRecent((items) => [batch, ...items].slice(0, 5));
    toast.success(tasks.length + " steps added to MindGrid Tasks");
    setStaged([]); setText("");
  };
  const undo = () => {
    if (!lastCommit) return;
    const ids = new Set(lastCommit.ids);
    update((data) => ({ ...data, tasks: data.tasks.filter((task) => !ids.has(task.id)) }));
    setRecent((items) => items.filter((batch) => batch.id !== lastCommit.batch.id));
    setLastCommit(null);
    toast.success("Last TaskForge commit undone");
  };
  const approvedCount = staged.filter((step) => step.keep && step.text.trim()).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="text-xs text-muted-foreground">Dictate or type a goal → review steps → commit</p></div>
        <span className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-1 text-[10px] text-violet-300">Local draft</span>
      </div>
      <section className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1">
          <button type="button" aria-pressed={mode === "steps"} onClick={() => { setMode("steps"); setStaged([]); }} className={"rounded-lg px-2 py-2 text-xs font-semibold " + (mode === "steps" ? "bg-violet-600 text-white shadow" : "text-muted-foreground")}>Extract Steps</button>
          <button type="button" aria-pressed={mode === "goal"} onClick={() => { setMode("goal"); setStaged([]); }} className={"rounded-lg px-2 py-2 text-xs font-semibold " + (mode === "goal" ? "bg-violet-600 text-white shadow" : "text-muted-foreground")}>Break Down Goal</button>
        </div>
        <div className="relative">
          <textarea aria-label="TaskForge goal or brain dump" rows={3} value={text} onChange={(event) => setText(event.target.value)} placeholder={mode === "goal" ? "What do you want to achieve? e.g. Launch Nexora landing page" : "Dictate or type: call the landlord. - buy data bundle"} className={input + " min-h-24 resize-y pr-12"} />
          <div className="absolute bottom-2 right-2"><VoiceButton onText={(value) => setText((current) => (current ? current + "\n" : "") + value)} onListeningChange={setListening} /></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={"text-[10px] " + (listening ? "text-rose-400" : "text-muted-foreground")}>{listening ? "● Listening..." : "Voice input available"}</span>
          <span className="ml-auto text-[10px] text-muted-foreground">{text.trim() ? text.trim().split(/\s+/).length : 0} words</span>
        </div>
        <div className="flex gap-2">
          <Button disabled={!text.trim()} onClick={run} className="bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white hover:brightness-110">Run · Preview steps</Button>
          <Button variant="ghost" disabled={!text && !staged.length} onClick={() => { setText(""); setStaged([]); }}>Clear</Button>
        </div>
      </section>
      {staged.length > 0 && (
        <section className="animate-in slide-in-from-top-2 duration-300 space-y-3 rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-500/5 to-indigo-500/5 p-3">
          <div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Review staged steps</h3><p className="text-[10px] text-muted-foreground">Edit, reorder or remove anything before it reaches MindGrid.</p></div><span className="rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-300">{approvedCount} kept</span></div>
          <div className="space-y-2">
            {staged.map((step, index) => (
              <article key={step.id} className={"rounded-xl border bg-background/80 p-2.5 transition-all " + (step.keep ? "border-border" : "opacity-45")}>
                <div className="flex items-start gap-2">
                  <label className="flex items-center gap-2 pt-2"><input type="checkbox" checked={step.keep} onChange={(event) => edit(step.id, { keep: event.target.checked })} aria-label={"Keep step " + (index + 1)} /><span className="rounded-md bg-violet-500/10 px-1.5 py-1 text-[10px] font-bold tabular-nums text-violet-300">{String(index + 1).padStart(2, "0")}</span></label>
                  <input aria-label={"Edit step " + (index + 1)} value={step.text} onChange={(event) => edit(step.id, { text: event.target.value })} className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-2 text-xs" />
                  <button type="button" aria-label={"Remove step " + (index + 1)} onClick={() => setStaged((items) => items.filter((item) => item.id !== step.id))} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">×</button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-7">
                  <span className="rounded-full bg-muted px-2 py-1 text-[10px]">{step.effort}</span>
                  <input aria-label={"Tag for step " + (index + 1)} value={step.tag} onChange={(event) => edit(step.id, { tag: event.target.value })} placeholder="Tag (e.g. Errands, Urgent)" className="w-32 rounded-full border bg-background px-2 py-1 text-[10px]" />
                  <input aria-label={"Target date for step " + (index + 1)} type="date" value={step.dueDate} onChange={(event) => edit(step.id, { dueDate: event.target.value })} className="rounded-full border bg-background px-2 py-1 text-[10px]" />
                  <div className="ml-auto flex gap-1"><button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label="Move step up" className="rounded border px-2 py-1 text-[10px] disabled:opacity-30">↑</button><button type="button" disabled={index === staged.length - 1} onClick={() => move(index, 1)} aria-label="Move step down" className="rounded border px-2 py-1 text-[10px] disabled:opacity-30">↓</button></div>
                </div>
              </article>
            ))}
          </div>
          <Button disabled={!approvedCount} onClick={commit} className="w-full bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white hover:brightness-110">Commit {approvedCount} Steps to Tasks</Button>
        </section>
      )}
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setShowRecent((value) => !value)} className="text-xs font-semibold text-muted-foreground">Recent workflows ({recent.length}) {showRecent ? "▲" : "▼"}</button>
        {lastCommit && <Button size="sm" variant="outline" onClick={undo}>Undo last commit</Button>}
      </div>
      {showRecent && <section className="space-y-2 rounded-xl border p-3">{recent.length ? recent.map((batch) => <article key={batch.id} className="text-xs"><div className="flex justify-between gap-2"><strong>{batch.titles.length} tasks</strong><span className="text-muted-foreground">{new Date(batch.at).toLocaleString()}</span></div><p className="mt-1 text-muted-foreground">{batch.titles.join(" · ")}</p></article>) : <p className="text-xs text-muted-foreground">Committed workflows will appear here.</p>}</section>}
    </div>
  );
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: { 0: { transcript: string } }[] }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
};
function VoiceButton({ onText, onListeningChange }: { onText: (t: string) => void; onListeningChange?: (value: boolean) => void }) {
  const [on, setOn] = useState(false);
  const recognition = useRef<InstanceType<SpeechCtor> | null>(null);
  const Ctor = useMemo<SpeechCtor | undefined>(
    () => typeof window === "undefined" ? undefined : ((window as unknown as Record<string, SpeechCtor>).SpeechRecognition ?? (window as unknown as Record<string, SpeechCtor>).webkitSpeechRecognition),
    [],
  );
  const start = () => {
    if (on) { recognition.current?.stop(); setOn(false); onListeningChange?.(false); return; }
    if (!Ctor) { toast.error("Voice input isn't supported here. Allow microphone access or type instead."); return; }
    try {
      const r = new Ctor();
      recognition.current = r;
      r.lang = "en-KE";
      r.interimResults = false;
      r.onresult = (event) => onText(event.results[0]?.[0].transcript ?? "");
      r.onerror = (event) => {
        toast.error(event.error === "not-allowed" ? "Microphone permission denied. Enable microphone access in browser settings." : "Voice input failed. You can type instead.");
        setOn(false); onListeningChange?.(false);
      };
      r.onend = () => { setOn(false); onListeningChange?.(false); recognition.current = null; };
      r.start();
      setOn(true); onListeningChange?.(true);
    } catch {
      toast.error("Could not start the microphone. Check permission and try typing instead.");
      setOn(false); onListeningChange?.(false);
    }
  };
  return <Button type="button" variant={on ? "default" : "outline"} size="icon" aria-label={on ? "Stop voice input" : "Voice input"} onClick={start} className={on ? "animate-pulse border-rose-400 bg-rose-500 text-white" : ""}><Mic className="h-4 w-4" /></Button>;
}
