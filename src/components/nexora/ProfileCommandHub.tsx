import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { NexoraMark } from "@/components/nexora/NexoraMark";
import {
  Bell, Clapperboard, Compass, Home, LayoutGrid, MessageCircle, PlusSquare,
  Radio, UserRound, Video, MapPin, Settings, BarChart3, GraduationCap, Bookmark,
  Sparkles, Wallet, Phone, Users, PlayCircle, Server, CircleHelp, ArrowLeft,
} from "lucide-react";

export type ProfileCommandTab = "grid" | "insights" | "network" | "saved" | "settings";
export type ProfileGridFilter = "posts" | "reels" | "videos" | "collabs" | "saved";
export type ProfileActivityStatus = "Online" | "Away" | "DND" | "Invisible";

const commandTabs: Array<{ id: ProfileCommandTab; label: string }> = [
  { id: "grid", label: "Grid" },
  { id: "insights", label: "Insights" },
  { id: "network", label: "Network" },
  { id: "saved", label: "Saved" },
  { id: "settings", label: "Settings" },
];
const gridFilters: Array<{ id: ProfileGridFilter; label: string }> = [
  { id: "posts", label: "Posts" },
  { id: "reels", label: "Reels" },
  { id: "videos", label: "Videos" },
  { id: "collabs", label: "Collabs" },
  { id: "saved", label: "Saved" },
];
const statuses: ProfileActivityStatus[] = ["Online", "Away", "DND", "Invisible"];

type Props = {
  identity: ReactNode;
  highlights?: ReactNode;
  postCount: number;
  followers: number;
  following: number;
  nexPoints: number;
  notificationCount: number;
  status: ProfileActivityStatus;
  accentTheme: "violet" | "cyan" | "emerald";
  onStatusChange: (status: ProfileActivityStatus) => void;
  gridFilter: ProfileGridFilter;
  onGridFilterChange: (filter: ProfileGridFilter) => void;
  gridContent: ReactNode;
  insightsContent: ReactNode;
  networkContent: ReactNode;
  savedContent: ReactNode;
  settingsContent: ReactNode;
};

