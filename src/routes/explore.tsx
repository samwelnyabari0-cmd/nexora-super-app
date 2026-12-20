import { createFileRoute, Link } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Search, SearchX, Play, Layers, Sparkles, TrendingUp, Flame, Hash, X } from "lucide-react";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";
import { places } from "@/features/core/data";
import { matchesPost, canDiscover } from "@/features/core/tools";
import { PostCard } from "@/components/nexora/PostCard";
import { Avatar, DemoBadge, EmptyState, PageHeader } from "@/components/nexora/ui";
import { StrictMediaGrid } from "@/components/nexora/StrictMediaFeed";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { normalizeMediaFraming } from "@/lib/media-framing";
import { TechnologyVideoShelf } from "@/components/nexora/TechnologyVideoFeed";
import { NewsStream } from "@/components/nexora/NewsStream";
import { EducationDiscovery } from "@/components/nexora/EducationDiscovery";
import { ComedyVideoStream } from "@/components/nexora/ComedyVideoStream";
import { SponsoredBoostFeed } from "@/components/nexora/SponsoredBoostFeed";
import { EntertainmentDiscovery } from "@/components/nexora/EntertainmentDiscovery";
export const Route = createFileRoute("/explore")({
  validateSearch: (search: Record<string, unknown>) => ({
    post: typeof search.post === "string" ? search.post : "",
  }),
  head: () => ({
    meta: [
      { title: "Universal search — NEXORA" },
      { name: "description", content: "Discover real NEXORA accounts, public posts, places and watch titles." },
      { property: "og:title", content: "Universal search — NEXORA" },
      {
        property: "og:description",
        content: "Discover real NEXORA accounts, public posts, places and watch titles.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Explore,
});
export function Explore() {
  const { post: requestedPostId } = Route.useSearch();
  const { posts, passport } = useApp();
  const { muted } = useWorkspace();
  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const peopleRequestRef = useRef(0);
  const handleSearchChange = (value: string) => {
    // Invalidate the in-flight request synchronously, before React commits the
    // deferred search update. This also makes clearing the input race-safe.
    peopleRequestRef.current += 1;
    setPeople([]);
    setPeopleLoading(true);
    setQ(value);
  };
  const [tab, setTab] = useState("All");
  const [selectedPost, setSelectedPost] = useState<(typeof posts)[number] | null>(null);
  const [people, setPeople] = useState<{
    id: string;
    display_name: string | null;
    handle: string | null;
    avatar_url: string | null;
    account_type: string | null;
    private_profile: boolean;
  }[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const query = deferredQ.trim().toLowerCase();
  const searchQuery = q.trim().toLowerCase();
  useEffect(() => {
    let active = true;
    const requestId = ++peopleRequestRef.current;
    setPeopleLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await (supabase as any).rpc("get_discoverable_profiles", {
            p_query: searchQuery.length >= 2 ? searchQuery : null,
            p_limit: 60,
          });
          if (!active || requestId !== peopleRequestRef.current) return;
          if (error) {
            console.error("Account discovery failed:", error.message);
            setPeople([]);
          } else {
            setPeople((data ?? []).filter((person: { handle: string | null }) => typeof person.handle === "string" && person.handle.trim().length > 0));
          }
        } catch (error) {
          if (!active || requestId !== peopleRequestRef.current) return;
          console.error("Account discovery failed:", error);
          setPeople([]);
        } finally {
          if (active && requestId === peopleRequestRef.current) setPeopleLoading(false);
        }
      })();
    }, searchQuery.length >= 2 ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [searchQuery]);
  const discoverablePosts = useMemo(() => posts.filter((p) => !["collab", "nx-type-collab"].some((tag) => (p.tags ?? []).map((value) => value.toLowerCase()).includes(tag)) && canDiscover(p, muted)), [posts, muted]);
  const interestTerms = useMemo(() => (passport?.interests ?? []).map((value: string) => value.toLowerCase()), [passport?.interests]);
  const scorePost = (post: (typeof posts)[number]) => {
    const text = `${post.caption ?? ""} ${(post.tags ?? []).join(" ")}`.toLowerCase();
    const interestScore = interestTerms.reduce((total: number, term: string) => total + (term && text.includes(term) ? 5 : 0), 0);
    const engagementScore = Math.log1p((post.likes ?? 0) * 3 + (post.comments?.length ?? 0) * 4 + (post.shares ?? 0) * 4 + (post.reposts ?? 0) * 4 + (post.views ?? 0) * 0.08);
    const ageHours = Math.max(0, (Date.now() - new Date(post.createdAt || Date.now()).getTime()) / 3600000);
    const freshnessScore = 2.5 * Math.exp(-ageHours / 96);
    return interestScore + engagementScore + freshnessScore;
  };
  const r = useMemo(() => discoverablePosts.filter((p) => (requestedPostId ? p.id === requestedPostId : p.kind === "post") && matchesPost(p, query))
    .sort((a, b) => scorePost(b) - scorePost(a)), [discoverablePosts, requestedPostId, query, interestTerms]);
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
    const creatorStats = new Map<string, { count: number; engagement: number; name: string; avatar: string | null; handle: string | null }>();
    for (const post of discoverablePosts) {
      if (!post.creatorId || post.creatorId === "me") continue;
      const current = creatorStats.get(post.creatorId) ?? { count: 0, engagement: 0, name: post.creatorName || post.creatorHandle || "NEXORA Creator", avatar: post.creatorAvatarUrl ?? null, handle: post.creatorHandle ?? null };
      current.count += 1;
      current.engagement += (post.likes ?? 0) * 3 + (post.comments?.length ?? 0) * 4 + (post.shares ?? 0) * 4 + (post.reposts ?? 0) * 4;
      creatorStats.set(post.creatorId, current);
    }
    return {
      trendingCreators: [...creatorStats.entries()].map(([id, stats]) => ({ id, ...stats }))
        .sort((a, b) => b.engagement + b.count * 2 - (a.engagement + a.count * 2)).slice(0, 6),
      recommendedPosts: discoverablePosts.filter((post) => post.kind !== "post").sort((a, b) => scorePost(b) - scorePost(a)).slice(0, 6),
    };
  }, [discoverablePosts, interestTerms]);
  const locations = useMemo(() => places.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query)), [query]);
  const show = (type: string) => tab === "All" || tab === type;
  const strictMediaTab = ["Reels", "Videos", "Collabs"].includes(tab);
  const count =
    (show("Posts") ? r.length : 0) +
    (show("Creators") ? people.length : 0) +
    (show("Places") ? locations.length : 0) +
    (show("News") ? 1 : 0) +
    (show("Comedy") ? 1 : 0) +
    (strictMediaTab ? 1 : 0) +
    (show("Education") ? 1 : 0);
  return (
    <div>
      <PageHeader title="Explore" />\n      <p className="mb-3 -mt-2 text-xs text-muted-foreground">Discover creators, conversations and videos shaped by your interests.</p>
      <label className="mb-2 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#17151F] px-3.5 py-2.5 shadow-sm shadow-black/10 focus-within:border-violet-400/50">

        <Search className="h-4 w-4 text-muted-foreground" />
        <span className="sr-only">Universal search</span>
        <input
          value={q}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder="Search creators, topics, posts, places…"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/35"
        />
        {q && <button type="button" onClick={() => handleSearchChange("")} aria-label="Clear search" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><X className="h-4 w-4" /></button>}
      </label>
      <div className="-mx-1 mb-4 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["All", "Reels", "Videos", "Entertainment", "Comedy", "Education", "News", "Creators", "Posts", "Collabs", "Places"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
            className={`shrink-0 snap-start rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090b] ${tab === t ? "border-violet-400/50 bg-violet-500/20 text-violet-100 shadow-sm shadow-violet-950/30" : "border-white/10 bg-[#14141B] text-white/65 hover:border-white/20 hover:text-white"}`}>
            {t === "All" ? "For You" : t}
          </button>
        ))}
      </div>
      <div className="mb-3 rounded-lg border border-white/[0.08] bg-[#14141B] px-3 py-2 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>Nexora Arena</strong><span className="ml-2 text-white/45">Football · gaming · live scores</span></span><Link to="/match-center" className="font-semibold text-violet-300">Open Arena →</Link></div></div>
      <div className="space-y-5" aria-live="polite">\n        {!query && tab === "All" && <section className="space-y-2.5">\n          <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-bold"><Sparkles className="h-4 w-4 text-violet-300" /> Recommended for you</h2><span className="text-[10px] text-white/40">Interest + engagement</span></div>\n          {recommendedPosts.length ? <div className="grid grid-cols-3 gap-1.5">{recommendedPosts.slice(0,3).map((post) => { const image = post.thumbnailUrl || post.image || ""; return <Link key={post.id} to="/videos" search={{ post: post.id }} className="relative aspect-[4/5] overflow-hidden rounded-lg border border-white/10 bg-[#17151F]">{image ? <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="line-clamp-4 flex h-full items-center p-2 text-[10px]">{post.caption}</span>}<span className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 p-1.5 text-[9px] font-semibold text-white">For you</span></Link>; })}</div> : <p className="text-xs text-white/45">Your recommendations will improve as you watch and interact with content.</p>}\n        </section>}\n        {!query && tab === "All" && trendingCreators.length > 0 && <section className="space-y-2.5">\n          <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-bold"><TrendingUp className="h-4 w-4 text-cyan-300" /> Trending creators</h2><button type="button" onClick={() => setTab("Creators")} className="text-[11px] font-semibold text-violet-300">See all</button></div>\n          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{trendingCreators.map((creator) => <Link key={creator.id} to="/u/$userId" reloadDocument params={{ userId: creator.id }} className="flex w-[112px] shrink-0 flex-col items-center gap-1.5 rounded-xl border border-white/10 bg-[#17151F] p-2.5 text-center"><Avatar name={creator.name} src={creator.avatar} size={48} storyUserId={creator.id} /><span className="w-full truncate text-[11px] font-semibold">{creator.name}</span><span className="text-[10px] text-white/45">{creator.count} posts</span></Link>)}</div>\n        </section>}\n        {!query && tab === "All" && trendingTopics.length > 0 && <section className="space-y-2"><h2 className="flex items-center gap-2 text-sm font-bold"><Flame className="h-4 w-4 text-orange-300" /> Trending topics</h2><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{trendingTopics.slice(0,4).map(([topic, score], index) => <button key={topic} type="button" onClick={() => handleSearchChange(topic)} className="flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-[#17151F] p-2 text-left"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-orange-500/10 text-orange-200"><Hash className="h-3.5 w-3.5" /></span><span className="min-w-0"><span className="block truncate text-xs font-semibold">#{topic}</span><span className="block text-[10px] text-white/40">#{index + 1} · trending</span></span></button>)}</div></section>}
        {(tab === "All" || tab === "Posts" || tab === "Reels" || tab === "Videos") && <SponsoredBoostFeed />}
        {!query && (tab === "All" || tab === "Reels" || tab === "Videos") && <EntertainmentDiscovery feed />}
        {tab === "Entertainment" && <EntertainmentDiscovery />}
        {show("Education") && <EducationDiscovery />}
        {show("News") && <NewsStream limit={36} showFilters />}
        {show("Reels") && <section><h2 className="mb-3 text-lg font-semibold">Reels · vertical videos</h2><StrictMediaGrid contentType="reel" /></section>}
        {show("Videos") && <><section><h2 className="mb-3 text-lg font-semibold">Videos · widescreen</h2><StrictMediaGrid contentType="video" /></section><TechnologyVideoShelf limit={4} /></>}
        {show("Comedy") && <ComedyVideoStream limit={24} title="Latest comedian videos" />}
        {show("Collabs") && <section><h2 className="mb-3 text-lg font-semibold">Collabs</h2><StrictMediaGrid contentType="collab" /></section>}
        {show("Creators") && (
          <section>
            <h2 className="mb-2 text-sm font-bold">Creators and people</h2>
            {peopleLoading ? <p className="text-sm text-muted-foreground">Finding NEXORA accounts…</p> : people.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {people.map((person) => (
                  <Link
  key={person.id}
  to="/u/$userId" reloadDocument
  params={{ userId: person.id }}
  className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-[#17151F] p-2.5 transition-colors hover:bg-white/5"
>
                    <Avatar name={person.display_name ?? person.handle ?? "NEXORA User"} src={person.avatar_url} size={38} storyUserId={person.id} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{person.display_name ?? "NEXORA User"}</p>
                      <p className="truncate text-xs text-muted-foreground">@{person.handle}{person.private_profile ? " · Private" : ""}</p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No people found.</p>
            )}
          </section>
        )}
        {show("Places") && locations.length > 0 && (
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
              Places <DemoBadge />
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {locations.map((p) => (
                <Link
                  key={p.id}
                  to="/maps"
                  search={{ q: p.name }}
                  className="rounded-lg border bg-card p-3"
                >
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.category} · {p.distance} (sample)
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
        {show("Posts") && r.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-bold">Posts · matched to your interests</h2>
            <div className="grid grid-cols-3 gap-1 sm:gap-1.5">
              {r.map((p) => {
                let preview = p.thumbnailUrl || p.image || "";
                if (preview.startsWith("[")) {
                  try {
                    const sources = JSON.parse(preview);
                    preview = Array.isArray(sources) ? String(sources[0] || "") : preview;
                  } catch { /* Keep the original source when it is not a JSON media list. */ }
                }
                const framing = normalizeMediaFraming({ focalX: p.focalX, focalY: p.focalY, zoom: p.zoom });
                return (
                  <button key={p.id} type="button" onClick={() => setSelectedPost(p)}
                    aria-label="Open post"
                    className="group relative aspect-square min-w-0 overflow-hidden rounded-lg border border-white/10 bg-[#17151F] text-left"
                    style={{ backgroundColor: p.dominantColor || "#171717" }}>
                    {preview ? (
                      <img src={preview} alt={p.caption || "NEXORA post"} loading="lazy"
                        className="h-full w-full object-cover"
                        style={{
                          objectPosition: framing.focalX + "% " + framing.focalY + "%",
                          transform: "scale(" + framing.zoom + ")",
                        }} />
                    ) : (
                      <span className="line-clamp-5 flex h-full items-center justify-center p-3 text-xs text-foreground">{p.caption}</span>
                    )}
                    {p.caption && preview && (
                      <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-gradient-to-t from-black/80 to-transparent px-2 pb-2 pt-5 text-[10px] text-white">{p.caption}</span>
                    )}
                    {(p.kind === "short" || p.kind === "video" || p.mediaType?.startsWith("video/")) && (
                      <span className="absolute right-2 top-2 rounded-md bg-black/65 p-1.5 text-white" aria-label="Video">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </span>
                    )}
                    {Array.isArray((p as any).mediaItems) && (p as any).mediaItems.length > 1 && (
                      <span className="absolute right-2 top-2 rounded-md bg-black/65 p-1.5 text-white" aria-label="Multiple photos">
                        <Layers className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}
        <Dialog open={Boolean(selectedPost)} onOpenChange={(open) => { if (!open) setSelectedPost(null); }}>
          <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
            <DialogTitle className="sr-only">Post details</DialogTitle>
            {selectedPost && <PostCard post={selectedPost} analyticsSource={q.trim() ? "search" : "explore"} />}
          </DialogContent>
        </Dialog>
        {!count && tab !== "All" && (
          <EmptyState icon={<SearchX />} title="No matches" body="Try another keyword or explore more accounts." />
        )}
      </div>
    </div>
  );
      }
