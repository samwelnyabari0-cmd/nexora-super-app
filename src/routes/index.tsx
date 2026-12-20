import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowUpRight, BookOpen, Compass, RefreshCw, Search, SearchX, SlidersHorizontal, Users, Zap } from "lucide-react";
import { feedFilters } from "@/features/core/data";
import { useWorkspace } from "@/features/core/workspace";
import { Button } from "@/components/ui/button";
import { useApp } from "@/features/core/store";
import { PostCard } from "@/components/nexora/PostCard";
import { SponsoredBoostFeed } from "@/components/nexora/SponsoredBoostFeed";
import { TechnologyVideoCard, useTechnologyCreatorVideos } from "@/components/nexora/TechnologyVideoFeed";
import { EducationDiscovery } from "@/components/nexora/EducationDiscovery";
import { ComedyVideoStream } from "@/components/nexora/ComedyVideoStream";
import { NewsStoryCard, useNewsStories } from "@/components/nexora/NewsStream";
import { FootballMatchPreview } from "@/components/nexora/FootballMatchPreview";
import { WorldNewsPanel } from "@/components/nexora/WorldNewsPanel";
import { EntertainmentDiscovery } from "@/components/nexora/EntertainmentDiscovery";
import { Avatar, Chip, EmptyState } from "@/components/nexora/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { createUniqueRealtimeChannelName } from "@/lib/realtime-channel-name";

type DirectoryPerson = {
  id: string;
  display_name: string | null;
  handle: string;
  avatar_url: string | null;
  account_type: string | null;
  private_profile: boolean;
};

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "NEXORA — Your feed" },
      { name: "description", content: "Discover real people, creators and posts on NEXORA." },
      { property: "og:title", content: "NEXORA — Your feed" },
      { property: "og:description", content: "Real people, stories, video and social in one super-app." },
    ],
  }),
  component: Home,
});