export function ProfileCommandHub({
  identity, highlights, postCount, followers, following, nexPoints,
  notificationCount, status, accentTheme, onStatusChange, gridFilter, onGridFilterChange,
  gridContent, insightsContent, networkContent, savedContent, settingsContent,
}: Props) {
  const [activeTab, setActiveTab] = useState<ProfileCommandTab>("grid");
  const [statusOpen, setStatusOpen] = useState(false);

  return (
    <div
      data-testid="profile-command-hub"
      style={{ backgroundImage: accentTheme === "cyan" ? "radial-gradient(circle at 82% 8%,rgba(36,179,168,.16),transparent 36%),radial-gradient(circle at 18% 0%,rgba(139,92,246,.22),transparent 44%),linear-gradient(180deg,#120922 0%,#090612 36%,#07060e 100%)" : accentTheme === "emerald" ? "radial-gradient(circle at 82% 8%,rgba(36,179,168,.18),transparent 36%),radial-gradient(circle at 18% 0%,rgba(16,185,129,.2),transparent 44%),linear-gradient(180deg,#0b171a 0%,#090612 36%,#07060e 100%)" : "radial-gradient(circle at 82% 8%,rgba(36,179,168,.16),transparent 36%),radial-gradient(circle at 18% 0%,rgba(139,92,246,.22),transparent 44%),linear-gradient(180deg,#120922 0%,#090612 36%,#07060e 100%)" }} className="relative mx-auto flex h-[100dvh] min-h-0 w-full max-w-[430px] flex-col overflow-hidden border-x border-white/[0.05] bg-[#0b0714] text-slate-50 shadow-2xl md:my-3 md:h-[min(94dvh,880px)] md:rounded-[30px] md:border md:border-violet-200/10"
    >
      <header className="z-30 flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#090612]/80 px-3 pb-2.5 pt-3 backdrop-blur-xl">
        <Link to="/" aria-label="NEXORA home" className="flex items-center gap-2 text-sm font-black tracking-[.12em]">
          <NexoraMark className="h-8 w-8 rounded-[10px] shadow-[0_0_16px_rgba(139,92,246,.42)]" />
          NEXORA
        </Link>
        <div className="flex items-center gap-1.5">
          <div className="relative">
            <button type="button" aria-expanded={statusOpen} aria-haspopup="menu" onClick={() => setStatusOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-400/[0.14] px-2.5 py-1.5 text-[10px] font-bold text-emerald-300">
              <span className={`h-1.5 w-1.5 rounded-full ${status === "Online" ? "bg-emerald-400" : status === "Away" ? "bg-amber-400" : status === "DND" ? "bg-rose-400" : "bg-slate-400"}`} />
              {status} <span aria-hidden="true">⌄</span>
            </button>
            {statusOpen && <div role="menu" aria-label="Activity status" className="absolute right-0 top-full z-50 mt-2 w-36 rounded-xl border border-white/10 bg-[#141521] p-1 shadow-2xl">
              {statuses.map((item) => <button key={item} type="button" role="menuitem" onClick={() => { onStatusChange(item); setStatusOpen(false); }}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/[0.07] ${status === item ? "text-cyan-300" : "text-slate-200"}`}>{item}</button>)}
            </div>}
          </div>
          <Link to="/live" aria-label="Go live" className="inline-flex animate-pulse items-center gap-1 rounded-full border border-rose-400/45 bg-rose-600/20 px-2.5 py-1.5 text-[9px] font-black tracking-wider text-rose-300"><Radio className="h-3 w-3" /> LIVE</Link>
          <Link to="/notifications" aria-label={notificationCount > 0 ? `Notifications, ${notificationCount} unread` : "Notifications"} className="relative grid h-[34px] w-[34px] place-items-center rounded-[10px] border border-violet-300/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">
            <Bell className="h-4 w-4" />
            {notificationCount > 0 && <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-cyan-300 px-1 text-[9px] font-black text-slate-950">{notificationCount > 9 ? "9+" : notificationCount}</span>}
          </Link>
          <Link to="/profile" search={{ handle: "", explore: true }} aria-label="Tools and Services" title="Tools & Services" className="grid h-[34px] w-[34px] place-items-center rounded-[10px] border border-violet-300/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">
            <LayoutGrid className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:rgba(167,139,250,.35)_transparent] [scrollbar-width:thin]">
      <section className="z-10 px-3 pb-1 pt-3">
        <div className="flex flex-col gap-3 rounded-[22px] border border-violet-300/[0.18] bg-gradient-to-br from-[#211738]/95 to-[#120d21]/95 p-4 shadow-[0_14px_36px_rgba(0,0,0,.42)] backdrop-blur-xl">
          {identity}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.035] py-1.5 text-center">
            <div><strong className="block text-sm font-extrabold tabular-nums">{postCount.toLocaleString()}</strong><span className="text-[10px] text-[#a5a3be]">Posts</span></div>
            <div><strong className="block text-sm font-extrabold tabular-nums">{followers.toLocaleString()}</strong><span className="text-[10px] text-slate-400">Followers</span></div>
            <div><strong className="block text-sm font-extrabold tabular-nums">{following.toLocaleString()}</strong><span className="text-[10px] text-slate-400">Following</span></div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px]"><span className="text-slate-400">NEX POINTS</span><strong className="font-bold text-cyan-300">{nexPoints.toLocaleString()}</strong></div>
        </div>
      </section>

      {highlights && <div className="shrink-0 overflow-x-auto px-3 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{highlights}</div>}

      <nav aria-label="Profile command tabs" role="tablist" className="mx-3 mb-2 mt-1 grid shrink-0 grid-cols-5 gap-1 rounded-xl border border-violet-300/[0.18] bg-[rgba(31,22,52,.92)] p-1">
        {commandTabs.map(({ id, label }) => <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
          className={`rounded-lg px-1 py-2 text-[11px] font-semibold transition ${activeTab === id ? "border border-teal-300/35 bg-gradient-to-br from-violet-500/35 to-teal-400/20 text-white shadow-sm" : "text-slate-400 hover:bg-white/[0.05] hover:text-white"}`}>{label}</button>)}
      </nav>

      <main className="px-3 pb-4 pt-3">
        {activeTab === "grid" && <>
          <div className="mb-2 flex gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {gridFilters.map(({ id, label }) => <button key={id} type="button" aria-pressed={gridFilter === id} onClick={() => onGridFilterChange(id)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold ${gridFilter === id ? "border-teal-300/55 bg-teal-400/15 text-white" : "border-transparent bg-white/[0.04] text-slate-400"}`}>{label}</button>)}
          </div>
          {gridContent}
        </>}
        {activeTab === "insights" && insightsContent}
        {activeTab === "network" && networkContent}
        {activeTab === "saved" && savedContent}
        {activeTab === "settings" && settingsContent}
      </main>
      </div>

      <nav aria-label="Primary navigation" className="z-30 grid h-[68px] shrink-0 grid-cols-7 items-center border-t border-white/[0.07] bg-[rgba(12,9,24,.96)] px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        {([
          { to: "/", label: "Home", Icon: Home },
          { to: "/explore", label: "Explore", Icon: Compass },
          { to: "/reels", label: "Reels", Icon: Clapperboard },
          { to: "/create", label: "Create", Icon: PlusSquare },
          { to: "/videos", label: "Videos", Icon: Video },
          { to: "/messages", label: "Messages", Icon: MessageCircle },
          { to: "/profile", label: "Profile", Icon: UserRound },
        ] as const).map(({ to, label, Icon }) => <Link key={to} to={to as never} aria-current={to === "/profile" ? "page" : undefined}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[9px] font-semibold ${to === "/profile" ? "text-teal-300" : "text-slate-400"}`}>
          <Icon className={`h-4 w-4 ${to === "/create" ? "h-7 w-7 rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-1.5 text-white shadow-[0_0_16px_rgba(139,92,246,.5)]" : ""}`} />
          {label}
        </Link>)}
      </nav>
    </div>
  );
}


const profileTools = [
  { label: "AI", description: "AI assistant and creative tools", to: "/ai", Icon: Sparkles },
  { label: "Maps", description: "Explore places and locations", to: "/maps", Icon: MapPin },
  { label: "Watch", description: "Watch videos and streams", to: "/watch", Icon: PlayCircle },
  { label: "Wallet", description: "Balance, payments and payouts", to: "/wallet", Icon: Wallet },
  { label: "Hub", description: "Mini-apps, tasks and tools", to: "/hub", Icon: LayoutGrid },
  { label: "Calls", description: "Voice, video and group calls", to: "/calls", Icon: Phone },
  { label: "Clubs", description: "Communities and groups", to: "/clubs", Icon: Users },
  { label: "Academy Hub", description: "Courses and learning", to: "/learn", Icon: GraduationCap },
  { label: "LIVE", description: "Live broadcasts", to: "/live", Icon: Radio },
  { label: "Platform", description: "Services, data and device controls", to: "/platform", Icon: Server },
  { label: "Creator Dashboard", description: "Creator analytics and publishing", to: "/dashboard", Icon: BarChart3 },
  { label: "Saved", description: "Your saved posts and media", to: "/saved", Icon: Bookmark },
  { label: "Settings", description: "Account and app preferences", to: "/settings", Icon: Settings },
  { label: "Help", description: "Help and support", to: "/help", Icon: CircleHelp },
] as const;

export function ProfileToolsServices() {
  return (
    <main data-testid="profile-tools-services" className="mx-auto min-h-[100dvh] w-full max-w-[430px] space-y-5 overflow-y-auto bg-[#0b0714] px-4 pb-10 pt-4 text-white">
      <header className="flex items-center gap-3 border-b border-white/[0.08] pb-4">
        <Link to="/profile" search={{ handle: "", explore: false }} aria-label="Back to profile" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[.22em] text-teal-300">NEXORA</p>
          <h1 className="text-xl font-extrabold">Tools &amp; Services</h1>
          <p className="text-xs text-slate-400">Everything you need, in one place.</p>
        </div>
      </header>
      <section className="grid grid-cols-2 gap-3">
        {profileTools.map(({ label, description, to, Icon }) => (
          <Link key={to} to={to as never} aria-label={label} className="group flex min-h-[116px] min-w-0 flex-col items-start justify-between rounded-2xl border border-violet-200/[0.13] bg-gradient-to-br from-[#211738] to-[#11101d] p-3 transition hover:border-teal-300/50 hover:from-[#2a1b45] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-teal-200/15 bg-teal-300/10 text-teal-200 transition group-hover:scale-105">
              <Icon className="h-5 w-5" />
            </span>
            <span className="mt-3 block min-w-0">
              <span className="block text-sm font-bold">{label}</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-slate-400">{description}</span>
            </span>
          </Link>
        ))}
      </section>
    </main>
  );
}
