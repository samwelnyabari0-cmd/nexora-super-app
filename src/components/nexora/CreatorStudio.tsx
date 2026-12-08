import { useState } from "react";
import { useWorkspace } from "@/features/core/workspace";
import { Link } from "@tanstack/react-router";
import { BarChart3, CalendarClock, Crown, Gauge, MessageSquare, Pin, PlaySquare } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PlatformSafetyControls } from "@/components/nexora/PlatformSafetyControls";

const tools = [
  ["Performance dashboard", "Views, watch time, engagement and audience growth", BarChart3],
  ["Format analytics", "Shorts, photo posts and long-form breakdowns", PlaySquare],
  ["Audience insights", "Engagement activity, watch time and evidence-based posting hours", Gauge],
  ["Draft & publishing workflow", "Create, edit, preview and publish all formats", CalendarClock],
] as const;

export function CreatorStudio() {
  const { drafts } = useWorkspace();
  const [dmSorting, setDmSorting] = useState(true);
  const [subscriberComments, setSubscriberComments] = useState(false);
  const [pinnedRow, setPinnedRow] = useState(true);
  return (
    <section className="space-y-4 rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-background to-indigo-500/10 p-4" aria-labelledby="creator-studio-title">
      <PlatformSafetyControls />
      <div className="flex items-start justify-between gap-3"><div><p id="creator-studio-title" className="flex items-center gap-2 font-display font-semibold"><Crown className="h-5 w-5 text-purple-300" /> Creator Studio</p><p className="text-xs text-muted-foreground">Analytics, publishing and monetization tools unlocked for Creator accounts.</p></div><span className="rounded-full bg-purple-500/20 px-2 py-1 text-[10px] font-semibold text-purple-200">CREATOR</span></div>
      <div className="grid gap-2 sm:grid-cols-2">{tools.map(([title, description, Icon], index) => { const tab = index === 2 ? "Audience" : index === 1 ? "Content" : "Home"; const destination = index === 3 ? "/create" : "/dashboard"; return <Link key={title} to={destination} search={destination === "/dashboard" ? { tab } : undefined} className="rounded-xl border bg-background/60 p-3 text-left transition-colors hover:border-purple-400/50 hover:bg-background"><Icon className="mb-2 h-4 w-4 text-purple-300" /><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs text-muted-foreground">{description}</p><p className="mt-2 text-[10px] font-semibold text-purple-300">{index === 3 ? "Open publishing →" : "Open insights →"}</p></Link>; })}</div>
      <div className="grid grid-cols-2 gap-2"><Link to="/create" className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-3 text-xs font-semibold text-white shadow-lg shadow-violet-950/25">＋ Create content</Link><Link to="/create" className="flex items-center justify-center gap-2 rounded-xl border border-purple-400/20 bg-purple-500/10 px-3 py-3 text-xs font-semibold text-purple-100">Resume drafts <span className="rounded-full bg-purple-400/20 px-1.5 py-0.5 text-[10px]">{drafts.length}</span></Link></div>
      <div className="rounded-xl border p-3"><p className="font-semibold">Monetization & payouts</p><p className="mt-1 text-xs text-muted-foreground">Manage earnings, memberships, gifts, fee tiers, payout methods and identity verification from the single Nexora Wallet.</p><Link to="/wallet" className="mt-3 inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2 text-xs font-semibold text-white">Open Wallet →</Link></div>
      <div className="space-y-2 rounded-xl border p-3"><p className="flex items-center gap-2 text-sm font-semibold"><MessageSquare className="h-4 w-4 text-sky-300" /> Audience management</p><label className="flex items-center justify-between gap-3 text-xs">DM Inbox: Primary, General, Requests<Switch checked={dmSorting} onCheckedChange={setDmSorting} /></label><label className="flex items-center justify-between gap-3 text-xs">Subscriber-only comments<Switch checked={subscriberComments} onCheckedChange={setSubscriberComments} /></label><label className="flex items-center justify-between gap-3 text-xs"><span className="flex items-center gap-1"><Pin className="h-3.5 w-3.5" /> Featured pinned row (up to 3)</span><Switch checked={pinnedRow} onCheckedChange={setPinnedRow} /></label></div>
    </section>
  );
}
