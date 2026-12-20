import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, Eye, Heart, MessageCircle, Share2, Users, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { compact } from "@/features/core/data";
import { summarizeProfileInsights, type ProfilePostCounters } from "@/lib/profile-insights";

export function ProfileOwnerInsights({ profileId, followers }: { profileId: string; followers: number }) {
  const [summary, setSummary] = useState({ views: 0, engagements: 0 });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void (async () => {
      const { data, error } = await (supabase as any).from("user_media_posts")
        .select("view_count,like_count,comment_count,share_count")
        .eq("user_id", profileId);
      if (!active) return;
      if (error) {
        console.warn("Could not load profile owner insights:", error.message);
        setFailed(true);
      } else {
        setSummary(summarizeProfileInsights((data ?? []) as ProfilePostCounters[]));
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [profileId]);

  const metrics = [
    { label: "Followers", value: compact(followers), Icon: Users },
    { label: "Post views", value: compact(summary.views), Icon: Eye },
    { label: "Interactions", value: compact(summary.engagements), Icon: Heart },
  ];

  return <section aria-label="Your profile insights" className="rounded-2xl border border-primary/15 bg-gradient-to-br from-violet-500/[0.09] via-card to-cyan-500/[0.05] p-3 shadow-sm">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div><div className="flex items-center gap-1.5"><TrendingUp className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Your insights</h2></div><p className="mt-0.5 text-[10px] text-muted-foreground">Private overview · visible only to you</p></div>
      <Link to="/dashboard" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary"><BarChart3 className="h-3.5 w-3.5" />Full dashboard</Link>
    </div>
    {failed ? <p className="rounded-lg bg-background/60 px-3 py-3 text-xs text-muted-foreground" role="status">Insights are temporarily unavailable. Your profile is unaffected.</p> : <div className="grid grid-cols-3 gap-2">
      {metrics.map(({ label, value, Icon }) => <div key={label} className="min-w-0 rounded-xl border border-border/60 bg-background/65 p-2.5"><div className="flex items-center gap-1 text-muted-foreground"><Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate text-[10px]">{label}</span></div><p className="mt-1 text-lg font-semibold tabular-nums">{loading ? "—" : value}</p></div>)}
    </div>}
    <p className="mt-2 text-[10px] text-muted-foreground">Interactions combine likes, comments and shares recorded on your published posts.</p>
  </section>;
}
