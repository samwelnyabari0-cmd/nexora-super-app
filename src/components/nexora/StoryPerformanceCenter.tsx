import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, Eye, MessageCircle, RefreshCw, Sparkles, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Story = { id: string; caption: string | null; media_type: string; created_at: string; expires_at: string };
type Sticker = { id: string; story_id: string; sticker_type: "poll" | "question" | "quiz"; prompt: string; options: string[] };
type StoryInsight = Story & { views: number; stickers: Array<{ id: string; type: string; prompt: string; options: string[]; counts: number[]; total: number }> };

const compact = (n: number) => Intl.NumberFormat(undefined, { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);

const ANALYTICS_PAGE_SIZE = 1000;
const ANALYTICS_MAX_PAGES = 100;

/** Supabase/PostgREST returns a bounded page by default; walk every page so large creators do not get silently undercounted. */
async function fetchAllAnalyticsRows<T>(query: any, isCurrent: () => boolean): Promise<T[] | null> {
  const rows: T[] = [];
  for (let page = 0; page < ANALYTICS_MAX_PAGES; page += 1) {
    const from = page * ANALYTICS_PAGE_SIZE;
    const { data, error } = await query.range(from, from + ANALYTICS_PAGE_SIZE - 1);
    if (error) throw error;
    if (!isCurrent()) return null;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < ANALYTICS_PAGE_SIZE) return rows;
  }
  throw new Error("Story analytics exceeded the safe pagination limit. Narrow the reporting period before retrying.");
}