function Home() {
  const app = useApp();
  const { muted } = useWorkspace();
  const { user } = useSession();
  const { passport } = app;
  const posts = useMemo(() => app.posts.filter((post) => !muted.includes(post.creatorId)), [app.posts, muted]);
  const technologyVideos = useTechnologyCreatorVideos(8);
  const newsStories = useNewsStories(100);
  const regularNewsStories = useMemo(() => newsStories.filter((story) => !story.video_url), [newsStories]);
  const newsVideoStories = useMemo(() => newsStories.filter((story) => Boolean(story.video_url)), [newsStories]);
  const [filter, setFilter] = useState("For you");
  const feedLoading = app.postsLoading;
  const [people, setPeople] = useState<DirectoryPerson[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [newPostsAvailable, setNewPostsAvailable] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"recommended" | "latest">("recommended");
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !app.hasMorePosts || app.loadingMorePosts) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void app.loadMorePosts();
    }, { rootMargin: "700px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [app.hasMorePosts, app.loadingMorePosts, app.loadMorePosts]);

  useEffect(() => {
    let active = true;
    void (async () => {
      setPeopleLoading(true);
      const { data, error } = await (supabase as any).rpc("get_discoverable_profiles", {
        p_query: null,
        p_limit: 24,
      });
      if (!active) return;
      if (error) {
        console.error("Could not load account suggestions:", error.message);
        setPeople([]);
      } else {
        setPeople((data ?? []).filter((person: DirectoryPerson) => person.handle?.trim()));
      }
      setPeopleLoading(false);
    })();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setFollowingIds([]);
      return;
    }
    void (async () => {
      const { data, error } = await (supabase as any)
        .from("follows")
        .select("following_id")
        .eq("follower_id", user.id)
        .limit(500);
      if (!active) return;
      if (error) {
        console.error("Could not load followed accounts:", error.message);
        setFollowingIds([]);
      } else {
        setFollowingIds((data ?? []).map((row: { following_id: string }) => row.following_id));
      }
    })();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(createUniqueRealtimeChannelName(`home-feed-live-${user.id}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "user_media_posts" }, (payload) => {
        const incoming = payload.new as { user_id?: string; audience?: string };
        if (incoming.user_id && incoming.user_id !== user.id && (incoming.audience ?? "public") === "public") {
          setNewPostsAvailable(true);
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id]);

  const shown = useMemo(() => {
    const f = filter.toLowerCase();
    // The database RPC already returns a pillar-balanced, affinity-weighted order.
    // Preserve that order here; client-side sorting would undo the interleaving.
    if (f === "for you") return posts;
    if (f === "following") return posts.filter((post) =>
      followingIds.includes(post.creatorId) || post.creatorId === "me");
    if (f === "nearby") return posts.filter((post) => post.place);
    return posts.filter((post) => post.tags.includes(f));
  }, [posts, filter, followingIds]);

  const visiblePosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = shown.filter((post) => {
      if (!query) return true;
      return [
        post.caption,
        post.creatorName,
        post.creatorHandle,
        post.place,
        ...post.tags,
      ].filter(Boolean).join(" ").toLowerCase().includes(query);
    });
    if (sortOrder === "latest") {
      return [...filtered].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return filtered;
  }, [shown, searchQuery, sortOrder]);

  return (
    <div className="relative isolate mx-auto w-full max-w-[1600px] overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-[8%] h-72 w-72 rounded-full bg-violet-500/15 blur-[110px]" />
      <div aria-hidden="true" className="pointer-events-none absolute right-[12%] top-8 h-64 w-64 rounded-full bg-cyan-400/10 blur-[110px]" />
      <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-rose-500/[0.07] blur-[120px]" />

      <header className="relative z-[1] mb-4 overflow-hidden rounded-[22px] border border-white/[0.09] bg-[linear-gradient(110deg,rgba(139,92,246,0.16),rgba(13,16,32,0.92)_48%,rgba(34,211,238,0.10))] px-4 py-4 shadow-[0_16px_50px_rgba(0,0,0,0.18)] backdrop-blur-2xl sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-cyan-300">NEXORA / HOME</p>
            <h1 className="mt-1 font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">Spatial Command Center</h1>
            <p className="mt-1 text-xs text-slate-400">Your people, stories and discoveries — one live signal.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-bold text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Live feed
            </span>
            <Button asChild size="sm" className="h-9 rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-500 to-cyan-500 px-4 text-xs font-bold text-white shadow-[0_0_18px_rgba(139,92,246,0.28)]">
              <Link to="/create">＋ Create</Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="relative z-[1] grid min-w-0 gap-4 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_310px]">
        <aside className="hidden min-w-0 space-y-3 lg:block">
          <section className="rounded-[18px] border border-white/[0.09] bg-[rgba(15,18,34,0.78)] p-3 shadow-lg backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Discover people</p>
              <Link to="/explore" className="text-[11px] font-bold text-cyan-300">View all</Link>
            </div>
            {peopleLoading ? <p className="px-1 py-3 text-xs text-slate-500">Finding real accounts…</p> : people.slice(0, 5).map((person) => (
              <SuggestedAccount key={person.id} person={person} compact />
            ))}
            {!peopleLoading && people.length === 0 && <p className="px-1 py-3 text-xs text-slate-500">No discoverable accounts yet.</p>}
          </section>

          <section className="rounded-[18px] border border-white/[0.09] bg-[rgba(15,18,34,0.78)] p-3 shadow-lg backdrop-blur-xl">
            <p className="mb-2 px-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Feed channels</p>
            <div className="space-y-1">
              {feedFilters.map((item) => (
                <button key={item} type="button" onClick={() => setFilter(item)} aria-pressed={filter === item}
                  className={"flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition " + (filter === item ? "border-cyan-300/35 bg-gradient-to-r from-violet-500/20 to-cyan-400/10 text-white" : "border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-white")}>
                  <span>{item}</span>{filter === item && <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-[18px] border border-cyan-300/20 bg-[linear-gradient(145deg,rgba(139,92,246,0.20),rgba(15,18,34,0.92)_58%,rgba(34,211,238,0.12))] p-4">
            <div className="mb-2 flex items-center gap-2 text-cyan-200"><Compass className="h-4 w-4" /><p className="text-[10px] font-extrabold uppercase tracking-[0.16em]">Explore Nexora</p></div>
            <p className="text-sm font-bold text-white">One place. Every signal.</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">Find creators, communities and conversations worth following.</p>
            <Link to="/explore" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-cyan-300">Open Explore <ArrowUpRight className="h-3.5 w-3.5" /></Link>
          </section>
        </aside>

        <section className="min-w-0 overflow-hidden rounded-[20px] border border-white/[0.09] bg-[rgba(10,12,24,0.58)] shadow-[0_18px_55px_rgba(0,0,0,0.18)] backdrop-blur-xl">
          <div className="border-b border-white/[0.08] bg-[rgba(13,16,32,0.72)] p-3 backdrop-blur-xl sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-white">Your feed</h2>
                <p className="mt-0.5 text-[11px] text-slate-400">Personalized posts, video and live discoveries.</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1"><Activity className="h-3 w-3 text-emerald-300" /> Live</span>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1">{visiblePosts.length} posts</span>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1">{people.length} creators</span>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-white/[0.10] bg-[#070811]/75 px-3 py-2.5 transition focus-within:border-cyan-300/60">
              <Search className="h-4 w-4 shrink-0 text-slate-500" />
              <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search posts, people, places or tags…" aria-label="Search Home feed"
                className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-slate-500" />
              {searchQuery && <button type="button" onClick={() => setSearchQuery("")} className="text-[11px] font-semibold text-cyan-300">Clear</button>}
            </label>

            <div className="mt-3 flex min-w-0 items-center gap-2">
              <div className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto" role="toolbar" aria-label="Feed filters">
                {feedFilters.map((item) => (
                  <Chip key={item} active={filter === item} onClick={() => setFilter(item)}>{item}</Chip>
                ))}
              </div>
              <label className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0d1020] px-2 py-1.5 text-[11px] text-slate-300">
                <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />
                <span className="sr-only">Sort feed</span>
                <select aria-label="Sort feed" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as "recommended" | "latest")} className="max-w-[92px] bg-transparent text-[11px] font-semibold outline-none">
                  <option value="recommended">For you</option><option value="latest">Latest</option>
                </select>
              </label>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 rounded-lg text-slate-400 hover:bg-white/[0.07] hover:text-white" onClick={() => window.location.reload()} aria-label="Refresh feed" title="Refresh feed">
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-4 p-3 sm:p-4" aria-live="polite" aria-busy={feedLoading}>
            {newPostsAvailable && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-cyan-300/25 bg-cyan-300/[0.08] px-4 py-3" role="status">
                <p className="text-sm font-medium text-white">New posts are available in your feed.</p>
                <Button size="sm" className="shrink-0 rounded-full" onClick={() => window.location.reload()}>Show posts</Button>
              </div>
            )}
            {feedLoading ? (
              [0, 1].map((index) => (
                <div key={index} className="space-y-3 rounded-3xl border border-white/10 bg-card p-4">
                  <div className="flex items-center gap-3"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-40" /></div>
                  <Skeleton className="aspect-[4/5] w-full rounded-2xl" />
                </div>
              ))
            ) : visiblePosts.length === 0 ? (
              <EmptyState icon={<SearchX className="h-6 w-6" />}
                title={searchQuery ? "No matching posts" : filter === "Following" ? "Your Following feed is empty" : "No posts yet"}
                body={searchQuery ? "Try another name, caption, place or hashtag." : filter === "Following" ? "Follow real NEXORA accounts to see their posts here." : "When people publish public posts, they will appear here."}
                action={<Link to="/explore" className="rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted">Explore accounts</Link>} />
            ) : (
              <>
                {visiblePosts.map((post, index) => (
                  <Fragment key={post.id}>
                    <PostCard post={post} analyticsSource="home_feed" />
                    {index === 1 && <FootballMatchPreview />}
                    {index === 2 && regularNewsStories[0] && <NewsStoryCard story={regularNewsStories[0]} />}
                    {index === 3 && technologyVideos[0] && <TechnologyVideoCard video={technologyVideos[0]} />}
                    {index === 4 && newsVideoStories[0] && <NewsStoryCard story={newsVideoStories[0]} />}
                    {index === 5 && <EducationDiscovery variant="compact" />}
                    {index === 6 && <WorldNewsPanel variant="briefing" maxItems={3} />}
                    {index === 7 && regularNewsStories[1] && <NewsStoryCard story={regularNewsStories[1]} />}
                    {index === 8 && technologyVideos[1] && <TechnologyVideoCard video={technologyVideos[1]} />}
                    {index === 9 && newsVideoStories[1] && <NewsStoryCard story={newsVideoStories[1]} />}
                    {index === 7 && <SponsoredBoostFeed />}
                    {index === 11 && <EntertainmentDiscovery feed />}
                    {index === 3 && <ComedyVideoStream limit={8} title="Latest comedian videos" />}
                    {index === 14 && newsVideoStories[2] && <NewsStoryCard story={newsVideoStories[2]} />}
                  </Fragment>
                ))}
                {visiblePosts.length > 0 && visiblePosts.length < 4 && <ComedyVideoStream limit={8} title="Latest comedian videos" />}
              </>
            )}
            <div ref={loadMoreRef} className="py-5 text-center" aria-live="polite">
              {app.loadingMorePosts ? <p className="text-sm text-muted-foreground">Loading older posts…</p> : app.hasMorePosts ? (
                <Button variant="outline" className="rounded-full" onClick={() => void app.loadMorePosts()}>Load older posts</Button>
              ) : posts.length > 0 ? <p className="text-xs text-muted-foreground">You’re all caught up.</p> : null}
            </div>
          </div>
        </section>

        <aside className="hidden min-w-0 space-y-3 xl:block">
          <section className="rounded-[18px] border border-cyan-300/25 bg-[radial-gradient(circle_at_90%_10%,rgba(16,185,129,0.18),transparent_45%),linear-gradient(145deg,rgba(139,92,246,0.18),rgba(15,18,34,0.92))] p-4 shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-200">NEXORA Arena</p>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/25 bg-emerald-300/10 px-2 py-1 text-[9px] font-bold text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Ready</span>
            </div>
            <p className="text-sm font-bold text-white">Your next match starts here.</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">Follow clubs, track fixtures and catch the latest match signals.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link to="/clubs" className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-center text-[11px] font-bold text-white hover:bg-white/10">Clubs</Link>
              <Link to="/match-center" className="rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-center text-[11px] font-bold text-cyan-200 hover:bg-cyan-300/15">Match center</Link>
            </div>
          </section>

          <section className="rounded-[18px] border border-white/[0.09] bg-[rgba(15,18,34,0.78)] p-3 shadow-lg backdrop-blur-xl">
            <div className="mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-emerald-300" /><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-300">Morning Briefing</p></div>
            <WorldNewsPanel variant="briefing" maxItems={3} />
          </section>

          <section className="rounded-[18px] border border-white/[0.09] bg-[rgba(15,18,34,0.78)] p-3 shadow-lg backdrop-blur-xl">
            <div className="mb-3 flex items-center gap-2"><BookOpen className="h-4 w-4 text-cyan-300" /><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-300">Free Learning Library</p></div>
            <EducationDiscovery variant="compact" />
            <Link to="/learn" className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300">Open Learning <ArrowUpRight className="h-3.5 w-3.5" /></Link>
          </section>

          <section className="rounded-[18px] border border-white/[0.09] bg-[rgba(15,18,34,0.78)] p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Pulse Passport</p>
            <p className="mt-2 font-display text-lg font-bold text-white">Feed tuned to you</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {passport.interests.map((interest) => <span key={interest} className="rounded-full border border-violet-300/15 bg-violet-300/10 px-2 py-0.5 text-[10px] text-violet-200">{interest}</span>)}
            </div>
            <Link to="/profile" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-cyan-300">Manage what you share <ArrowUpRight className="h-3.5 w-3.5" /></Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

function SuggestedAccount({ person, compact = false }: { person: DirectoryPerson; compact?: boolean }) {
  const graph = useSocialGraph(person.id, { includeCounts: false });
  const { user } = useSession();
  return (
    <div className={"flex items-center gap-2 py-2 " + (compact ? "border-b border-white/[0.06] last:border-0" : "gap-3")}>
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }}>
        <Avatar name={person.display_name ?? person.handle} src={person.avatar_url} size={compact ? 32 : 38} storyUserId={person.id} />
      </Link>
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }} className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold">{person.display_name ?? person.handle}</p>
        <p className="truncate text-[10px] text-muted-foreground">@{person.handle}{person.private_profile ? " · Private" : ""}</p>
      </Link>
      <Button size="sm" variant={graph.isFollowing ? "outline" : "default"} disabled={graph.loading || !user} onClick={() => void graph.toggleFollow()} className={"rounded-full " + (compact ? "h-7 px-2 text-[10px]" : "")}>
        {graph.isFollowing ? "Following" : graph.isPending ? "Requested" : "Follow"}
      </Button>
    </div>
  );
}

