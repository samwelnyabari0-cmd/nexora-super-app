import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type PointerEvent, type ReactNode } from "react";
import {
  ArrowLeft, Home as HomeIcon, Users, UserPlus, FileText, Heart, MessageCircle, Share2, Bookmark,
  TrendingUp, Play, Image as ImageIcon, Video, Clock3, Eye, Wallet,
  Download, Info, Sparkles, Timer, ArrowUpRight, RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";
import { compact } from "@/features/core/data";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { CreatorStudio } from "@/components/nexora/CreatorStudio";
import { CreatorGrowthLab } from "@/components/nexora/CreatorGrowthLab";
import { StoryPerformanceCenter } from "@/components/nexora/StoryPerformanceCenter";
import { buildCreatorAudienceReportCsv, formatCreatorTrafficSource, normalizeCreatorAttribution, type CreatorAttribution } from "@/lib/creator-analytics";
import { resolvePostMediaAsset } from "@/lib/post-media-resolver";
import { goBackOrFallback } from "@/lib/navigation-history";

type DashboardTab = "Home" | "Performance" | "Content" | "Audience" | "Studio";
type PerformanceMetric = "views" | "interactions";
type ContentSort = "latest" | "views" | "likes" | "comments" | "interactions" | "shares" | "retention";
type ContentFormat = "All" | "Reels" | "Videos" | "Posts" | "Live";
type DailyPoint = { date: string; count: number };

type InsightPost = { id: string; caption: string | null; content_type: string; media_type?: string | null; created_at: string; view_count: number | null; like_count: number | null; comment_count: number | null; share_count: number | null; thumbnail_url?: string | null; media_url?: string | null; media_storage_provider?: string | null; media_storage_key?: string | null; thumbnail_storage_provider?: string | null; thumbnail_storage_key?: string | null; completion_count?: number | null; duration_seconds?: number | null };
type FormatPerformance = { label: string; engagements: number; posts: number; icon: typeof Play };

export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>) => ({ postId: typeof search.postId === "string" ? search.postId : "", tab: ["Home", "Performance", "Content", "Audience", "Studio"].includes(String(search.tab)) ? String(search.tab) as DashboardTab : "Home" }),
  head: () => ({
    meta: [
      { title: "Creator dashboard — NEXORA" },
      { name: "description", content: "Creator overview, engagement and audience insights." },
      { property: "og:title", content: "Creator dashboard — NEXORA" },
      { property: "og:description", content: "Your Nexora creator performance." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function MetricCard({ label, value, icon: Icon, note }: {
  label: string; value: string; icon: typeof Users; note?: string;
}) {
  return (
    <div className="group relative min-w-0 overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#1B1A27] via-[#14141B] to-[#111117] p-3.5 shadow-[0_12px_35px_rgba(0,0,0,0.18)] transition-all duration-300 hover:-translate-y-0.5 hover:border-violet-400/30">
      <div className="pointer-events-none absolute -right-7 -top-8 h-20 w-20 rounded-full bg-violet-500/10 blur-2xl" />
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="truncate text-xs text-white/55">{label}</p>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-violet-300/15 bg-violet-400/10"><Icon className="h-4 w-4 text-violet-200" aria-hidden="true" /></span>
      </div>
      <p className="text-2xl font-semibold tracking-tight text-white">{value}</p>
      {note && <p className="mt-1 text-[10px] text-white/40">{note}</p>}
    </div>
  );
}

function EmptyInsight({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-7 text-center">
      <Clock3 className="mx-auto mb-2 h-5 w-5 text-white/35" />
      <p className="text-sm text-white/60">{children}</p>
    </div>
  );
}

function ContentThumbnail({ post, className }: { post: InsightPost; className: string }) {
  const isVideo = ["video", "reel"].includes(post.content_type.toLowerCase());
  const previewUrl = post.thumbnail_url || (!isVideo ? post.media_url : null);
  const PreviewIcon = isVideo ? Play : ImageIcon;

  return (
    <div className={`relative overflow-hidden rounded-lg bg-gradient-to-br from-[#29243B] via-[#171A27] to-[#101820] ${className}`}>
      <div className="absolute inset-0 grid place-items-center text-white/45">
        <PreviewIcon className="h-5 w-5" aria-hidden="true" />
      </div>
      {previewUrl && (
        <img
          src={previewUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(event) => event.currentTarget.remove()}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {isVideo && post.duration_seconds ? (
        <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">
          {Math.floor(post.duration_seconds / 60)}:{String(post.duration_seconds % 60).padStart(2, "0")}
        </span>
      ) : null}
    </div>
  );
}

function formatWatchDuration(seconds: number) {
  if (!seconds) return "0s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.round(seconds % 60);
  return remaining ? `${minutes}m ${remaining}s` : `${minutes}m`;
}

function dateKey(value: string | Date) {
  return new Date(value).toISOString().slice(0, 10);
}

function formatDay(value: string) {
  return new Date(value + "T12:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function buildSmoothPath(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y} L ${points[0].x + 0.01} ${points[0].y}`;

  const slopes = points.slice(0, -1).map((point, index) => {
    const next = points[index + 1];
    return (next.y - point.y) / (next.x - point.x);
  });
  const tangents = points.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === points.length - 1) return slopes[slopes.length - 1];
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before === 0 || after === 0 || Math.sign(before) !== Math.sign(after)) return 0;
    return (before + after) / 2;
  });

  for (let index = 0; index < slopes.length; index += 1) {
    const slope = slopes[index];
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      continue;
    }
    const alpha = tangents[index] / slope;
    const beta = tangents[index + 1] / slope;
    const magnitude = alpha * alpha + beta * beta;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[index] = scale * alpha * slope;
      tangents[index + 1] = scale * beta * slope;
    }
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const distance = (next.x - current.x) / 3;
    path += ` C ${current.x + distance} ${current.y + tangents[index] * distance}, ${next.x - distance} ${next.y - tangents[index + 1] * distance}, ${next.x} ${next.y}`;
  }
  return path;
}

function EngagementChart({ data, label = "engagements" }: { data: DailyPoint[]; label?: string }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const width = 320;
  const height = 150;
  const paddingX = 10;
  const paddingY = 16;
  const maxValue = Math.max(1, ...data.map((point) => point.count));
  const chartPoints = data.map((point, index) => ({
    x: paddingX + (data.length <= 1 ? 0 : index / (data.length - 1)) * (width - paddingX * 2),
    y: height - paddingY - (point.count / maxValue) * (height - paddingY * 2),
  }));
  const linePath = buildSmoothPath(chartPoints);
  const first = chartPoints[0];
  const last = chartPoints[chartPoints.length - 1];
  const areaPath = linePath && first && last
    ? `${linePath} L ${last.x} ${height - paddingY} L ${first.x} ${height - paddingY} Z`
    : "";
  const selected = activeIndex === null ? null : data[activeIndex];
  const selectedPoint = activeIndex === null ? null : chartPoints[activeIndex];
  const selectedX = selectedPoint ? Math.max(18, Math.min(82, (selectedPoint.x / width) * 100)) : 50;

  const updateFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (data.length < 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    setActiveIndex(Math.round(ratio * (data.length - 1)));
  };

  return (
    <div className="relative pt-10">
      {selected && (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-[#09090D] px-3 py-1.5 text-[11px] font-medium text-white shadow-xl"
          style={{ left: `${selectedX}%` }}
        >
          <span className="text-violet-300">{compact(selected.count)} {label}</span>
          <span className="mx-1.5 text-white/30">·</span>
          <span className="text-white/75">{formatDay(selected.date)}</span>
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full overflow-visible touch-pan-y"
        role="img"
        aria-label="Daily engagement history. Drag across the chart to inspect each date."
        onPointerDown={updateFromPointer}
        onPointerMove={(event) => {
          if (event.buttons > 0 || event.pointerType === "touch") updateFromPointer(event);
        }}
        onPointerLeave={() => setActiveIndex(null)}
      >
        <defs>
          <linearGradient id="nexora-engagement-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#A78BFA" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line key={fraction} x1="0" x2={width} y1={height * fraction} y2={height * fraction} stroke="white" strokeOpacity="0.07" strokeDasharray="3 5" />
        ))}
        {areaPath && <path d={areaPath} fill="url(#nexora-engagement-fill)" />}
        {linePath && <path d={linePath} fill="none" stroke="#A78BFA" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />}
        {selectedPoint && (
          <>
            <line x1={selectedPoint.x} x2={selectedPoint.x} y1="5" y2={height - paddingY} stroke="#C4B5FD" strokeOpacity="0.7" strokeDasharray="3 4" />
            <circle cx={selectedPoint.x} cy={selectedPoint.y} r="5" fill="#A78BFA" stroke="#F5F3FF" strokeWidth="2" />
          </>
        )}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-white/40">
        <span>{data.length ? formatDay(data[0].date) : ""}</span>
        <span>{data.length > 2 ? formatDay(data[Math.floor((data.length - 1) / 2)].date) : ""}</span>
        <span>{data.length ? formatDay(data[data.length - 1].date) : ""}</span>
      </div>
      {data.length > 1 && (
        <input
          aria-label="Explore engagement by date"
          type="range"
          min={0}
          max={data.length - 1}
          value={activeIndex ?? data.length - 1}
          onChange={(event) => setActiveIndex(Number(event.target.value))}
          className="sr-only"
        />
      )}
      <p className="mt-2 text-center text-[10px] text-white/35">Drag across the chart to explore daily engagement</p>
    </div>
  );
}


function ViewsChart({ data }: { data: DailyPoint[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const width = 320;
  const height = 150;
  const paddingX = 10;
  const paddingY = 16;
  const maxValue = Math.max(1, ...data.map((point) => point.count));
  const points = data.map((point, index) => ({
    x: paddingX + (data.length <= 1 ? 0 : index / (data.length - 1)) * (width - paddingX * 2),
    y: height - paddingY - (point.count / maxValue) * (height - paddingY * 2),
  }));
  const linePath = buildSmoothPath(points);
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = linePath && first && last
    ? `${linePath} L ${last.x} ${height - paddingY} L ${first.x} ${height - paddingY} Z`
    : "";
  const selected = activeIndex === null ? null : data[activeIndex];
  const selectedPoint = activeIndex === null ? null : points[activeIndex];
  const selectedX = selectedPoint ? Math.max(18, Math.min(82, (selectedPoint.x / width) * 100)) : 50;
  const updateFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (data.length < 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    setActiveIndex(Math.round(ratio * (data.length - 1)));
  };
  return (
    <div className="relative pt-10">
      {selected && <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-[#09090D] px-3 py-1.5 text-[11px] font-medium text-white shadow-xl" style={{ left: `${selectedX}%` }}>
        <span className="text-cyan-300">{compact(selected.count)} views</span><span className="mx-1.5 text-white/30">·</span><span className="text-white/75">{formatDay(selected.date)}</span>
      </div>}
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full overflow-visible touch-pan-y" role="img" aria-label="Daily views history. Drag across the chart to inspect each date." onPointerDown={updateFromPointer} onPointerMove={(event) => { if (event.buttons > 0 || event.pointerType === "touch") updateFromPointer(event); }} onPointerLeave={() => setActiveIndex(null)}>
        <defs><linearGradient id="nexora-views-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#22D3EE" stopOpacity="0.34" /><stop offset="100%" stopColor="#22D3EE" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((fraction) => <line key={fraction} x1="0" x2={width} y1={height * fraction} y2={height * fraction} stroke="white" strokeOpacity="0.07" strokeDasharray="3 5" />)}
        {areaPath && <path d={areaPath} fill="url(#nexora-views-fill)" />}
        {linePath && <path d={linePath} fill="none" stroke="#22D3EE" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />}
        {selectedPoint && <><line x1={selectedPoint.x} x2={selectedPoint.x} y1="5" y2={height - paddingY} stroke="#67E8F9" strokeOpacity="0.7" strokeDasharray="3 4" /><circle cx={selectedPoint.x} cy={selectedPoint.y} r="5" fill="#22D3EE" stroke="#ECFEFF" strokeWidth="2" /></>}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-white/40"><span>{data.length ? formatDay(data[0].date) : ""}</span><span>{data.length > 2 ? formatDay(data[Math.floor((data.length - 1) / 2)].date) : ""}</span><span>{data.length ? formatDay(data[data.length - 1].date) : ""}</span></div>
      <p className="mt-2 text-center text-[10px] text-white/35">Drag across the cyan line to explore daily views</p>
    </div>
  );
}

async function fetchPagedRows(table: "user_media_post_likes" | "user_media_post_comments" | "user_media_post_reposts", postIds: string[]) {
  const rows: { post_id: string; created_at: string }[] = [];
  for (let start = 0; start < postIds.length; start += 150) {
    const batch = postIds.slice(start, start + 150);
    let offset = 0;
    while (true) {
      const { data, error } = await (supabase as any)
        .from(table)
        .select("post_id,created_at")
        .in("post_id", batch)
        .order("created_at", { ascending: true })
        .range(offset, offset + 999);
      if (error) throw error;
      const page = (data ?? []) as { post_id: string; created_at: string }[];
      rows.push(...page);
      if (page.length < 1000) break;
      offset += 1000;
    }
  }
  return rows;
}

function Dashboard() {
  const navigate = useNavigate();
  const router = useRouter();
  const { postId, tab: requestedTab } = Route.useSearch();
  const [tab, setTab] = useState<DashboardTab>(requestedTab);
  function handleBack() {
    goBackOrFallback(() => router.history.back(), () => { void navigate({ to: "/profile" }); }, window.history.state);
  }
  const [performanceMetric, setPerformanceMetric] = useState<PerformanceMetric>("views");
  const [contentSort, setContentSort] = useState<ContentSort>("latest");
  const [contentFormat, setContentFormat] = useState<ContentFormat>("All");
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [glossaryTab, setGlossaryTab] = useState<DashboardTab>("Home");
  const [earnings, setEarnings] = useState({ total: 0, subscriptions: 0, tips: 0 });
  const [earningsLoading, setEarningsLoading] = useState(true);
  const [insightPosts, setInsightPosts] = useState<InsightPost[]>([]);
  const [contentRefreshKey, setContentRefreshKey] = useState(0);
  const [period, setPeriod] = useState("30");
  const [dailyEngagement, setDailyEngagement] = useState<DailyPoint[]>([]);
  const [dailyViews, setDailyViews] = useState<DailyPoint[]>([]);
  const [insightPost, setInsightPost] = useState<InsightPost | null>(null);
  const [viewsLoading, setViewsLoading] = useState(true);
  const [formatPerformance, setFormatPerformance] = useState<FormatPerformance[]>([]);
  const [engagementBreakdown, setEngagementBreakdown] = useState({ likes: 0, comments: 0, shares: 0 });
  const [newFollowers, setNewFollowers] = useState(0);
  const [audienceHourly, setAudienceHourly] = useState<{ hour: number; count: number }[]>([]);
  const [audienceSummary, setAudienceSummary] = useState({ likes: 0, comments: 0, shares: 0, saves: 0, watchSeconds: 0, completions: 0, replays: 0, eventCount: 0, activeDays: 0, bestHour: null as number | null, bestHourSample: 0, bestHourReady: false });
  const [creatorAttribution, setCreatorAttribution] = useState<CreatorAttribution | null>(null);
  const [audienceLoading, setAudienceLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const { posts } = useApp();
  const { drafts } = useWorkspace();
  const { followers, following, loading: socialLoading } = useSocialGraph();
  const { user, ready: sessionReady } = useSession();

  useEffect(() => { if (!postId) setTab(requestedTab); }, [requestedTab, postId]);

  const own = useMemo(() => posts.filter((post) => post.creatorId === "me"), [posts]);
  const ownPostIdsKey = useMemo(() => own.map((post) => post.id).sort().join("|"), [own]);

  // When another Nexora screen deletes one of the creator's posts, the shared
  // feed store changes immediately. Refresh analytics from the database so
  // deleted rows and their per-post summaries disappear from this dashboard.
  useEffect(() => {
    setContentRefreshKey((current) => current + 1);
  }, [ownPostIdsKey]);

  // Realtime insert/update notifications and focus refreshes keep this view
  // current across tabs/devices. Manual refresh remains available as a fallback.
  useEffect(() => {
    if (!user?.id) return;
    const refresh = () => setContentRefreshKey((current) => current + 1);
    const channel = supabase
      .channel(`creator-dashboard-content-${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "user_media_posts", filter: `user_id=eq.${user.id}` },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "user_media_posts", filter: `user_id=eq.${user.id}` },
        refresh,
      )
      .subscribe();
    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    let cancelled = false;
    async function loadAnalytics() {
      if (!sessionReady) return;
      if (!user?.id) {
        setDailyEngagement([]);
        setFormatPerformance([]);
        setAnalyticsLoading(false);
        setAnalyticsError("Sign in to view your dated engagement analytics.");
        return;
      }
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const { data: postRows, error: postsError } = await (supabase as any)
          .from("user_media_posts")
          .select("id,created_at,content_type")
          .eq("user_id", user.id)
          .order("created_at", { ascending: true });
        if (postsError) throw postsError;
        const ownedPosts = (postRows ?? []) as { id: string; created_at: string; content_type: string | null }[];
        const ids = ownedPosts.map((post) => post.id);
        if (!ids.length) {
          if (!cancelled) {
            setDailyEngagement([]);
            setFormatPerformance([]);
            setAnalyticsLoading(false);
          }
          return;
        }

        const [likeRows, commentRows, repostRows] = await Promise.all([
          fetchPagedRows("user_media_post_likes", ids),
          fetchPagedRows("user_media_post_comments", ids),
          fetchPagedRows("user_media_post_reposts", ids),
        ]);
        const interactionRows = [...likeRows, ...repostRows];
        if (cancelled) return;

        const today = new Date();
        const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
        const allEventDates = [...interactionRows, ...commentRows].map((event) => dateKey(event.created_at)).sort();
        const start = period === "30"
          ? new Date(end.getTime() - 29 * 86_400_000)
          : period === "90"
            ? new Date(end.getTime() - 89 * 86_400_000)
            : new Date((allEventDates[0] ?? dateKey(end)) + "T00:00:00.000Z");
        const startKey = dateKey(start);
        const endKey = dateKey(end);
        const isInRange = (createdAt: string) => {
          const key = dateKey(createdAt);
          return key >= startKey && key <= endKey;
        };

        const inRangeLikes = likeRows.filter((event) => isInRange(event.created_at)).length;
        const inRangeComments = commentRows.filter((event) => isInRange(event.created_at)).length;
        const inRangeShares = repostRows.filter((event) => isInRange(event.created_at)).length;
        setEngagementBreakdown({ likes: inRangeLikes, comments: inRangeComments, shares: inRangeShares });

        const interactionByPost = new Map<string, number>();
        const dailyCounts = new Map<string, number>();
        const addEvent = (postId: string, createdAt: string) => {
          if (!isInRange(createdAt)) return;
          const key = dateKey(createdAt);
          dailyCounts.set(key, (dailyCounts.get(key) ?? 0) + 1);
          interactionByPost.set(postId, (interactionByPost.get(postId) ?? 0) + 1);
        };
        interactionRows.forEach((event) => addEvent(event.post_id, event.created_at));
        commentRows.forEach((event) => addEvent(event.post_id, event.created_at));

        const formatStats = new Map<string, { engagements: number; posts: number; icon: typeof Play }>([
          ["Reels", { engagements: 0, posts: 0, icon: Play }],
          ["Posts", { engagements: 0, posts: 0, icon: ImageIcon }],
          ["Videos", { engagements: 0, posts: 0, icon: Video }],
        ]);
        ownedPosts.forEach((post) => {
          const type = (post.content_type ?? "").toLowerCase();
          const label = type === "reel"
            ? "Reels"
            : type === "video"
              ? "Videos"
              : "Posts";
          const current = formatStats.get(label)!;
          current.posts += 1;
          current.engagements += interactionByPost.get(post.id) ?? 0;
        });
        setFormatPerformance(Array.from(formatStats, ([label, value]) => ({ label, ...value })));

        const points: DailyPoint[] = [];
        for (let cursor = start; cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
          const key = dateKey(cursor);
          points.push({ date: key, count: dailyCounts.get(key) ?? 0 });
        }
        setDailyEngagement(points);
      } catch (error) {
        if (!cancelled) {
          setAnalyticsError(error instanceof Error ? error.message : "Could not load engagement analytics.");
          setDailyEngagement([]);
          setFormatPerformance([]);
        }
      } finally {
        if (!cancelled) setAnalyticsLoading(false);
      }
    }
    void loadAnalytics();
    return () => { cancelled = true; };
  }, [period, sessionReady, user?.id, contentRefreshKey]);


  useEffect(() => {
    let cancelled = false;
    async function loadAudienceGrowth() {
      if (!sessionReady) return;
      if (!user?.id) { setCreatorAttribution(null); setAudienceHourly([]); setNewFollowers(0); setAudienceSummary({ likes: 0, comments: 0, shares: 0, saves: 0, watchSeconds: 0, completions: 0, replays: 0, eventCount: 0, activeDays: 0, bestHour: null, bestHourSample: 0, bestHourReady: false }); setAudienceLoading(false); return; }
      setAudienceLoading(true);
      try {
        const eatToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        const endDate = new Date(eatToday + "T00:00:00.000Z");
        const days = period === "30" ? 30 : period === "90" ? 90 : 365;
        const startDate = new Date(endDate.getTime() - (days - 1) * 86_400_000);
        const toDate = (date: Date) => date.toISOString().slice(0, 10);
        const { data, error } = await (supabase as any).rpc("get_creator_audience_insights", { p_start_date: toDate(startDate), p_end_date: eatToday });
        if (error) throw error;
        const { data: attributionData, error: attributionError } = await (supabase as any).rpc("get_creator_analytics_attribution", { p_start_date: toDate(startDate), p_end_date: eatToday });
        if (attributionError) throw attributionError;
        if (cancelled) return;
        setCreatorAttribution(normalizeCreatorAttribution(attributionData));
        const result = data as {
          hourly_activity?: { hour: number; count: number }[];
          new_follows?: number; likes?: number; comments?: number; shares?: number; saves?: number;
          watch_seconds?: number; watch_completions?: number; watch_replays?: number;
          event_count?: number; active_days?: number; best_hour_eat?: number | null;
          best_hour_sample_size?: number; best_hour_ready?: boolean;
        };
        setNewFollowers(Number(result.new_follows ?? 0));
        setAudienceHourly(result.hourly_activity ?? []);
        setAudienceSummary({
          likes: Number(result.likes ?? 0), comments: Number(result.comments ?? 0), shares: Number(result.shares ?? 0),
          saves: Number(result.saves ?? 0), watchSeconds: Number(result.watch_seconds ?? 0),
          completions: Number(result.watch_completions ?? 0), replays: Number(result.watch_replays ?? 0),
          eventCount: Number(result.event_count ?? 0), activeDays: Number(result.active_days ?? 0),
          bestHour: result.best_hour_eat ?? null, bestHourSample: Number(result.best_hour_sample_size ?? 0),
          bestHourReady: Boolean(result.best_hour_ready),
        });
      } catch (error) {
        if (!cancelled) {
          setAudienceHourly([]); setNewFollowers(0); setCreatorAttribution(null);
          setAudienceSummary({ likes: 0, comments: 0, shares: 0, saves: 0, watchSeconds: 0, completions: 0, replays: 0, eventCount: 0, activeDays: 0, bestHour: null, bestHourSample: 0, bestHourReady: false });
          setAnalyticsError(error instanceof Error ? error.message : "Could not load audience activity.");
        }
      } finally { if (!cancelled) setAudienceLoading(false); }
    }
    void loadAudienceGrowth();
    return () => { cancelled = true; };
  }, [period, sessionReady, user?.id, contentRefreshKey]);

  useEffect(() => {
    let cancelled = false;
    async function loadViews() {
      if (!sessionReady || !user?.id) return;
      setViewsLoading(true);
      try {
        let query = (supabase as any).from("user_media_posts")
          .select("id,caption,content_type,media_type,created_at,view_count,like_count,comment_count,share_count,thumbnail_url,media_url,media_storage_provider,media_storage_key,thumbnail_storage_provider,thumbnail_storage_key,completion_count,duration_seconds")
          .eq("user_id", user.id);
        if (postId) query = query.eq("id", postId);
        const { data: postsData, error: postsError } = await query.order("created_at", { ascending: true });
        if (postsError) throw postsError;
        const rawOwned = (postsData ?? []) as InsightPost[];
        if (postId && !rawOwned.length) throw new Error("This content could not be found in your account.");

        // Resolve the same private Supabase Storage and Cloudflare R2 media
        // references used by the feed, including fresh signatures for older posts.
        const owned = await Promise.all(rawOwned.map(async (post) => {
          const [mediaUrl, thumbnailUrl] = await Promise.all([
            resolvePostMediaAsset({
              postId: post.id,
              asset: "media",
              value: post.media_url,
              storageKey: post.media_storage_key,
              provider: post.media_storage_provider,
              expiresIn: 3600,
            }),
            resolvePostMediaAsset({
              postId: post.id,
              asset: "thumbnail",
              value: post.thumbnail_url,
              storageKey: post.thumbnail_storage_key,
              provider: post.thumbnail_storage_provider,
              expiresIn: 3600,
            }),
          ]);
          return { ...post, media_url: mediaUrl ?? null, thumbnail_url: thumbnailUrl ?? mediaUrl ?? null };
        }));
        if (cancelled) return;
        setInsightPosts(owned);
        const ids = owned.map((post) => post.id);
        if (!ids.length) {
          if (!cancelled) { setInsightPost(null); setInsightPosts([]); setDailyViews([]); }
          return;
        }
        let rows: { viewed_on: string; post_id: string }[] = [];
        for (let start = 0; start < ids.length; start += 150) {
          const batch = ids.slice(start, start + 150);
          let offset = 0;
          while (true) {
            const { data, error } = await (supabase as any).from("user_media_post_views")
              .select("post_id,viewed_on").in("post_id", batch).order("viewed_on", { ascending: true }).range(offset, offset + 999);
            if (error) throw error;
            const page = (data ?? []) as { viewed_on: string; post_id: string }[];
            rows.push(...page);
            if (page.length < 1000) break;
            offset += 1000;
          }
        }
        if (cancelled) return;
        const selected = postId ? owned[0] : null;
        setInsightPost(selected ?? null);
        const today = new Date();
        const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
        const allDates = rows.map((row) => row.viewed_on).sort();
        const startDate = period === "30" ? new Date(end.getTime() - 29 * 86400000)
          : period === "90" ? new Date(end.getTime() - 89 * 86400000)
          : new Date((allDates[0] ?? dateKey(end)) + "T00:00:00.000Z");
        const startKey = dateKey(startDate);
        const endKey = dateKey(end);
        const counts = new Map<string, number>();
        rows.forEach((row) => {
          if (row.viewed_on >= startKey && row.viewed_on <= endKey) counts.set(row.viewed_on, (counts.get(row.viewed_on) ?? 0) + 1);
        });
        const points: DailyPoint[] = [];
        for (let cursor = startDate; cursor <= end; cursor = new Date(cursor.getTime() + 86400000)) {
          const key = dateKey(cursor);
          points.push({ date: key, count: counts.get(key) ?? 0 });
        }
        setDailyViews(points.some((point) => point.count > 0) ? points : []);
      } catch (error) {
        if (!cancelled) { setInsightPost(null); setInsightPosts([]); setDailyViews([]); setAnalyticsError(error instanceof Error ? error.message : "Could not load view analytics."); }
      } finally {
        if (!cancelled) setViewsLoading(false);
      }
    }
    void loadViews();
    return () => { cancelled = true; };
  }, [period, postId, sessionReady, user?.id, contentRefreshKey]);

  useEffect(() => {
    let active = true;
    async function loadCreatorEarnings() {
      if (!sessionReady || !user?.id) {
        if (active) { setEarnings({ total: 0, subscriptions: 0, tips: 0 }); setEarningsLoading(false); }
        return;
      }
      setEarningsLoading(true);
      try {
        const { data, error } = await (supabase as any)
          .from("creator_earnings_ledger")
          .select("creator_amount_kes,payment_id")
          .eq("creator_id", user.id);
        if (error) throw error;
        const ledger = (data ?? []) as Array<{ creator_amount_kes: number; payment_id: string }>;
        const paymentIds = ledger.map((row) => row.payment_id).filter(Boolean);
        let paymentTypes: Record<string, string> = {};
        if (paymentIds.length) {
          const { data: payments, error: paymentsError } = await (supabase as any)
            .from("creator_monetization_payments")
            .select("id,payment_type")
            .in("id", paymentIds);
          if (paymentsError) throw paymentsError;
          paymentTypes = Object.fromEntries((payments ?? []).map((row: { id: string; payment_type: string }) => [row.id, row.payment_type]));
        }
        const next = ledger.reduce((totals, row) => {
          const amount = Number(row.creator_amount_kes) || 0;
          totals.total += amount;
          const kind = (paymentTypes[row.payment_id] ?? "").toLowerCase();
          if (kind.includes("tip")) totals.tips += amount;
          else if (kind.includes("subscription")) totals.subscriptions += amount;
          return totals;
        }, { total: 0, subscriptions: 0, tips: 0 });
        if (active) setEarnings(next);
      } catch (error) {
        console.error("Could not load creator earnings:", error);
        if (active) setEarnings({ total: 0, subscriptions: 0, tips: 0 });
      } finally {
        if (active) setEarningsLoading(false);
      }
    }
    void loadCreatorEarnings();
    return () => { active = false; };
  }, [sessionReady, user?.id]);

  const periodLabel = period === "all" ? "Last 365 days" : period === "30" ? "Last 30 days" : "Last 90 days";
  const formatMax = Math.max(1, ...formatPerformance.map((format) => format.engagements));
  const datedTotal = dailyEngagement.reduce((sum, point) => sum + point.count, 0);
  const datedViewsTotal = dailyViews.reduce((sum, point) => sum + point.count, 0);
  const fmtKes = (value: number) => `KSh ${Math.round(value).toLocaleString()}`;
  const attributionByPost = useMemo(() => new Map((creatorAttribution?.content ?? []).map((metric) => [metric.post_id, metric] as const)), [creatorAttribution]);
  const topTrafficSource = creatorAttribution?.trafficSources.find((source) => source.source !== "unknown");
  const insightPostAttribution = insightPost ? creatorAttribution?.content.find((metric) => metric.post_id === insightPost.id) : undefined;
  const contentRows = useMemo(() => {
    const filtered = insightPosts.filter((post) => {
      if (contentFormat === "All") return true;
      if (contentFormat === "Reels") return post.content_type.toLowerCase() === "reel";
      if (contentFormat === "Videos") return post.content_type.toLowerCase() === "video";
      if (contentFormat === "Live") return post.content_type.toLowerCase().includes("live");
      return !["reel", "video"].includes(post.content_type.toLowerCase()) && !post.content_type.toLowerCase().includes("live");
    });
    return [...filtered].sort((a, b) => {
      if (contentSort === "views") return (b.view_count ?? 0) - (a.view_count ?? 0);
      if (contentSort === "likes") return (b.like_count ?? 0) - (a.like_count ?? 0);
      if (contentSort === "comments") return (b.comment_count ?? 0) - (a.comment_count ?? 0);
      if (contentSort === "interactions") return ((b.like_count ?? 0) + (b.comment_count ?? 0) + (b.share_count ?? 0)) - ((a.like_count ?? 0) + (a.comment_count ?? 0) + (a.share_count ?? 0));
      if (contentSort === "shares") return (b.share_count ?? 0) - (a.share_count ?? 0);
      if (contentSort === "retention") return (b.completion_count ?? 0) - (a.completion_count ?? 0);
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
  }, [insightPosts, contentFormat, contentSort]);
  const topContentRows = useMemo(() => [...insightPosts]
    .sort((a, b) => {
      const score = (post: InsightPost) => (post.like_count ?? 0) + (post.comment_count ?? 0) * 2 + (post.share_count ?? 0) * 3;
      return score(b) - score(a) || (b.view_count ?? 0) - (a.view_count ?? 0);
    })
    .slice(0, 3), [insightPosts]);
  const bestFormat = [...formatPerformance].sort((a, b) => b.engagements - a.engagements)[0];
  const bestPost = topContentRows[0];
  const lowInteractionPost = [...insightPosts].filter((post) => (post.view_count ?? 0) >= 10)
    .sort((a, b) => ((a.like_count ?? 0) + (a.comment_count ?? 0) + (a.share_count ?? 0)) / Math.max(1, a.view_count ?? 0)
      - ((b.like_count ?? 0) + (b.comment_count ?? 0) + (b.share_count ?? 0)) / Math.max(1, b.view_count ?? 0))[0];
  const creatorRecommendations = [
    ...(own.length === 0 ? [{ title: "Publish your first post", detail: "Start with a short Reel or useful photo post. A clear opening line helps viewers understand why to keep watching.", action: "Create your first post", tab: "create" as const }] : []),
    ...(bestFormat && bestFormat.engagements > 0 ? [{ title: `Repeat your strongest format: ${bestFormat.label}`, detail: `This format has the most tracked interactions in the selected period (${compact(bestFormat.engagements)} across ${bestFormat.posts} posts). Test a fresh idea in the same format.`, action: "Review format performance", tab: "content" as const }] : []),
    ...(lowInteractionPost ? [{ title: "Strengthen the call to action", detail: "One of your viewed posts has relatively fewer recorded likes, comments and shares. Try ending your next caption with one specific question or useful next step.", action: "Review content", tab: "content" as const }] : []),
    ...(audienceSummary.bestHourReady && audienceSummary.bestHour !== null ? [{ title: "Test your strongest audience hour", detail: `Your recorded activity is strongest around ${String(audienceSummary.bestHour).padStart(2, "0")}:00 EAT. Try publishing then and compare the next few posts; this is a test, not a guarantee.`, action: "View audience activity", tab: "audience" as const }] : []),
    ...(bestPost ? [{ title: "Learn from your top post", detail: `“${(bestPost.caption || bestPost.content_type).slice(0, 72)}” leads your current content by tracked interactions. Reuse its topic or opening style without reposting it unchanged.`, action: "Open top post insights", tab: "top" as const }] : []),
    ...(topTrafficSource ? [{ title: `Test your ${formatCreatorTrafficSource(topTrafficSource.source)} traffic`, detail: `${compact(topTrafficSource.views)} attributed content views came from ${formatCreatorTrafficSource(topTrafficSource.source)} in this period. Keep testing content formats that fit this discovery surface.`, action: "Review traffic sources", tab: "audience" as const }] : []),
  ].slice(0, 3);
  const coachMessage = own.length === 0
    ? "Your creator journey starts with one post. Publish a Reel, video or photo to begin collecting performance signals."
    : bestFormat && bestFormat.engagements > 0
      ? `${bestFormat.label} currently lead your tracked interactions. Use the action plan below to decide what to test next.`
      : "Keep publishing consistently. Nexora will turn recorded views and interactions into practical recommendations as enough data arrives.";

  return (
    <main className="relative min-h-screen space-y-5 overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.16),transparent_38%),radial-gradient(ellipse_at_70%_45%,rgba(8,145,178,0.08),transparent_32%),#09090D] px-3 pb-8 pt-3 text-white sm:px-5">
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-white/80 hover:bg-white/10 hover:text-white">
            <button type="button" onClick={handleBack} aria-label="Go back" className="rounded-full p-2 text-white/80 transition hover:bg-white/10 hover:text-white"><ArrowLeft className="h-5 w-5" /></button>
          </Button>
          <div className="min-w-0">
            <p className="mb-0.5 text-[9px] font-bold tracking-[0.24em] text-violet-300/80">NEXORA CREATOR STUDIO</p>
            <h1 className="truncate text-base font-semibold tracking-tight">{postId ? "Content insights" : "Insights"}</h1>
            <p className="text-[11px] text-white/45">{postId ? "Performance of this post" : "Your creator performance overview"}</p>
          </div>
        </div>
        <label className="shrink-0">
          <span className="sr-only">Analytics date range</span>
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            className="max-w-[132px] rounded-lg border border-white/10 bg-[#14141B] px-2.5 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-violet-500"
          >
            <option value="all">All available</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
      </header>

      {postId && (
        <section className="space-y-4">
          {insightPost ? <>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.16)]">
              <p className="text-xs text-white/45">{insightPost.content_type.toUpperCase()} · Published {new Date(insightPost.created_at).toLocaleDateString()}</p>
              <h2 className="mt-2 line-clamp-3 text-base font-semibold">{insightPost.caption || "Your published content"}</h2>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <MetricCard label="Views" value={compact(insightPost.view_count ?? 0)} icon={Eye} note="Recorded viewer total" />
              <MetricCard label="Likes" value={compact(insightPost.like_count ?? 0)} icon={Heart} />
              <MetricCard label="Comments" value={compact(insightPost.comment_count ?? 0)} icon={MessageCircle} />
              <MetricCard label="Shares" value={compact(insightPost.share_count ?? 0)} icon={Share2} />
              <MetricCard label="Completed plays" value={compact(insightPost.completion_count ?? 0)} icon={Play} note="Raw completed-play count" />
              <MetricCard label="Unique reach" value={audienceLoading ? "—" : compact(insightPostAttribution?.unique_reach ?? 0)} icon={Users} note="Signed-in distinct viewers" />
              <MetricCard label="Impressions" value={audienceLoading ? "—" : compact(insightPostAttribution?.impressions ?? 0)} icon={Eye} note="Signed-in visible displays" />
              <MetricCard label="Avg watch" value={audienceLoading ? "—" : formatWatchDuration(insightPostAttribution?.average_watch_seconds ?? 0)} icon={Timer} note="Per recorded viewer-day" />
              <MetricCard label="Completion rate" value={audienceLoading ? "—" : `${insightPostAttribution?.completion_rate ?? 0}%`} icon={Play} />
              <MetricCard label="Replay rate" value={audienceLoading ? "—" : `${insightPostAttribution?.replay_rate ?? 0}%`} icon={RefreshCw} />
            </div>
            <section className="rounded-xl border border-white/[0.08] bg-[#14141B] p-3">
              <h3 className="text-xs font-semibold">This post’s traffic sources</h3>
              {insightPostAttribution?.traffic_sources.length ? (
                <div className="mt-2 space-y-2">
                  {insightPostAttribution.traffic_sources.map((source) => (
                    <div key={source.source} className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-white/65">{formatCreatorTrafficSource(source.source)}</span>
                      <span className="tabular-nums text-white/50">{compact(source.views)} views</span>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-2 text-[11px] text-white/40">Per-post source data appears as signed-in views are recorded.</p>}
            </section>
          </> : viewsLoading ? <EmptyInsight>Loading this content’s insights…</EmptyInsight> : <EmptyInsight>{analyticsError || "This content is unavailable or does not belong to your account."}</EmptyInsight>}
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-xs text-white/55">Views over time</p><p className="mt-1 text-3xl font-bold tabular-nums">{viewsLoading ? "—" : compact(datedViewsTotal)}</p></div>
              <Eye className="h-5 w-5 text-cyan-300" />
            </div>
            {viewsLoading ? <div className="mt-4"><EmptyInsight>Loading view history…</EmptyInsight></div>
              : dailyViews.length ? <ViewsChart data={dailyViews} />
              : <div className="mt-4"><EmptyInsight>Daily view history will appear as people view this content. Older total views are not backfilled into dates.</EmptyInsight></div>}
          </section>
          <p className="text-center text-[11px] text-white/40">View counts exclude your own views and count each signed-in viewer once per day.</p>
        </section>
      )}

      {!postId && <nav className="grid grid-cols-5 gap-1.5 rounded-2xl border border-white/10 bg-gradient-to-r from-[#171522] via-[#171725] to-[#111820] p-2 shadow-inner" role="tablist" aria-label="Creator analytics">
        {([
          { name: "Home", icon: HomeIcon, tone: "from-violet-500/25 to-purple-500/10", iconTone: "text-violet-200", active: "border-violet-300/40 bg-violet-500/20 shadow-[0_0_18px_rgba(139,92,246,0.18)]" },
          { name: "Performance", icon: TrendingUp, tone: "from-cyan-500/25 to-blue-500/10", iconTone: "text-cyan-200", active: "border-cyan-300/40 bg-cyan-500/20 shadow-[0_0_18px_rgba(34,211,238,0.16)]" },
          { name: "Content", icon: FileText, tone: "from-amber-500/25 to-orange-500/10", iconTone: "text-amber-200", active: "border-amber-300/40 bg-amber-500/20 shadow-[0_0_18px_rgba(245,158,11,0.16)]" },
          { name: "Audience", icon: Users, tone: "from-emerald-500/25 to-teal-500/10", iconTone: "text-emerald-200", active: "border-emerald-300/40 bg-emerald-500/20 shadow-[0_0_18px_rgba(16,185,129,0.16)]" },
          { name: "Studio", icon: Sparkles, tone: "from-fuchsia-500/25 to-pink-500/10", iconTone: "text-fuchsia-200", active: "border-fuchsia-300/40 bg-fuchsia-500/20 shadow-[0_0_18px_rgba(217,70,239,0.16)]" },
        ] as const).map(({ name, icon: Icon, tone, iconTone, active }) => (
          <button key={name} type="button" role="tab" aria-label={name} aria-selected={tab === name} onClick={() => setTab(name)}
            className={`group flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border px-0.5 py-2.5 text-[10px] font-bold transition-all duration-200 sm:gap-2 sm:py-3 sm:text-xs ${tab === name ? active + " text-white" : "border-transparent text-white/55 hover:border-white/10 hover:bg-white/[0.04] hover:text-white/90"}`}>
            <span className={`grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-gradient-to-br ${tone} transition-transform duration-200 group-hover:scale-105 sm:h-10 sm:w-10`}>
              <Icon className={`h-5 w-5 ${iconTone}`} strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className="truncate">{name}</span>
          </button>
        ))}
      </nav>}

      {!postId && <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-white/40">{periodLabel} · Based on your published content and verified creator earnings</p>
        <button type="button" onClick={() => setGlossaryOpen(true)} className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-violet-300"><Info className="h-3.5 w-3.5" /> Metrics</button>
      </div>}

      {!postId && tab === "Home" && (
        <div className="space-y-3.5">
          <section className="grid grid-cols-2 gap-2">
            <MetricCard label="Views" value={viewsLoading ? "—" : compact(datedViewsTotal)} icon={Eye} note={periodLabel} />
            <MetricCard label="Interactions" value={analyticsLoading ? "—" : compact(datedTotal)} icon={Heart} note={periodLabel} />
            <MetricCard label="Followers" value={socialLoading ? "—" : compact(followers)} icon={Users} note="Current audience" />
            <MetricCard label="Watch time" value={audienceLoading ? "—" : formatWatchDuration(audienceSummary.watchSeconds)} icon={Timer} note="Recorded video watch time" />
          </section>
          <section className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setTab("Content")} className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-3 text-left text-xs font-semibold text-violet-100">View content performance <span className="float-right">→</span></button>
            <button type="button" onClick={() => setTab("Audience")} className="rounded-xl border border-white/10 bg-[#14141B] p-3 text-left text-xs font-semibold text-white/75">View audience insights <span className="float-right">→</span></button>
          </section>
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-2">
              <div><h2 className="text-sm font-semibold">Views over time</h2><p className="mt-1 text-[11px] text-white/40">{periodLabel} · daily recorded viewers</p></div>
              <button type="button" onClick={() => setTab("Performance")} className="text-xs font-semibold text-violet-300">See details</button>
            </div>
            {viewsLoading ? <div className="py-8"><EmptyInsight>Loading your view insights…</EmptyInsight></div> : dailyViews.length ? <ViewsChart data={dailyViews} /> : <div className="py-5"><EmptyInsight>View activity will appear here as people discover your posts.</EmptyInsight></div>}
          </section>
          <section className="relative flex items-start gap-3 overflow-hidden rounded-2xl border border-violet-300/20 bg-gradient-to-br from-[#241447] via-[#171421] to-[#101820] p-4 shadow-[0_16px_45px_rgba(76,29,149,0.18)]">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-violet-300" />
            <div className="min-w-0"><p className="text-xs font-semibold text-violet-200">Nexora Creator Coach</p><p className="mt-1 text-sm leading-relaxed text-white/80">{coachMessage}</p>
              <Link to="/create" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-violet-200">Create content <ArrowUpRight className="h-3 w-3" /></Link>
            </div>
          </section>

          <CreatorGrowthLab userId={user?.id} />
          <StoryPerformanceCenter />
          <section className="rounded-2xl border border-cyan-300/15 bg-gradient-to-br from-[#10202B] via-[#14141B] to-[#171426] p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2"><div><h2 className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-cyan-300" /> Your growth action plan</h2><p className="mt-1 text-[10px] text-white/40">Practical ideas based on your recorded performance</p></div><span className="rounded-full bg-cyan-300/10 px-2 py-1 text-[9px] font-semibold text-cyan-200">CREATOR COACH</span></div>
            {analyticsLoading || audienceLoading ? <p className="py-3 text-xs text-white/45">Analysing your latest creator signals…</p> : creatorRecommendations.length ? <div className="space-y-2">{creatorRecommendations.map((item, index) => <div key={item.title} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><p className="text-xs font-semibold text-white/90">{index + 1}. {item.title}</p><p className="mt-1 text-[11px] leading-relaxed text-white/55">{item.detail}</p>{item.tab === "create" ? <Link to="/create" className="mt-2 inline-flex text-[10px] font-semibold text-cyan-200">{item.action} →</Link> : item.tab === "top" && bestPost ? <Link to="/dashboard" search={{ postId: bestPost.id }} className="mt-2 inline-flex text-[10px] font-semibold text-cyan-200">{item.action} →</Link> : <button type="button" onClick={() => setTab(item.tab === "audience" ? "Audience" : "Content")} className="mt-2 text-[10px] font-semibold text-cyan-200">{item.action} →</button>}</div>)}</div> : <EmptyInsight>Publish a few posts and collect audience activity to unlock tailored growth ideas.</EmptyInsight>}
            <p className="mt-2 text-[9px] text-white/35">Recommendations are suggestions from available data, not promises of reach or earnings.</p>
          </section>
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-3.5 shadow-[0_14px_40px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-2"><div><p className="text-xs text-white/50">Verified creator earnings & wallet</p><p className="mt-1 text-2xl font-bold tabular-nums">{earningsLoading ? "—" : fmtKes(earnings.total)}</p></div><Wallet className="h-6 w-6 text-emerald-300" /></div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div><p className="text-[10px] text-white/45">Subscriptions</p><p className="mt-1 text-sm font-semibold">{earningsLoading ? "—" : fmtKes(earnings.subscriptions)}</p></div>
              <div><p className="text-[10px] text-white/45">Tips</p><p className="mt-1 text-sm font-semibold">{earningsLoading ? "—" : fmtKes(earnings.tips)}</p></div>
            </div>
            <p className="mt-3 text-[10px] text-white/40">All-time creator share recorded in the verified earnings ledger. Paystack / M-Pesa processing fees and payout eligibility are handled separately.</p>
            <Link to="/wallet" className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white">Open wallet <ArrowUpRight className="h-4 w-4" /></Link>
          </section>

          <section className="flex flex-wrap gap-2">
            <Link to="/create" className="rounded-lg border border-white/10 bg-[#14141B] px-3 py-2 text-[11px] font-semibold text-white/75">Create · {drafts.length} drafts</Link>
            <Link to="/wallet" className="rounded-lg border border-white/10 bg-[#14141B] px-3 py-2 text-[11px] font-semibold text-white/75">Wallet</Link>
            <Link to="/account-status" className="rounded-lg border border-white/10 bg-[#14141B] px-3 py-2 text-[11px] font-semibold text-white/75">Account health</Link>
            <Link to="/promote-content" className="rounded-lg border border-white/10 bg-[#14141B] px-3 py-2 text-[11px] font-semibold text-white/75">Promote</Link>
            <button type="button" onClick={() => setGlossaryOpen(true)} className="rounded-lg border border-white/10 bg-[#14141B] px-3 py-2 text-[11px] font-semibold text-white/75">Metric guide</button>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Top performing content</h2><button type="button" onClick={() => { setContentSort("interactions"); setTab("Content"); }} className="text-xs font-medium text-violet-300">View all</button></div>
            {topContentRows.length ? <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
              {topContentRows.map((post, index) => <Link key={post.id} to="/dashboard" search={{ postId: post.id }} className="w-[148px] shrink-0 snap-start rounded-xl border border-white/10 bg-[#14141B] p-2">
                <div className="relative"><ContentThumbnail post={post} className="aspect-[5/4]" /><span className="absolute left-1.5 top-1.5 rounded-full bg-black/75 px-1.5 py-0.5 text-[9px]">#{index + 1}</span></div>
                <p className="mt-1.5 truncate text-[11px] font-semibold">{post.caption || `Your ${post.content_type}`}</p>
                <p className="mt-1 text-[10px] text-white/45">{compact((post.like_count ?? 0) + (post.comment_count ?? 0) + (post.share_count ?? 0))} interactions · {compact(post.view_count ?? 0)} views</p>
              </Link>)}
            </div> : <EmptyInsight>Publish content to see your top performers here.</EmptyInsight>}
          </section>
        </div>
      )}

      {!postId && tab === "Performance" && (
        <div className="space-y-3.5">
          <section className="space-y-3">
            <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Performance over time</h2><p className="mt-1 text-[11px] text-white/40">Choose a metric to update the chart</p></div><TrendingUp className="h-5 w-5 text-violet-300" /></div>
            <div className="flex snap-x gap-2 overflow-x-auto pb-1">
              <button type="button" onClick={() => setPerformanceMetric("views")} className={`min-w-[125px] snap-start rounded-xl border p-3 text-left ${performanceMetric === "views" ? "border-violet-400 bg-violet-500/10" : "border-white/10 bg-[#14141B]"}`}><p className="text-[10px] text-white/45">Views</p><p className="mt-1 text-xl font-bold">{viewsLoading ? "—" : compact(datedViewsTotal)}</p><p className="mt-1 text-[10px] text-white/40">Daily unique viewers</p></button>
              <button type="button" onClick={() => setPerformanceMetric("interactions")} className={`min-w-[125px] snap-start rounded-xl border p-3 text-left ${performanceMetric === "interactions" ? "border-violet-400 bg-violet-500/10" : "border-white/10 bg-[#14141B]"}`}><p className="text-[10px] text-white/45">Interactions</p><p className="mt-1 text-xl font-bold">{analyticsLoading ? "—" : compact(datedTotal)}</p><p className="mt-1 text-[10px] text-white/40">Likes, comments, reposts</p></button>
              <div className="min-w-[125px] rounded-xl border border-white/10 bg-[#14141B] p-3"><p className="text-[10px] text-white/45">Followers</p><p className="mt-1 text-xl font-bold">{socialLoading ? "—" : compact(followers)}</p><p className="mt-1 text-[10px] text-white/40">Current total · no daily history</p></div>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.16)]">
              {performanceMetric === "views" ? (viewsLoading ? <EmptyInsight>Loading view history…</EmptyInsight> : dailyViews.length ? <ViewsChart data={dailyViews} /> : <EmptyInsight>Daily view history will appear as signed-in viewers watch your content. Older totals are not backfilled into dates.</EmptyInsight>)
                : (analyticsLoading ? <EmptyInsight>Loading interaction history…</EmptyInsight> : dailyEngagement.length ? <EngagementChart data={dailyEngagement} /> : <EmptyInsight>New likes, comments and reposts will appear here as activity is recorded.</EmptyInsight>)}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Interactions by content format</h2>
            <div className="rounded-xl border border-white/[0.08] bg-[#14141B] p-4">
              {analyticsLoading ? <p className="text-xs text-white/45">Loading format performance…</p> : analyticsError ? <p className="text-xs text-white/45">Format analytics are unavailable right now.</p> : formatPerformance.map(({ label, engagements, posts: postCount, icon: Icon }) => <div key={label} className="mb-4 last:mb-0"><div className="mb-2 flex items-center justify-between gap-2 text-xs"><span className="flex items-center gap-2 text-white/75"><Icon className="h-3.5 w-3.5 text-violet-300" />{label}</span><span className="tabular-nums text-white/55">{compact(engagements)} interactions · {postCount} posts</span></div><div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-500" style={{ width: `${engagements / formatMax * 100}%` }} /></div></div>)}
            </div>
          </section>
          <section className="grid grid-cols-2 gap-2">
            <MetricCard label="Likes" value={analyticsLoading ? "—" : compact(engagementBreakdown.likes)} icon={Heart} />
            <MetricCard label="Comments" value={analyticsLoading ? "—" : compact(engagementBreakdown.comments)} icon={MessageCircle} />
            <MetricCard label="Shares" value={analyticsLoading ? "—" : compact(engagementBreakdown.shares)} icon={Share2} />
            <MetricCard label="Saves" value={audienceLoading ? "—" : compact(audienceSummary.saves)} icon={Bookmark} />
            <MetricCard label="Watch time" value={audienceLoading ? "—" : formatWatchDuration(audienceSummary.watchSeconds)} icon={Timer} />
            <MetricCard label="Completed plays" value={audienceLoading ? "—" : compact(audienceSummary.completions)} icon={Play} />
          </section>
          <p className="text-[10px] text-white/35">Follower history starts at rollout; earlier follow and unfollow events are not backfilled. Reach counts distinct signed-in viewers; impressions count separately recorded signed-in displays. Anonymous exposure is not included.</p>
        </div>
      )}

      {!postId && tab === "Content" && (
        <div className="space-y-3">
          <section className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Your content</h2><p className="mt-1 text-[11px] text-white/40">{contentRows.length} published items · real post counters</p></div><button type="button" disabled={viewsLoading} onClick={() => setContentRefreshKey((current) => current + 1)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-white/70 disabled:opacity-50" aria-label="Refresh creator content analytics"><RefreshCw className={`h-3.5 w-3.5 ${viewsLoading ? "animate-spin" : ""}`} /> Refresh</button><button type="button" onClick={() => {
            const headers = ["Content ID","Type","Caption","Published","Views","Likes","Comments","Shares","Completed plays","Unique reach","Impressions","Average watch seconds","Completion rate","Replay rate","Top traffic source"];
            const rows = contentRows.map((post) => { const metric = attributionByPost.get(post.id); return [post.id,post.content_type,post.caption ?? "",post.created_at ?? "",post.view_count ?? 0,post.like_count ?? 0,post.comment_count ?? 0,post.share_count ?? 0,post.completion_count ?? 0,metric?.unique_reach ?? 0,metric?.impressions ?? 0,metric?.average_watch_seconds ?? 0,metric?.completion_rate ?? 0,metric?.replay_rate ?? 0,metric?.traffic_sources[0] ? formatCreatorTrafficSource(metric.traffic_sources[0].source) : ""]; });
            const csv = [headers,...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g,'""')}"`).join(",")).join("\n");
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
            const anchor = document.createElement("a"); anchor.href = url; anchor.download = "nexora-content-analytics.csv"; anchor.click(); URL.revokeObjectURL(url);
          }} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-violet-200"><Download className="h-3.5 w-3.5" /> Export CSV</button><button type="button" onClick={() => window.print()} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-white/65"><FileText className="h-3.5 w-3.5" /> Print / PDF</button></section>
          <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1">{(["All","Reels","Videos","Posts","Live"] as const).map((format) => <button key={format} type="button" onClick={() => setContentFormat(format)} className={`shrink-0 snap-start rounded-full px-3 py-1.5 text-[11px] font-semibold ${contentFormat === format ? "bg-violet-600 text-white" : "border border-white/10 bg-[#14141B] text-white/55"}`}>{format}</button>)}</div>
          <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1">{([{key:"latest",label:"Latest"},{key:"views",label:"Top views"},{key:"likes",label:"Most liked"},{key:"comments",label:"Most commented"},{key:"interactions",label:"Top interactions"},{key:"shares",label:"Most shared"},{key:"retention",label:"Completed plays"}] as const).map(({key,label}) => <button key={key} type="button" onClick={() => setContentSort(key)} className={`shrink-0 snap-start rounded-full border px-3 py-1.5 text-[11px] ${contentSort === key ? "border-violet-400/60 bg-violet-500/10 text-violet-200" : "border-white/10 text-white/50"}`}>{label}</button>)}</div>
          <div className="space-y-2">{contentRows.length ? contentRows.map((post) => <Link key={post.id} to="/dashboard" search={{postId:post.id}} className="flex items-center gap-3 rounded-xl border border-white/[0.09] bg-gradient-to-r from-[#191827] to-[#13141B] p-2.5 transition-all duration-200 hover:border-violet-400/30 hover:bg-[#1A1925]">
            <ContentThumbnail post={post} className="h-16 w-14 shrink-0" />
            <div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-semibold">{post.caption || `Your ${post.content_type}`}</p><span className="shrink-0 rounded-full bg-white/5 px-2 py-1 text-[9px] text-white/55">{post.content_type}</span></div><p className="mt-1 text-[10px] text-white/40">{post.created_at ? new Date(post.created_at).toLocaleDateString() : "Date unavailable"} · {compact(post.view_count ?? 0)} views</p><div className="mt-1 flex flex-wrap gap-3 text-[10px] text-white/50"><span>♥ {compact(post.like_count ?? 0)}</span><span>▤ {compact(post.comment_count ?? 0)}</span><span>↗ {compact(post.share_count ?? 0)}</span><span>✓ {compact(post.completion_count ?? 0)} completed plays</span></div>{attributionByPost.has(post.id) && <p className="mt-1 text-[10px] text-cyan-200/75">{compact(attributionByPost.get(post.id)?.unique_reach ?? 0)} reach · {compact(attributionByPost.get(post.id)?.impressions ?? 0)} impressions · {attributionByPost.get(post.id)?.completion_rate ?? 0}% completion{attributionByPost.get(post.id)?.traffic_sources[0]?.source ? ` · ${formatCreatorTrafficSource(attributionByPost.get(post.id)?.traffic_sources[0]?.source ?? "unknown")}` : ""}</p>}</div>
          </Link>) : <EmptyInsight>No content matches this filter yet.</EmptyInsight>}</div>
          <p className="text-[10px] text-white/35">Reach, impressions and traffic-source history begin at rollout; older view totals are not backfilled into attribution. Total watch time is aggregated from recorded player signals. Viewer-level retention curves and skip rate are not yet measured reliably. Completed plays remain a raw count.</p>
        </div>
      )}

      {!postId && tab === "Studio" && (
        <section className="space-y-3" aria-label="Creator Studio controls">
          <div>
            <h2 className="text-sm font-semibold text-white">Studio controls</h2>
            <p className="mt-1 text-xs text-white/50">Publishing tools, community settings and creator account controls.</p>
          </div>
          <CreatorStudio />
        </section>
      )}

      {!postId && tab === "Audience" && (
        <div className="space-y-3">
          <section className="flex items-center justify-between gap-3 rounded-xl border border-cyan-300/15 bg-[#14141B] p-3">
            <div className="min-w-0"><h2 className="text-xs font-semibold">Your audience data</h2><p className="mt-1 text-[10px] text-white/45">Download aggregate growth and discovery metrics. No viewer identities or contact details are included.</p></div>
            <button type="button" disabled={audienceLoading || !creatorAttribution} onClick={() => {
              if (!creatorAttribution) return;
              const csv = buildCreatorAudienceReportCsv(creatorAttribution, periodLabel);
              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
              const anchor = document.createElement("a");
              anchor.href = url; anchor.download = "nexora-audience-report.csv"; anchor.click();
              URL.revokeObjectURL(url);
            }} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-[10px] font-semibold text-cyan-100 disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Export report</button>
          </section>
          <section className="grid grid-cols-2 gap-2"><MetricCard label="Followers" value={socialLoading ? "—" : compact(followers)} icon={Users} note="Current total" /><MetricCard label="New follows" value={audienceLoading ? "—" : compact(creatorAttribution?.newFollows ?? newFollowers)} icon={UserPlus} note={`${periodLabel} · recorded follows`} /><MetricCard label="Unfollows" value={audienceLoading ? "—" : compact(creatorAttribution?.unfollows ?? 0)} icon={Users} note="Recorded unfollows" /><MetricCard label="Net growth" value={audienceLoading ? "—" : `${(creatorAttribution?.netFollowers ?? 0) > 0 ? "+" : ""}${compact(creatorAttribution?.netFollowers ?? 0)}`} icon={TrendingUp} note="Follows minus unfollows" /><MetricCard label="Unique reach" value={audienceLoading ? "—" : compact(creatorAttribution?.uniqueReach ?? 0)} icon={Eye} note="Signed-in distinct viewers" /><MetricCard label="Impressions" value={audienceLoading ? "—" : compact(creatorAttribution?.impressions ?? 0)} icon={ImageIcon} note="Signed-in visible displays" /></section>
          <section className="rounded-2xl border border-violet-300/15 bg-gradient-to-br from-[#1A1727] via-[#14141B] to-[#10151C] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.18)]"><div className="mb-2 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Daily follower growth</h2><p className="mt-1 text-[11px] text-white/45">Follows, unfollows and net change · {periodLabel}</p></div><UserPlus className="h-5 w-5 text-violet-300" /></div>{audienceLoading ? <EmptyInsight>Loading follower history…</EmptyInsight> : creatorAttribution?.dailyFollowers.length ? <div className="max-h-64 space-y-2 overflow-y-auto">{creatorAttribution.dailyFollowers.slice(-14).reverse().map((day) => <div key={day.date} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.035] px-3 py-2 text-[11px]"><span className="w-16 shrink-0 text-white/55">{formatDay(day.date)}</span><span className="text-emerald-300">+{day.follows}</span><span className="text-rose-300">−{day.unfollows}</span><span className={`font-semibold tabular-nums ${day.net < 0 ? "text-rose-300" : "text-cyan-200"}`}>{day.net > 0 ? "+" : ""}{day.net}</span></div>)}</div> : <EmptyInsight>Daily follower history starts when Nexora begins recording follow and unfollow events.</EmptyInsight>}<p className="mt-2 text-[10px] text-white/35">New history only; earlier follows and unfollows are not reconstructed.</p></section>
          <section className="rounded-2xl border border-white/[0.08] bg-[#14141B]/90 p-4"><h2 className="mb-3 text-sm font-semibold">Audience engagement</h2><div className="grid grid-cols-2 gap-2"><MetricCard label="Likes" value={audienceLoading ? "—" : compact(audienceSummary.likes)} icon={Heart} /><MetricCard label="Comments" value={audienceLoading ? "—" : compact(audienceSummary.comments)} icon={MessageCircle} /><MetricCard label="Shares" value={audienceLoading ? "—" : compact(audienceSummary.shares)} icon={Share2} /><MetricCard label="Saves" value={audienceLoading ? "—" : compact(audienceSummary.saves)} icon={Bookmark} /></div><p className="mt-2 text-[10px] text-white/35">Counts include recorded interactions on your published content during {periodLabel}.</p><div className="mt-3 border-t border-white/[0.07] pt-3"><h3 className="text-xs font-semibold">Followers vs. non-followers</h3><p className="mt-1 text-xs text-white/45">Traffic sources are shown when an app surface is recorded. Follower-versus-non-follower reach is not yet attributed.</p></div></section>
          <section className="rounded-2xl border border-white/[0.08] bg-[#14141B]/90 p-4"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Traffic sources</h2><p className="mt-1 text-[10px] text-white/40">Attributed signed-in views · {periodLabel}</p></div><Share2 className="h-4 w-4 text-cyan-300" /></div>{audienceLoading ? <EmptyInsight>Loading traffic sources…</EmptyInsight> : creatorAttribution?.trafficSources.length ? <div className="space-y-2">{creatorAttribution.trafficSources.map((source) => { const max = Math.max(1, ...creatorAttribution.trafficSources.map((item) => item.views)); return <div key={source.source}><div className="mb-1 flex justify-between text-[11px]"><span className="text-white/70">{formatCreatorTrafficSource(source.source)}</span><span className="tabular-nums text-white/50">{compact(source.views)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: `${source.views / max * 100}%` }} /></div></div>})}</div> : <EmptyInsight>Traffic-source data will appear as Nexora records content displays and views.</EmptyInsight>}<p className="mt-2 text-[10px] text-white/35">Only signed-in, recorded views are included. Sources are shown only when the app surface is explicitly recorded. Reach, impressions and source history begin at rollout; older view totals are not backfilled.</p></section>
          <section className="rounded-2xl border border-white/[0.08] bg-[#14141B]/90 p-4"><h2 className="mb-3 text-sm font-semibold">Video retention</h2><div className="grid grid-cols-2 gap-2"><MetricCard label="Average watch" value={audienceLoading ? "—" : formatWatchDuration(creatorAttribution?.averageWatchSeconds ?? 0)} icon={Timer} note="Per recorded viewer-day" /><MetricCard label="Completion rate" value={audienceLoading ? "—" : `${creatorAttribution?.completionRate ?? 0}%`} icon={Play} note="Viewer-days with a completion" /><MetricCard label="Replay rate" value={audienceLoading ? "—" : `${creatorAttribution?.replayRate ?? 0}%`} icon={RefreshCw} note="Viewer-days with a replay" /><MetricCard label="Watch time" value={audienceLoading ? "—" : formatWatchDuration(creatorAttribution?.watchSeconds ?? audienceSummary.watchSeconds)} icon={Clock3} /></div><p className="mt-2 text-[10px] text-white/35">Rates use recorded viewer-days, not individual people across all time. They are not viewer-level drop-off curves.</p></section>
          <details className="rounded-xl border border-white/[0.08] bg-[#14141B] px-3 py-2.5">
            <summary className="cursor-pointer list-none text-xs font-semibold text-white/70">Additional insights · privacy protected</summary>
            <p className="mt-2 text-[11px] leading-relaxed text-white/45">Audience age, gender and precise locations are not collected. Traffic sources are shown only when Nexora records a known entry surface.</p>
          </details>
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#191827] via-[#14141B] to-[#111820] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.16)]"><div className="flex items-center gap-2"><Timer className="h-4 w-4 text-violet-300" /><h2 className="text-sm font-semibold">Best time to post · EAT (GMT+03:00)</h2></div><div className="mt-3">{audienceLoading ? <EmptyInsight>Analysing recorded activity…</EmptyInsight> : audienceSummary.bestHourReady && audienceSummary.bestHour !== null ? <div className="rounded-xl border border-violet-300/15 bg-violet-400/[0.07] p-3"><p className="text-lg font-bold text-violet-200">{String(audienceSummary.bestHour).padStart(2, "0")}:00–{String((audienceSummary.bestHour + 1) % 24).padStart(2, "0")}:00 EAT</p><p className="mt-1 text-[11px] text-white/55">Strongest observed activity hour · {compact(audienceSummary.bestHourSample)} events across {audienceSummary.activeDays} active days.</p></div> : <EmptyInsight>Not enough history yet. Nexora needs at least 20 recorded audience actions across 5 different days before suggesting a posting hour. Current sample: {compact(audienceSummary.eventCount)} events across {audienceSummary.activeDays} days.</EmptyInsight>}</div><div className="mt-3 grid grid-cols-6 gap-1">{Array.from({length:24},(_,hour)=>{const count=audienceHourly.find((item)=>item.hour===hour)?.count??0;const max=Math.max(1,...audienceHourly.map((item)=>item.count));return <div key={hour} className="min-w-0 text-center"><div className="flex h-8 items-end overflow-hidden rounded-md bg-white/[0.04]"><div className="w-full rounded-sm bg-gradient-to-t from-violet-600 to-cyan-300" style={{height:`${Math.max(count?8:2,(count/max)*100)}%`,opacity:count?0.95:0.16}} /></div><p className="mt-1 text-[9px] text-white/40">{hour%3===0?String(hour).padStart(2,"0"):""}</p></div>})}</div><p className="mt-2 text-[10px] text-white/35">Hourly activity uses recorded follows and content interactions, converted to East Africa Time. Recommendations appear only after a minimum sample.</p></section>
        </div>
      )}

      {glossaryOpen && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" role="presentation" onClick={() => setGlossaryOpen(false)}>
          <section role="dialog" aria-modal="true" aria-labelledby="metric-glossary-title" onClick={(event) => event.stopPropagation()} className="max-h-[82dvh] w-full max-w-xl overflow-hidden rounded-t-3xl border border-white/10 bg-[#111118] shadow-2xl sm:rounded-3xl">
            <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4"><div><h2 id="metric-glossary-title" className="text-base font-bold">Metric glossary</h2><p className="mt-1 text-[11px] text-white/45">What each number means and how to use it</p></div><button type="button" onClick={() => setGlossaryOpen(false)} className="rounded-full border border-white/10 px-3 py-1.5 text-xs">Close</button></div>
            <div className="grid grid-cols-4 gap-1 border-b border-white/10 p-2">{(["Home","Performance","Content","Audience"] as const).map((item) => <button key={item} type="button" onClick={() => setGlossaryTab(item)} className={`rounded-lg px-1 py-2 text-[10px] font-semibold ${glossaryTab === item ? "bg-violet-600 text-white" : "text-white/45"}`}>{item}</button>)}</div>
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto p-4 text-sm">
              {glossaryTab === "Home" && <><div><p className="font-semibold">Creator earnings</p><p className="mt-1 text-xs leading-relaxed text-white/55">Your creator share recorded in the verified earnings ledger, shown in KES. It is not the gross payment amount.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Check the wallet for available balance and payout actions.</p></div><div><p className="font-semibold">Followers</p><p className="mt-1 text-xs text-white/55">The current number of accounts following your profile.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Invite viewers to follow at the end of useful content.</p></div></>}
              {glossaryTab === "Performance" && <><div><p className="font-semibold">Views</p><p className="mt-1 text-xs text-white/55">Unique signed-in viewers counted at most once per post per UTC day. Daily history only includes recorded events.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Compare view spikes with the posts you published on those dates.</p></div><div><p className="font-semibold">Interactions</p><p className="mt-1 text-xs text-white/55">Likes, comments and reposts recorded on your published posts.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Make the next action clear—ask a focused question or invite a share.</p></div><div><p className="font-semibold">Net followers</p><p className="mt-1 text-xs text-white/55">Follows gained minus unfollows. Nexora does not yet store the daily follow/unfollow history needed to calculate this trend.</p></div></>}
              {glossaryTab === "Content" && <><div><p className="font-semibold">Completed plays</p><p className="mt-1 text-xs text-white/55">The raw completed-play counter saved for an item. It is not a completion percentage or average watch time.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Use the counter to compare content cautiously until watch-time analytics are available.</p></div><div><p className="font-semibold">Shares</p><p className="mt-1 text-xs text-white/55">Share count stored on the published content record.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Make content easy to send to a friend who would find it useful.</p></div></>}
              {glossaryTab === "Audience" && <><div><p className="font-semibold">Audience locations and active times</p><p className="mt-1 text-xs text-white/55">These require privacy-safe audience attribution and hourly activity events. They are not available yet.</p><p className="mt-1 text-[11px] text-violet-300">Tip: Ask your community when they prefer new posts while Nexora builds these insights.</p></div><div><p className="font-semibold">Traffic sources</p><p className="mt-1 text-xs text-white/55">The entry point that led someone to your content, such as Reels Feed, Explore, Search, an external link or a message. Source attribution is not yet tracked.</p></div></>}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
