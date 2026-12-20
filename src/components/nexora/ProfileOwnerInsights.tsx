import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, Eye, Heart, Users, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { compact } from "@/features/core/data";
import { buildWeeklyProfileTrends, summarizeProfileInsights, type DailyFollowChange, type ProfilePostCounters } from "@/lib/profile-insights";
import { useSession } from "@/lib/session";

export function ProfileOwnerInsights({ profileId, followers }: { profileId: string; followers: number }) {
  const [summary, setSummary] = useState({ views: 0, engagements: 0 });
  const [range, setRange] = useState<"4weeks" | "alltime">("4weeks");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [weeklyTrends, setWeeklyTrends] = useState<ReturnType<typeof buildWeeklyProfileTrends>>([]);
  const [weeklyLoading, setWeeklyLoading] = useState(true);
  const [weeklyFailed, setWeeklyFailed] = useState(false);
  const { user } = useSession();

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

  useEffect(() => {
    let active = true;
    const loadWeeklyTrends = async () => {
      if (!user?.id || user.id !== profileId) {
        setWeeklyTrends([]);
        setWeeklyFailed(true);
        setWeeklyLoading(false);
        return;
      }
      setWeeklyLoading(true);
      setWeeklyFailed(false);
      try {
        const today = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Africa/Nairobi",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
        const end = new Date(today + "T00:00:00.000Z");
        const mondayOffset = (end.getUTCDay() + 6) % 7;
        const firstMonday = new Date(end.getTime() - (mondayOffset + 21) * 86_400_000);
        const start = firstMonday.toISOString().slice(0, 10);

        const [{ data: attribution, error: attributionError }, { data: posts, error: postsError }] = await Promise.all([
          (supabase as any).rpc("get_creator_analytics_attribution", { p_start_date: start, p_end_date: today }),
          (supabase as any).from("user_media_posts").select("id").eq("user_id", profileId),
        ]);
        if (attributionError) throw attributionError;
        if (postsError) throw postsError;
        const postIds = (posts ?? []).map((post: { id: string }) => post.id);
        const interactionDates: string[] = [];
        for (let offset = 0; offset < postIds.length; offset += 150) {
          const batch = postIds.slice(offset, offset + 150);
          for (const table of ["user_media_post_likes", "user_media_post_comments", "user_media_post_reposts"] as const) {
            let pageOffset = 0;
            while (true) {
              const { data, error } = await (supabase as any).from(table)
                .select("created_at")
                .in("post_id", batch)
                .gte("created_at", start + "T00:00:00+03:00")
                .lte("created_at", today + "T23:59:59.999+03:00")
                .order("created_at", { ascending: true })
                .range(pageOffset, pageOffset + 999);
              if (error) throw error;
              const rows = (data ?? []) as { created_at: string }[];
              interactionDates.push(...rows.map((row) => row.created_at));
              if (rows.length < 1000) break;
              pageOffset += 1000;
            }
          }
        }
        if (!active) return;
        const dailyFollows = Array.isArray(attribution?.daily_followers)
          ? attribution.daily_followers as DailyFollowChange[]
          : [];
        setWeeklyTrends(buildWeeklyProfileTrends(dailyFollows, interactionDates, start, today));
      } catch (error) {
        if (active) {
          console.warn("Could not load weekly profile insights:", error instanceof Error ? error.message : error);
          setWeeklyTrends([]);
          setWeeklyFailed(true);
        }
      } finally {
        if (active) setWeeklyLoading(false);
      }
    };
    void loadWeeklyTrends();
    return () => { active = false; };
  }, [profileId, user?.id]);

  const metrics = [
    { label: "Followers", value: compact(followers), Icon: Users },
    { label: "Post views", value: compact(summary.views), Icon: Eye },
    { label: "Interactions", value: compact(summary.engagements), Icon: Heart },
  ];
  const maxWeeklyInteractions = Math.max(1, ...weeklyTrends.map((week) => week.interactions));

  return <section aria-label="Your profile insights" className="rounded-2xl border border-primary/15 bg-gradient-to-br from-violet-500/[0.09] via-card to-cyan-500/[0.05] p-3 shadow-sm">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div><div className="flex items-center gap-1.5"><TrendingUp className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Your insights</h2></div><p className="mt-0.5 text-[10px] text-muted-foreground">Private overview · visible only to you</p></div>
      <Link to="/dashboard" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary"><BarChart3 className="h-3.5 w-3.5" />Full dashboard</Link>
    </div>
    {failed ? <p className="rounded-lg bg-background/60 px-3 py-3 text-xs text-muted-foreground" role="status">Insights are temporarily unavailable. Your profile is unaffected.</p> : <div className="grid grid-cols-3 gap-2">
      {metrics.map(({ label, value, Icon }) => <div key={label} className="min-w-0 rounded-xl border border-border/60 bg-background/65 p-2.5"><div className="flex items-center gap-1 text-muted-foreground"><Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate text-[10px]">{label}</span></div><p className="mt-1 text-lg font-semibold tabular-nums">{loading ? "—" : value}</p></div>)}
    </div>}
    <section className="mt-3 rounded-xl border border-border/60 bg-background/45 p-3" aria-label="Profile performance chart">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div><h3 className="text-xs font-semibold">Growth & engagement</h3><p className="mt-0.5 text-[10px] text-muted-foreground">{range === "4weeks" ? "Last four weeks · Kenya time" : "Lifetime totals recorded by Nexora"}</p></div>
        <div className="flex rounded-lg border border-border/70 bg-background/70 p-0.5">
          <button type="button" aria-pressed={range === "4weeks"} onClick={() => setRange("4weeks")} className={"rounded-md px-2 py-1 text-[10px] font-semibold " + (range === "4weeks" ? "bg-primary/20 text-primary" : "text-muted-foreground")}>4 Weeks</button>
          <button type="button" aria-pressed={range === "alltime"} onClick={() => setRange("alltime")} className={"rounded-md px-2 py-1 text-[10px] font-semibold " + (range === "alltime" ? "bg-primary/20 text-primary" : "text-muted-foreground")}>All Time</button>
        </div>
      </div>
      {range === "4weeks" ? weeklyLoading ? <p className="py-3 text-center text-xs text-muted-foreground">Loading weekly trends…</p>
        : weeklyFailed ? <p className="py-3 text-center text-xs text-muted-foreground" role="status">Weekly trends are temporarily unavailable.</p>
        : weeklyTrends.length ? <div className="flex h-32 items-end justify-between gap-2 px-1">
          {weeklyTrends.map((week) => {
            const maxValue = Math.max(1, ...weeklyTrends.map((item) => item.interactions));
            const height = Math.max(4, (week.interactions / maxValue) * 100);
            return <div key={week.weekStart} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[9px] font-semibold tabular-nums text-cyan-300">{compact(week.interactions)}</span>
              <div className="flex h-[88px] w-full items-end justify-center rounded-t-md bg-muted/50">
                <div className="w-full max-w-8 rounded-t-md bg-gradient-to-t from-violet-600 to-cyan-300 transition-all duration-300" style={{ height: height + "%" }} title={week.interactions + " interactions"} />
              </div>
              <span className="truncate text-[9px] text-muted-foreground">{new Date(week.weekStart + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
              <span className={"text-[9px] " + (week.netFollowers >= 0 ? "text-emerald-500" : "text-rose-500")}>{week.netFollowers > 0 ? "+" : ""}{week.netFollowers} follows</span>
            </div>;
          })}
        </div> : <p className="py-3 text-center text-xs text-muted-foreground">Weekly trends will appear as follows and post interactions are recorded.</p>
      : <div className="flex h-32 items-end justify-between gap-3 px-2">
          {[
            { label: "Views", value: summary.views },
            { label: "Engagement", value: summary.engagements },
            { label: "Followers", value: followers },
          ].map((item) => {
            const allTimeMax = Math.max(1, summary.views, summary.engagements, followers);
            const height = Math.max(4, (item.value / allTimeMax) * 100);
            return <div key={item.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[9px] font-semibold tabular-nums text-cyan-300">{loading ? "—" : compact(item.value)}</span>
              <div className="flex h-[88px] w-full items-end justify-center rounded-t-md bg-muted/50">
                <div className="w-full max-w-10 rounded-t-md bg-gradient-to-t from-violet-600 to-cyan-300 transition-all duration-300" style={{ height: loading ? "4%" : height + "%" }} />
              </div>
              <span className="text-[9px] text-muted-foreground">{item.label}</span>
            </div>;
          })}
        </div>}
    </section>
    <p className="mt-2 text-[10px] text-muted-foreground">Interactions combine likes, comments and shares recorded on your published posts. Weekly follow history starts when Nexora began recording it.</p>
  </section>;
}
