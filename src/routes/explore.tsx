import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Search, SearchX, Play, Layers, Sparkles, TrendingUp, Flame, Hash, X, Plus, Trophy, ChevronRight, Heart, MessageCircle, Repeat2, Share2, Eye, Bookmark } from "lucide-react";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";
import { places } from "@/features/core/data";
import { matchesPost, canDiscover } from "@/features/core/tools";
import { PostCard } from "@/components/nexora/PostCard";
import { Avatar, DemoBadge, EmptyState } from "@/components/nexora/ui";
import { StrictMediaGrid } from "@/components/nexora/StrictMediaFeed";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { normalizeMediaFraming } from "@/lib/media-framing";
import { getMediaPlaybackRoute } from "@/lib/media-classification";
import { TechnologyVideoShelf } from "@/components/nexora/TechnologyVideoFeed";
import { NewsStream } from "@/components/nexora/NewsStream";
import { EducationDiscovery } from "@/components/nexora/EducationDiscovery";
import { ComedyVideoStream } from "@/components/nexora/ComedyVideoStream";
import { SponsoredBoostFeed } from "@/components/nexora/SponsoredBoostFeed";
import { EntertainmentDiscovery } from "@/components/nexora/EntertainmentDiscovery";
import { MerchantStorefront } from "@/components/nexora/MerchantStorefront";
import { rankWithCreatorDiversity, scoreMeaningfulEngagement } from "@/lib/discovery-ranking";