export function StoryPerformanceCenter() {
  const { user } = useSession();
  const [stories, setStories] = useState<StoryInsight[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const requestId = ++requestSequence.current;
    if (!user?.id) { setStories([]); setLoading(false); setRefreshing(false); return; }
    if (refresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data: storyRows, error: storyError } = await (supabase as any).from("stories")
        .select("id,caption,media_type,created_at,expires_at").eq("user_id", user.id)
        .gte("created_at", since).order("created_at", { ascending: false }).limit(50);
      if (requestId !== requestSequence.current) return;
      if (storyError) throw storyError;
      const own = (storyRows ?? []) as Story[];
      if (!own.length) { setStories([]); return; }
      const ids = own.map((story) => story.id);
      const isCurrent = () => requestId === requestSequence.current;
      const [views, stickerRows] = await Promise.all([
        fetchAllAnalyticsRows<{ story_id: string }>(
          (supabase as any).from("story_views").select("story_id,viewer_id").in("story_id", ids).order("story_id", { ascending: true }).order("viewer_id", { ascending: true }),
          isCurrent,
        ),
        fetchAllAnalyticsRows<Sticker>(
          (supabase as any).from("story_interactive_stickers").select("id,story_id,sticker_type,prompt,options").in("story_id", ids).eq("active", true).order("id", { ascending: true }),
          isCurrent,
        ),
      ]);
      if (!isCurrent() || !views || !stickerRows) return;
      const stickers = stickerRows;
      const stickerIds = stickers.map((item) => item.id);
      let responses: Array<{ sticker_id: string; selected_option_index: number | null }> = [];
      if (stickerIds.length) {
        const responseRows = await fetchAllAnalyticsRows<{ sticker_id: string; selected_option_index: number | null }>(
          (supabase as any).from("story_sticker_responses").select("sticker_id,responder_id,selected_option_index").in("sticker_id", stickerIds).order("sticker_id", { ascending: true }).order("responder_id", { ascending: true }),
          isCurrent,
        );
        if (!isCurrent() || !responseRows) return;
        responses = responseRows;
      }
      const viewCounts = new Map<string, number>();
      for (const row of views) viewCounts.set(row.story_id, (viewCounts.get(row.story_id) ?? 0) + 1);
      const insights = own.map((story) => {
        const storyStickers = stickers.filter((item) => item.story_id === story.id).map((sticker) => {
          const answers = responses.filter((item) => item.sticker_id === sticker.id);
          const counts = Array.from({ length: sticker.options?.length ?? 0 }, (_, index) => answers.filter((answer) => answer.selected_option_index === index).length);
          return { id: sticker.id, type: sticker.sticker_type, prompt: sticker.prompt, options: sticker.options ?? [], counts, total: answers.length };
        });
        return { ...story, views: viewCounts.get(story.id) ?? 0, stickers: storyStickers };
      });
      if (requestId === requestSequence.current) setStories(insights);
    } catch (cause) {
      if (requestId === requestSequence.current) {
        console.error("Story analytics load failed:", cause);
        setError("Story analytics are temporarily unavailable. Your Stories are unaffected.");
      }
    } finally {
      if (requestId === requestSequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [user?.id]);

  useEffect(() => {
    void load();
    return () => { requestSequence.current += 1; };
  }, [load]);
  const totals = useMemo(() => ({
    views: stories.reduce((sum, item) => sum + item.views, 0),
    replies: stories.reduce((sum, item) => sum + item.stickers.reduce((n, sticker) => n + sticker.total, 0), 0),
    stickers: stories.reduce((sum, item) => sum + item.stickers.length, 0),
  }), [stories]);

  return <section aria-label="Story performance" className="space-y-3 rounded-2xl border border-violet-300/15 bg-gradient-to-br from-[#1b1728] via-[#14141b] to-[#101820] p-3.5">
    <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl border border-violet-300/20 bg-violet-400/10 text-violet-200"><BarChart3 className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold">Story performance</h2><p className="text-[10px] text-white/45">Your Stories · last 30 days</p></div></div><button type="button" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="Refresh Story analytics" className="rounded-lg border border-white/10 p-2 text-white/60 disabled:opacity-40"><RefreshCw className={"h-4 w-4 " + (refreshing ? "animate-spin" : "")} /></button></div>
    {error ? <p role="status" className="rounded-xl border border-amber-300/15 p-3 text-xs text-amber-100/75">{error}</p> : <>
      <div className="grid grid-cols-3 gap-2">{[{ label: "Stories", value: stories.length, Icon: Sparkles }, { label: "Views", value: totals.views, Icon: Eye }, { label: "Sticker responses", value: totals.replies, Icon: MessageCircle }].map(({ label, value, Icon }) => <div key={label} className="rounded-xl border border-white/[0.07] bg-black/15 p-2.5"><div className="flex items-center gap-1 text-[10px] text-white/45"><Icon className="h-3 w-3" />{label}</div><p className="mt-1 text-lg font-semibold tabular-nums">{loading ? "—" : compact(value)}</p></div>)}</div>
      {loading ? <p className="py-5 text-center text-xs text-white/45">Loading Story insights…</p> : stories.length ? <div className="space-y-2">{stories.slice(0, 8).map((story) => <article key={story.id} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-semibold">{story.caption?.trim() || (story.media_type === "video" ? "Video Story" : "Photo Story")}</p><p className="mt-1 text-[10px] text-white/40">{new Date(story.created_at).toLocaleDateString()} · {new Date(story.expires_at) > new Date() ? "Live" : "Expired"}</p></div><div className="shrink-0 text-right"><p className="text-sm font-semibold tabular-nums">{compact(story.views)} views</p><p className="text-[10px] text-white/40">{story.stickers.reduce((n, item) => n + item.total, 0)} responses</p></div></div>
        {story.stickers.length > 0 && <div className="mt-2 space-y-2 border-t border-white/[0.06] pt-2">{story.stickers.map((sticker) => <div key={sticker.id}><div className="flex items-center justify-between gap-2"><p className="truncate text-[10px] font-semibold text-violet-200">{sticker.type.toUpperCase()} · {sticker.prompt}</p><span className="text-[10px] text-white/45">{sticker.total} responses</span></div>{sticker.options.length > 0 && <div className="mt-1 space-y-1">{sticker.options.map((option, index) => <div key={index} className="flex items-center gap-2 text-[10px]"><span className="min-w-0 flex-1 truncate text-white/55">{option}</span><span className="w-6 text-right tabular-nums text-white/60">{sticker.counts[index] ?? 0}</span><span className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300" style={{ width: (sticker.total ? sticker.counts[index] / sticker.total * 100 : 0) + "%" }} /></span></div>)}</div>}</div>)}</div>}
      </article>)}</div> : <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center"><Sparkles className="mx-auto mb-2 h-5 w-5 text-violet-300/60" /><p className="text-xs font-semibold text-white/70">Your next Story starts the learning loop</p><p className="mt-1 text-[10px] text-white/40">Publish a Story with a poll, question or quiz to see audience views and responses here.</p></div>}
    </>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2"><p className="text-[9px] text-white/35">Aggregated response counts only; no viewer identities or private answers are shown.</p><Link to="/create" className="text-[10px] font-semibold text-cyan-200">Create a Story →</Link></div>
  </section>;
}
