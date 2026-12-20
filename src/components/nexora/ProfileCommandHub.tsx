import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bell, Clapperboard, Compass, Grid3X3, Home, MessageCircle, PlusSquare,
  Radio, Settings, UserRound, Video,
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
      style={{ backgroundImage: accentTheme === "cyan" ? "radial-gradient(circle at 10% 0%,rgba(6,182,212,.2),transparent 38%),radial-gradient(circle at 95% 15%,rgba(59,130,246,.15),transparent 36%)" : accentTheme === "emerald" ? "radial-gradient(circle at 10% 0%,rgba(16,185,129,.2),transparent 38%),radial-gradient(circle at 95% 15%,rgba(34,211,238,.15),transparent 36%)" : "radial-gradient(circle at 10% 0%,rgba(168,85,247,.18),transparent 38%),radial-gradient(circle at 95% 15%,rgba(34,211,238,.12),transparent 36%)" }} className="relative mx-auto flex h-[100dvh] min-h-0 w-full max-w-[440px] flex-col overflow-hidden border-x border-white/[0.06] bg-[#07070d] text-slate-50 shadow-2xl [background-image:radial-gradient(circle_at_10%_0%,rgba(168,85,247,.18),transparent_38%),radial-gradient(circle_at_95%_15%,rgba(34,211,238,.12),transparent_36%),radial-gradient(circle_at_50%_100%,rgba(236,72,153,.12),transparent_40%)] md:my-3 md:h-[min(94dvh,880px)] md:rounded-[30px] md:border-4 md:border-[#161622]"
    >
      <header className="z-30 flex h-[54px] shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0a0a12]/90 px-3 backdrop-blur-xl">
        <Link to="/" aria-label="NEXORA home" className="flex items-center gap-2 text-sm font-black tracking-[.12em]">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 text-base shadow-[0_0_14px_rgba(168,85,247,.45)]">N</span>
          NEXORA
        </Link>
        <div className="flex items-center gap-1.5">
          <div className="relative">
            <button type="button" aria-expanded={statusOpen} aria-haspopup="menu" onClick={() => setStatusOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
              <span className={`h-1.5 w-1.5 rounded-full ${status === "Online" ? "bg-emerald-400" : status === "Away" ? "bg-amber-400" : status === "DND" ? "bg-rose-400" : "bg-slate-400"}`} />
              {status} <span aria-hidden="true">⌄</span>
            </button>
            {statusOpen && <div role="menu" aria-label="Activity status" className="absolute right-0 top-full z-50 mt-2 w-36 rounded-xl border border-white/10 bg-[#141521] p-1 shadow-2xl">
              {statuses.map((item) => <button key={item} type="button" role="menuitem" onClick={() => { onStatusChange(item); setStatusOpen(false); }}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/[0.07] ${status === item ? "text-cyan-300" : "text-slate-200"}`}>{item}</button>)}
            </div>}
          </div>
          <Link to="/live" aria-label="Go live" className="inline-flex animate-pulse items-center gap-1 rounded-full bg-rose-600 px-2 py-1 text-[9px] font-black tracking-wider text-white"><Radio className="h-3 w-3" /> LIVE</Link>
          <Link to="/notifications" aria-label={notificationCount > 0 ? `Notifications, ${notificationCount} unread` : "Notifications"} className="relative grid h-8 w-8 place-items-center rounded-full text-slate-200 hover:bg-white/[0.08]">
            <Bell className="h-4 w-4" />
            {notificationCount > 0 && <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-cyan-300 px-1 text-[9px] font-black text-slate-950">{notificationCount > 9 ? "9+" : notificationCount}</span>}
          </Link>
          <button type="button" aria-label="Open profile settings" onClick={() => setActiveTab("settings")} className="grid h-8 w-8 place-items-center rounded-full text-slate-200 hover:bg-white/[0.08]"><Settings className="h-4 w-4" /></button>
        </div>
      </header>

      <section className="z-10 shrink-0 px-3 pb-1 pt-2">
        <div className="flex flex-col gap-2 rounded-[18px] border border-white/[0.08] bg-[rgba(18,19,32,.78)] p-3 shadow-lg backdrop-blur-xl">
          {identity}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.025] py-1 text-center">
            <div><strong className="block text-sm font-extrabold tabular-nums">{postCount.toLocaleString()}</strong><span className="text-[10px] text-slate-400">Posts</span></div>
            <div><strong className="block text-sm font-extrabold tabular-nums">{followers.toLocaleString()}</strong><span className="text-[10px] text-slate-400">Followers</span></div>
            <div><strong className="block text-sm font-extrabold tabular-nums">{following.toLocaleString()}</strong><span className="text-[10px] text-slate-400">Following</span></div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px]"><span className="text-slate-400">NEX POINTS</span><strong className="font-bold text-cyan-300">{nexPoints.toLocaleString()}</strong></div>
        </div>
      </section>

      {highlights && <div className="shrink-0 overflow-x-auto px-3 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{highlights}</div>}

      <nav aria-label="Profile command tabs" role="tablist" className="mx-3 mb-2 mt-1 grid shrink-0 grid-cols-5 gap-1 rounded-xl border border-white/[0.08] bg-white/[0.035] p-1">
        {commandTabs.map(({ id, label }) => <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
          className={`rounded-lg px-1 py-2 text-[11px] font-semibold transition ${activeTab === id ? "border border-cyan-300/30 bg-gradient-to-br from-violet-500/35 to-cyan-400/20 text-white shadow-sm" : "text-slate-400 hover:bg-white/[0.05] hover:text-white"}`}>{label}</button>)}
      </nav>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 [scrollbar-color:rgba(168,85,247,.35)_transparent] [scrollbar-width:thin]">
        {activeTab === "grid" && <>
          <div className="mb-2 flex gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {gridFilters.map(({ id, label }) => <button key={id} type="button" aria-pressed={gridFilter === id} onClick={() => onGridFilterChange(id)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold ${gridFilter === id ? "border-fuchsia-400/60 bg-fuchsia-500/20 text-white" : "border-transparent bg-white/[0.04] text-slate-400"}`}>{label}</button>)}
          </div>
          {gridContent}
        </>}
        {activeTab === "insights" && insightsContent}
        {activeTab === "network" && networkContent}
        {activeTab === "saved" && savedContent}
        {activeTab === "settings" && settingsContent}
      </main>

      <nav aria-label="Primary navigation" className="z-30 grid h-[60px] shrink-0 grid-cols-7 items-center border-t border-white/[0.08] bg-[#0a0a12]/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        {([
          { to: "/", label: "Home", Icon: Home },
          { to: "/explore", label: "Explore", Icon: Compass },
          { to: "/reels", label: "Reels", Icon: Clapperboard },
          { to: "/create", label: "Create", Icon: PlusSquare },
          { to: "/videos", label: "Videos", Icon: Video },
          { to: "/messages", label: "Messages", Icon: MessageCircle },
          { to: "/profile", label: "Profile", Icon: UserRound },
        ] as const).map(({ to, label, Icon }) => <Link key={to} to={to as never} aria-current={to === "/profile" ? "page" : undefined}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[9px] font-semibold ${to === "/profile" ? "text-cyan-300" : "text-slate-400"}`}>
          <Icon className={`h-4 w-4 ${to === "/create" ? "h-7 w-7 rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-1.5 text-white shadow-[0_0_16px_rgba(168,85,247,.5)]" : ""}`} />
          {label}
        </Link>)}
      </nav>
    </div>
  );
}
