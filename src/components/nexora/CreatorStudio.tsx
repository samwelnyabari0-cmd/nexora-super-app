import { useWorkspace } from "@/features/core/workspace";
import { Link } from "@tanstack/react-router";
import {
  BarChart3, CalendarClock, Crown, GraduationCap, Gauge,
  Images, MessageSquare, Pin, PlaySquare, Radio, UserRound, Users,
} from "lucide-react";
import { PlatformSafetyControls } from "@/components/nexora/PlatformSafetyControls";
import { CreatorMonetizationSettings } from "@/components/nexora/CreatorMonetizationSettings";

const tools = [
  ["Performance dashboard", "Views, watch time, engagement and audience growth", BarChart3],
  ["Format analytics", "Compare Reels, photo posts and long-form content", PlaySquare],
  ["Audience insights", "Understand engagement activity and audience trends", Gauge],
  ["Draft & publishing workflow", "Create, edit, preview and publish all formats", CalendarClock],
] as const;

const relationshipTools = [
  { title: "Audience inbox", description: "Reply to messages and keep conversations moving.", to: "/messages", Icon: MessageSquare },
  { title: "Find collaborators", description: "Discover creators for thoughtful, credited collaborations.", to: "/explore", Icon: Users },
  { title: "Audience channel", description: "Create a public or private opt-in community and manage its members.", to: "/channels", Icon: Radio },
  { title: "Creator identity", description: "Refresh your public profile, bio and creator links.", to: "/profile-settings", Icon: UserRound },
  { title: "Story Highlights", description: "Curate archived Stories into profile collections with audience controls.", to: "/highlights", Icon: Images },
  { title: "Creator Academy", description: "Build skills in storytelling, discovery and audience growth.", to: "/learn", Icon: GraduationCap },
] as const;

export function CreatorStudio() {
  const { drafts } = useWorkspace();
  return (
    <section className="space-y-4 rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-background to-indigo-500/10 p-4" aria-labelledby="creator-studio-title">
      <PlatformSafetyControls />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p id="creator-studio-title" className="flex items-center gap-2 font-display font-semibold"><Crown className="h-5 w-5 text-purple-300" /> Creator Studio</p>
          <p className="text-xs text-muted-foreground">One workspace for publishing, performance, audience relationships and creator development.</p>
        </div>
        <span className="rounded-full bg-purple-500/20 px-2 py-1 text-[10px] font-semibold text-purple-200">CREATOR</span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {tools.map(([title, description, Icon], index) => {
          const tab = index === 2 ? "Audience" : index === 1 ? "Content" : "Home";
          const destination = index === 3 ? "/create" : "/dashboard";
          return (
            <Link key={title} to={destination} search={destination === "/dashboard" ? { tab } : undefined} className="rounded-xl border bg-background/60 p-3 text-left transition-colors hover:border-purple-400/50 hover:bg-background">
              <Icon className="mb-2 h-4 w-4 text-purple-300" />
              <p className="text-sm font-semibold">{title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{description}</p>
              <p className="mt-2 text-[10px] font-semibold text-purple-300">{index === 3 ? "Open publishing →" : "Open insights →"}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link to="/create" className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-3 text-xs font-semibold text-white shadow-lg shadow-violet-950/25">＋ Create content</Link>
        <Link to="/create" className="flex items-center justify-center gap-2 rounded-xl border border-purple-400/20 bg-purple-500/10 px-3 py-3 text-xs font-semibold text-purple-100">Resume drafts <span className="rounded-full bg-purple-400/20 px-1.5 py-0.5 text-[10px]">{drafts.length}</span></Link>
      </div>

      <div className="rounded-xl border p-3">
        <div className="flex items-center gap-2"><Pin className="h-4 w-4 text-purple-300" /><p className="font-semibold">Audience relationships</p></div>
        <p className="mt-1 text-xs text-muted-foreground">Move from one-way publishing to conversations, collaborations and a recognisable creator identity.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {relationshipTools.map(({ title, description, to, Icon }) => (
            <Link key={title} to={to} className="rounded-lg border bg-background/50 p-3 transition-colors hover:border-purple-400/40 hover:bg-background">
              <Icon className="mb-2 h-4 w-4 text-purple-300" />
              <p className="text-xs font-semibold">{title}</p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
            </Link>
          ))}
        </div>
      </div>

      <div className="rounded-xl border p-3">
        <p className="font-semibold">Monetization & payouts</p>
        <p className="mt-1 text-xs text-muted-foreground">Set up fan memberships after approval, send gifts, and review creator earnings and payouts.</p>
        <CreatorMonetizationSettings />
        <Link to="/wallet" className="mt-3 inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2 text-xs font-semibold text-white">Open Wallet →</Link>
      </div>
    </section>
  );
}