export const Route = createFileRoute("/explore")({
  validateSearch: (search: Record<string, unknown>) => ({
    post: typeof search.post === "string" ? search.post : "",
    category: typeof search.category === "string" && (categories as readonly string[]).includes(search.category)
      ? search.category
      : "All",
  }),
  head: () => ({ meta: [
    { title: "Explore — NEXORA" },
    { name: "description", content: "Discover real NEXORA accounts, public posts, places and watch titles." },
    { property: "og:title", content: "Explore — NEXORA" },
    { property: "og:description", content: "Discover creators, conversations and videos shaped by your interests." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Explore,
});

const categories = ["All", "Reels", "Videos", "Entertainment", "Comedy", "Education", "News", "Creators", "Posts", "Collabs", "Places", "Shop"] as const;
const gradients = [
  "linear-gradient(145deg,#312e81,#7c3aed 52%,#c026d3)",
  "linear-gradient(145deg,#064e3b,#0f766e 52%,#06b6d4)",
  "linear-gradient(145deg,#881337,#e11d48 54%,#f97316)",
  "linear-gradient(145deg,#172554,#1d4ed8 55%,#0891b2)",
];

export function Explore() {
  const { post: requestedPostId, category: requestedCategory } = Route.useSearch();
  const navigate = useNavigate();
  const { posts, passport } = useApp();
  const { muted, toggleMute } = useWorkspace();
  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const requestRef = useRef(0);
  const [tab, setTab] = useState<string>(requestedCategory ?? "All");
  const [feedbackHiddenIds, setFeedbackHiddenIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const handleFeedback = (event: Event) => {
      const detail = (event as CustomEvent<{ postIds?: string[] }>).detail;
      if (!Array.isArray(detail?.postIds)) return;
      setFeedbackHiddenIds((current) => new Set([...current, ...detail.postIds!]));
    };
    window.addEventListener("nexora:discovery-feedback", handleFeedback);
    return () => window.removeEventListener("nexora:discovery-feedback", handleFeedback);
  }, []);
  useEffect(() => { setTab(requestedCategory ?? "All"); }, [requestedCategory]);
  const changeCategory = (category: string) => {
    setTab(category);
    void navigate({ to: "/explore", search: { post: requestedPostId, category } });
  };
  const [selectedPost, setSelectedPost] = useState<(typeof posts)[number] | null>(null);
  const [people, setPeople] = useState<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null; account_type: string | null; private_profile: boolean }[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const handleSearchChange = (value: string) => { requestRef.current += 1; setPeople([]); setPeopleLoading(true); setQ(value); };
  const query = deferredQ.trim().toLowerCase();
  const searchQuery = q.trim().toLowerCase();
  const openExplorePost = (post: (typeof posts)[number]) => {
    const postId = post.mediaPostId || post.id;
    const playbackRoute = getMediaPlaybackRoute(post.kind === "short" ? "reel" : post.kind === "video" ? "video" : "post");
    if (playbackRoute === "/reels") {
      void navigate({ to: "/reels", search: { post: postId } });
    } else if (playbackRoute === "/videos") {
      void navigate({ to: "/videos", search: { post: postId, libraryFilter: "All" } });
    } else {
      setSelectedPost(post);
    }
  };

  useEffect(() => {
    let active = true;
    const requestId = ++requestRef.current;
    setPeopleLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await (supabase as any).rpc("get_discoverable_profiles", { p_query: searchQuery.length >= 2 ? searchQuery : null, p_limit: 60 });
          if (!active || requestId !== requestRef.current) return;
          if (error) { console.error("Account discovery failed:", error.message); setPeople([]); }
          else setPeople((data ?? []).filter((person: { handle: string | null; private_profile?: boolean | null }) => person.private_profile !== true && typeof person.handle === "string" && person.handle.trim().length > 0));
        } catch (error) {
          if (!active || requestId !== requestRef.current) return;
          console.error("Account discovery failed:", error); setPeople([]);
        } finally { if (active && requestId === requestRef.current) setPeopleLoading(false); }
      })();
    }, searchQuery.length >= 2 ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [searchQuery]);

  const discoverablePosts = useMemo(() => posts.filter((p) =>
    !feedbackHiddenIds.has(p.id) && !feedbackHiddenIds.has(p.mediaPostId || "")
    && !["collab", "nx-type-collab"].some((tag) => (p.tags ?? []).map((value) => value.toLowerCase()).includes(tag)) && canDiscover(p, muted)
  ), [posts, muted, feedbackHiddenIds]);
  const interestTerms = useMemo(() => (passport?.interests ?? []).map((value: string) => value.toLowerCase()), [passport?.interests]);
  const scorePost = (post: (typeof posts)[number]) => {
    const text = (post.caption ?? "") + " " + (post.tags ?? []).join(" ");
    const interestScore = interestTerms.reduce((total: number, term: string) => total + (term && text.toLowerCase().includes(term) ? 5 : 0), 0);
    const engagementScore = scoreMeaningfulEngagement({ likes: post.likes, comments: post.comments?.length, shares: post.shares, reposts: post.reposts });
    const ageHours = Math.max(0, (Date.now() - new Date(post.createdAt || Date.now()).getTime()) / 3600000);
    return interestScore + engagementScore + 2.5 * Math.exp(-ageHours / 96);
  };
  const matchedPosts = useMemo(() => rankWithCreatorDiversity(discoverablePosts.filter((p) => (requestedPostId ? p.id === requestedPostId : p.kind === "post") && matchesPost(p, query)), scorePost, 1), [discoverablePosts, requestedPostId, query, interestTerms]);
  const trendingTopics = useMemo(() => {
    const totals = new Map<string, number>();
    for (const post of discoverablePosts) for (const raw of post.tags ?? []) {
      const tag = raw.trim().replace(/^#/, "");
      if (!tag || tag.length < 2 || tag.length > 28) continue;
      totals.set(tag, (totals.get(tag) ?? 0) + 1 + Math.log1p((post.likes ?? 0) + (post.comments?.length ?? 0) * 2 + (post.shares ?? 0) * 2));
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [discoverablePosts]);
  const { trendingCreators, recommendedPosts } = useMemo(() => {
    const stats = new Map<string, { count: number; engagement: number; name: string; avatar: string | null }>();
    for (const post of discoverablePosts) {
      if (!post.creatorId || post.creatorId === "me") continue;
      const current = stats.get(post.creatorId) ?? { count: 0, engagement: 0, name: post.creatorName || post.creatorHandle || "NEXORA Creator", avatar: post.creatorAvatarUrl ?? null };
      current.count += 1;
      current.engagement += (post.likes ?? 0) * 3 + (post.comments?.length ?? 0) * 4 + (post.shares ?? 0) * 4 + (post.reposts ?? 0) * 4;
      stats.set(post.creatorId, current);
    }
    return {
      trendingCreators: [...stats.entries()].map(([id, value]) => ({ id, ...value })).sort((a, b) => b.engagement + b.count * 2 - (a.engagement + a.count * 2)).slice(0, 6),
      recommendedPosts: rankWithCreatorDiversity(discoverablePosts.filter((post) => post.kind !== "post"), scorePost, 1).slice(0, 6),
    };
  }, [discoverablePosts, interestTerms]);
  const locations = useMemo(() => places.filter((p) => (p.name + " " + p.category).toLowerCase().includes(query)), [query]);
  const show = (type: string) => tab === "All" || tab === type;
  const strictMediaTab = ["Reels", "Videos", "Collabs"].includes(tab);
  const count = (show("Posts") ? matchedPosts.length : 0) + (show("Creators") ? people.length : 0) + (show("Places") ? locations.length : 0) + (show("News") ? 1 : 0) + (show("Comedy") ? 1 : 0) + (strictMediaTab ? 1 : 0) + (show("Education") ? 1 : 0) + (show("Shop") ? 1 : 0);

  const categoryButtons = (desktop = false) => categories.map((category) => {
    const active = tab === category;
    const label = category === "All" ? "✦ For You" : category;
    const classes = desktop
      ? "flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition " + (active ? "border-cyan-300/40 bg-gradient-to-r from-violet-500/25 to-cyan-400/10 text-white" : "border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.045] hover:text-white")
      : "shrink-0 rounded-full border px-3.5 py-2 text-[11px] font-semibold transition " + (active ? "border-cyan-300/60 bg-gradient-to-r from-violet-500/30 to-cyan-400/20 text-white" : "border-white/10 bg-white/[0.045] text-slate-300 hover:border-white/20");
    return <button key={category} type="button" aria-label={desktop ? `Sidebar ${category === "All" ? "For You" : category}` : category === "All" ? "For You" : category} aria-pressed={active} onClick={() => changeCategory(category)} className={classes}><span>{label}</span>{desktop && active && <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />}</button>;
  });

  return (
    <div className="relative isolate h-full min-h-0 w-full overflow-hidden bg-[#05060c] text-slate-50">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_12%_8%,rgba(168,85,247,.16),transparent_42%),radial-gradient(circle_at_88%_12%,rgba(34,211,238,.13),transparent_38%),radial-gradient(circle_at_50%_94%,rgba(236,72,153,.11),transparent_44%)]" />
      <div className="grid h-full min-h-0 grid-cols-1 overflow-hidden lg:grid-cols-[262px_minmax(0,1fr)_316px]">
        <aside className="hidden h-full min-h-0 flex-col overflow-hidden border-r border-white/[0.08] bg-[#0b0d17]/90 backdrop-blur-xl lg:flex">
          <div className="shrink-0 border-b border-white/[0.08] p-4">
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.045] px-3 py-2.5 focus-within:border-cyan-300/60"><Search className="h-4 w-4 shrink-0 text-slate-400" /><input value={q} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Search Nexora…" className="min-w-0 w-full bg-transparent text-xs outline-none placeholder:text-slate-500" />{q && <button type="button" onClick={() => handleSearchChange("")} aria-label="Clear sidebar search"><X className="h-3.5 w-3.5" /></button>}</label>
          </div>
          <nav aria-label="Explore categories" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-3"><p className="px-3 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[.18em] text-slate-500">Discover</p>{categoryButtons(true)}</nav>
          <div className="shrink-0 border-t border-white/[0.08] p-3"><Link to="/create" className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-pink-500 to-cyan-400 px-4 py-3 text-xs font-bold text-white shadow-[0_0_20px_rgba(168,85,247,.28)]"><Plus className="h-4 w-4" />Create something</Link></div>
        </aside>

        <main className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
          <header className="z-10 flex shrink-0 flex-col gap-3 border-b border-white/[0.08] bg-[#0b0d17]/70 px-3.5 pb-3 pt-3 backdrop-blur-xl sm:px-5">
            <div className="flex items-center justify-between gap-3"><div><h1 className="text-xl font-extrabold tracking-tight">Explore</h1><p className="mt-0.5 text-[11px] text-slate-400">Discover creators, conversations and videos shaped by your interests.</p></div><span className="hidden items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[10px] font-semibold text-emerald-300 sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Discovering live</span></div>
            <label className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.055] px-3.5 py-3 shadow-lg shadow-black/10 focus-within:border-cyan-300/50"><Search className="h-4 w-4 shrink-0 text-slate-400" /><span className="sr-only">Universal search</span><input value={q} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Search creators, topics, posts, places…" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-slate-500" />{q && <button type="button" onClick={() => handleSearchChange("")} aria-label="Clear search" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/10"><X className="h-4 w-4" /></button>}</label>
            <div className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{categoryButtons()}</div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pb-16 pt-3.5 [scrollbar-color:rgba(168,85,247,.35)_transparent] [scrollbar-width:thin] sm:px-5">
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-cyan-300/20 bg-[radial-gradient(circle_at_90%_20%,rgba(16,185,129,.22),transparent_55%),linear-gradient(120deg,rgba(168,85,247,.18),rgba(17,20,36,.92))] px-3.5 py-3.5">
              <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-300/20 bg-emerald-400/10 text-emerald-300"><Trophy className="h-5 w-5" /></span><div className="min-w-0"><p className="text-sm font-extrabold">Nexora Arena</p><p className="mt-0.5 text-[10px] text-slate-300 sm:text-[11px]">Football · gaming · live scores</p></div></div>
              <Link to="/match-center" className="shrink-0 rounded-full border border-cyan-300/35 bg-cyan-300/10 px-3 py-2 text-[10px] font-bold text-cyan-200 sm:text-[11px]">Open Arena →</Link>
            </div>

            <div className="space-y-5" aria-live="polite">
              {tab === "Shop" && <MerchantStorefront search={q} />}
              {!query && tab === "All" && <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-[15px] font-extrabold"><Sparkles className="h-4 w-4 text-violet-300" />Recommended for you</h2><span className="text-[9px] text-slate-500 sm:text-[10px]">Picked from Nexora</span></div>
                {recommendedPosts.length ? <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">{recommendedPosts.slice(0, 6).map((post, index) => {
                  const image = post.thumbnailUrl || post.image || "";
                  const hook = (post.caption || "Discover what’s happening on Nexora").trim();
                  const background = image ? "url(" + JSON.stringify(image) + ") center/cover" : gradients[index % gradients.length];
                  return <div key={post.id} className="relative min-w-0">
                    <Link to={post.kind === "short" ? "/reels" : "/videos"} search={{ post: post.id }} className="group relative isolate block h-[166px] min-w-0 overflow-hidden rounded-2xl border border-white/15 shadow-lg shadow-black/20 transition duration-200 hover:-translate-y-1 hover:border-cyan-200/50 sm:h-[190px]" style={{ background }}>
                      <div className="absolute inset-x-3 top-3 z-10 flex items-start justify-between"><span className="rounded-md border border-white/20 bg-black/55 px-2 py-1 text-[8px] font-extrabold tracking-[.16em] text-white/95 backdrop-blur-sm">{post.kind === "short" ? "REEL" : "VIDEO"}</span><span className="rounded-full border border-white/15 bg-black/55 p-1.5 text-white/95 backdrop-blur-sm"><Play className="h-3 w-3 fill-current" /></span></div>
                      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 bg-gradient-to-t from-[rgba(11,10,18,0.92)] via-[rgba(11,10,18,0.72)] to-transparent px-3 pb-3 pt-10">
                        <p className="line-clamp-2 text-[12px] font-extrabold leading-snug text-white drop-shadow sm:text-[13px]">{hook}</p>
                        <div className="flex items-center justify-between text-[10px] font-semibold text-white/95"><span className="flex items-center gap-1"><Heart className="h-3 w-3 fill-current text-rose-300" />{post.likes ?? 0}</span><span className="flex items-center gap-1">Watch <Play className="h-3 w-3 fill-current" /></span></div>
                      </div>
                    </Link>
                    {post.creatorId && post.creatorId !== "me" && <button type="button" aria-label={`Mute ${post.creatorName || "this creator"}`} title="Show me less from this creator" onClick={() => toggleMute(post.creatorId)} className="absolute right-2 top-2 z-20 rounded-full border border-white/20 bg-black/75 px-2.5 py-1.5 text-[9px] font-bold text-white/90 shadow-lg backdrop-blur hover:bg-black">Mute</button>}
                  </div>;
                })}</div> : <p className="rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-4 text-xs text-slate-400">Your recommendations will improve as you watch and interact with content.</p>}
              </section>}

              {!query && tab === "All" && trendingCreators.length > 0 && <section className="space-y-2.5">
                <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-extrabold"><TrendingUp className="h-4 w-4 text-cyan-300" />Trending creators</h2><button type="button" onClick={() => changeCategory("Creators")} className="text-[11px] font-bold text-cyan-300">See all</button></div>
                <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{trendingCreators.map((creator) => <Link key={creator.id} to="/u/$userId" reloadDocument params={{ userId: creator.id }} className="flex w-[112px] shrink-0 flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.035] p-3 text-center hover:border-cyan-300/30"><Avatar name={creator.name} src={creator.avatar} size={48} storyUserId={creator.id} /><span className="w-full truncate text-[11px] font-bold">{creator.name}</span><span className="text-[10px] text-slate-500">{creator.count} posts</span></Link>)}</div>
              </section>}

              {!query && tab === "All" && trendingTopics.length > 0 && <section className="space-y-2.5"><h2 className="flex items-center gap-2 text-sm font-extrabold"><Flame className="h-4 w-4 text-orange-300" />Trending topics</h2><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{trendingTopics.slice(0, 4).map(([topic], index) => <button key={topic} type="button" onClick={() => handleSearchChange(topic)} className="flex min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] p-2.5 text-left hover:border-cyan-300/30"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-orange-400/10 text-orange-200"><Hash className="h-3.5 w-3.5" /></span><span className="min-w-0"><span className="block truncate text-xs font-bold">#{topic}</span><span className="block text-[9px] text-slate-500">#{index + 1} · trending</span></span></button>)}</div></section>}

              {(tab === "All" || tab === "Posts" || tab === "Reels" || tab === "Videos") && <SponsoredBoostFeed />}
              {!query && (tab === "All" || tab === "Reels" || tab === "Videos") && <EntertainmentDiscovery feed />}
              {tab === "Entertainment" && <EntertainmentDiscovery />}
              {show("Education") && <EducationDiscovery />}
              {show("News") && <NewsStream limit={36} showFilters />}
              {show("Reels") && <section><h2 className="mb-3 text-base font-extrabold">Reels · vertical videos</h2><StrictMediaGrid contentType="reel" /></section>}
              {show("Videos") && <><section><h2 className="mb-3 text-base font-extrabold">Videos · widescreen</h2><StrictMediaGrid contentType="video" /></section><TechnologyVideoShelf limit={4} /></>}
              {show("Comedy") && <ComedyVideoStream limit={24} title="Latest comedian videos" />}
              {show("Collabs") && <section><h2 className="mb-3 text-base font-extrabold">Collabs</h2><StrictMediaGrid contentType="collab" /></section>}

              {show("Creators") && <section><h2 className="mb-3 text-sm font-extrabold">Creators and people</h2>{peopleLoading ? <p className="text-sm text-slate-400">Finding NEXORA accounts…</p> : people.length ? <div className="grid gap-2 sm:grid-cols-2">{people.map((person) => <Link key={person.id} to="/u/$userId" reloadDocument params={{ userId: person.id }} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.035] p-3 hover:border-cyan-300/30"><Avatar name={person.display_name ?? person.handle ?? "NEXORA User"} src={person.avatar_url} size={38} storyUserId={person.id} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{person.display_name ?? "NEXORA User"}</p><p className="truncate text-xs text-slate-400">@{person.handle}{person.private_profile ? " · Private" : ""}</p></div></Link>)}</div> : <p className="text-sm text-slate-400">No people found.</p>}</section>}

              {show("Places") && locations.length > 0 && <section><h2 className="mb-3 flex items-center gap-2 text-base font-extrabold">Places <DemoBadge /></h2><div className="grid gap-3 sm:grid-cols-2">{locations.map((p) => <Link key={p.id} to="/maps" search={{ q: p.name }} className="rounded-xl border border-white/10 bg-white/[0.035] p-3 hover:border-cyan-300/30"><p className="font-bold">{p.name}</p><p className="text-xs text-slate-400">{p.category} · {p.distance} (sample)</p></Link>)}</div></section>}

              {show("Posts") && matchedPosts.length > 0 && <section><h2 className="mb-3 text-sm font-extrabold">Posts · matched to your interests</h2><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{matchedPosts.map((p) => {
                const isVideo = Boolean(p.mediaType?.startsWith("video/") || p.kind === "short" || p.kind === "video");
                let preview = p.thumbnailUrl || (isVideo ? "" : p.image) || "";
                if (preview.startsWith("[")) { try { const sources = JSON.parse(preview); preview = Array.isArray(sources) ? String(sources[0] || "") : preview; } catch { /* Keep original source. */ } }
                const framing = normalizeMediaFraming({ focalX: p.focalX, focalY: p.focalY, zoom: p.zoom });
                return <button key={p.id} type="button" onClick={() => openExplorePost(p)} aria-label="Open post" data-testid="explore-uploaded-post-card" className="group relative flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-[22px] border border-[rgba(148,175,255,0.20)] bg-[#0c1020] p-2.5 text-left shadow-[0_16px_40px_rgba(0,0,0,0.42)] transition hover:border-cyan-300/50" style={{ backgroundColor: p.dominantColor || "#0c1020" }}>
  <span className="flex min-w-0 items-center gap-2">
    <span className="grid h-[34px] w-[34px] shrink-0 place-items-center overflow-hidden rounded-full border border-[rgba(148,175,255,0.20)] bg-gradient-to-br from-slate-700 to-slate-950 text-[11px] font-extrabold text-white">{p.creatorAvatarUrl ? <img src={p.creatorAvatarUrl} alt="" className="h-full w-full object-cover" /> : (p.creatorName || p.creatorHandle || "N").slice(0,1).toUpperCase()}</span>
    <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-slate-100">{p.creatorName || "NEXORA Creator"}</span><span className="block truncate text-[9px] text-slate-400">@{p.creatorHandle || "creator"}</span></span>
    <span className="shrink-0 rounded-full border border-cyan-300/50 bg-cyan-300/10 px-2 py-1 text-[8px] font-bold text-cyan-200">{p.kind === "short" ? "REEL" : p.mediaType?.startsWith("video/") || p.kind === "video" ? "VIDEO" : "POST"}</span>
  </span>
  <span className="relative block aspect-[4/5] w-full overflow-hidden rounded-[16px] border border-cyan-300/30 bg-[#17151F]">
    {preview ? <NexoraMediaThumbnail src={preview} cacheKey={`media-poster:${preview.split("?")[0]}`} alt={p.caption || "NEXORA post"} fallbackLabel={p.caption || "NEXORA post"} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.025]" style={{ objectPosition: framing.focalX + "% " + framing.focalY + "%", transform: "scale(" + framing.zoom + ")" }} /> : <span className="line-clamp-5 flex h-full items-center justify-center p-3 text-xs text-slate-200">{p.caption}</span>}
    <span aria-hidden="true" className="pointer-events-none absolute left-2 top-2 h-[18px] w-[18px] rounded-tl-md border-l-2 border-t-2 border-cyan-300/85" />
    <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-2 h-[18px] w-[18px] rounded-br-md border-b-2 border-r-2 border-cyan-300/85" />
    {(p.kind === "short" || p.kind === "video" || p.mediaType?.startsWith("video/")) && <span className="absolute right-2 top-2 rounded-lg border border-white/20 bg-black/65 p-1.5 text-white backdrop-blur"><Play className="h-3.5 w-3.5 fill-current" /></span>}
    {Array.isArray((p as any).mediaItems) && (p as any).mediaItems.length > 1 && <span className="absolute left-2 top-2 rounded-lg border border-white/20 bg-black/65 p-1.5 text-white backdrop-blur"><Layers className="h-3.5 w-3.5" /></span>}
  </span>
  <span className="flex min-w-0 items-center justify-between gap-1 rounded-full border border-[rgba(148,175,255,0.26)] bg-[rgba(17,22,42,0.88)] px-2 py-1.5 text-[9px] text-slate-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_20px_rgba(0,0,0,0.35)] backdrop-blur-xl">
    <span className="flex items-center gap-1"><Heart className="h-3 w-3 text-rose-300" />{p.likes ?? 0}</span>
    <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" />{p.comments?.length ?? 0}</span>
    <span className="flex items-center gap-1"><Repeat2 className="h-3 w-3" />{p.reposts ?? 0}</span>
    <span className="flex items-center gap-1"><Share2 className="h-3 w-3" />{p.shares ?? 0}</span>
    <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{p.views ?? 0}</span>
    <Bookmark className="h-3 w-3 text-amber-300" />
  </span>
  <span className="line-clamp-2 px-1 text-[12px] font-bold leading-snug text-slate-100">{p.caption || "NEXORA post"}</span>
  <span className="flex flex-wrap gap-x-1.5 gap-y-0.5 px-1">{(p.tags ?? []).slice(0, 4).map((tag) => <span key={tag} className="text-[10px] text-cyan-300">#{tag}</span>)}</span>
</button>;
              })}</div></section>}

              <Dialog open={Boolean(selectedPost)} onOpenChange={(open) => { if (!open) setSelectedPost(null); }}><DialogContent className="max-h-[90svh] overflow-y-auto border-white/10 bg-[#101324] sm:max-w-xl"><DialogTitle className="sr-only">Post details</DialogTitle>{selectedPost && <PostCard post={selectedPost} analyticsSource={q.trim() ? "search" : "explore"} />}</DialogContent></Dialog>
              {!count && tab !== "All" && <EmptyState icon={<SearchX />} title="No matches" body="Try another keyword or explore more accounts." />}
            </div>
          </div>

        </main>

        <aside className="hidden h-full min-h-0 flex-col gap-3 overflow-y-auto border-l border-white/[0.08] bg-[#0b0d17]/85 p-3.5 backdrop-blur-xl lg:flex">
          <div className="flex items-center justify-between"><h2 className="text-sm font-extrabold">Explore pulse</h2><span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Live</span></div>
          <section className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.035] p-3"><h3 className="flex items-center gap-2 text-xs font-extrabold"><Flame className="h-4 w-4 text-orange-300" />Trending topics</h3>{trendingTopics.length ? trendingTopics.slice(0, 6).map(([topic], index) => <button key={topic} type="button" onClick={() => handleSearchChange(topic)} className="flex w-full items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.025] px-2.5 py-2 text-left hover:border-cyan-300/30"><span><span className="block text-xs font-bold">Trending · #{topic}</span><span className="text-[9px] text-slate-500">Tap to explore</span></span><span className="text-[10px] font-bold text-cyan-300">#{index + 1}</span></button>) : <p className="text-xs text-slate-500">Topics appear as public posts are shared.</p>}</section>
          <section className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.035] p-3"><div className="flex items-center justify-between"><h3 className="flex items-center gap-2 text-xs font-extrabold"><TrendingUp className="h-4 w-4 text-cyan-300" />Creators to watch</h3><button type="button" onClick={() => changeCategory("Creators")} className="text-[10px] font-bold text-cyan-300">All</button></div>{trendingCreators.slice(0, 5).map((creator) => <Link key={creator.id} to="/u/$userId" reloadDocument params={{ userId: creator.id }} className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-white/[0.05]"><Avatar name={creator.name} src={creator.avatar} size={34} storyUserId={creator.id} /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold">{creator.name}</span><span className="block text-[9px] text-slate-500">{creator.count} public posts</span></span><ChevronRight className="h-3.5 w-3.5 text-slate-500" /></Link>)}</section>
          <section className="rounded-2xl border border-cyan-300/15 bg-gradient-to-br from-violet-500/10 to-cyan-400/[0.06] p-3"><div className="flex items-center gap-2 text-xs font-extrabold"><Trophy className="h-4 w-4 text-cyan-300" />Nexora Arena</div><p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">Catch live scores, gaming and community competition.</p><Link to="/match-center" className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold text-cyan-300">Open Arena <ChevronRight className="h-3 w-3" /></Link></section>
        </aside>
      </div>
    </div>
  );
}
