import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, SearchX, Users } from "lucide-react";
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

  return (
    <div className="relative mx-auto w-full max-w-[1440px]">
      <div className="pointer-events-none absolute -top-8 left-1/4 h-64 w-64 rounded-full bg-violet-500/10 blur-[100px]" />
      <div className="pointer-events-none absolute right-1/4 top-20 h-56 w-56 rounded-full bg-cyan-400/[0.07] blur-[100px]" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-gradient-to-r from-[#171329]/95 via-[#101525]/95 to-[#0c1a25]/95 px-4 py-3 shadow-lg backdrop-blur-xl sm:px-5">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">NEXORA / HOME</p><h1 className="mt-0.5 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">Home Command Center</h1><p className="mt-0.5 text-xs text-slate-400">Your people, stories and discoveries — all in one live feed.</p></div>
        <div className="flex items-center gap-2"><span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 sm:inline-flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Live feed</span><Button asChild size="sm" className="h-9 rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-500 to-cyan-500 px-4 text-xs font-bold text-white"><Link to="/create">＋ Create</Link></Button></div>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[208px_minmax(0,1fr)_280px]">
      <aside className="hidden space-y-3 xl:block"><section className="rounded-2xl border border-white/10 bg-[#101323]/85 p-3 shadow-lg backdrop-blur-xl"><p className="mb-2 px-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Feed channels</p><div className="space-y-1">{feedFilters.map((item) => <button key={item} type="button" onClick={() => setFilter(item)} aria-pressed={filter === item} className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${filter === item ? "border-cyan-300/35 bg-gradient-to-r from-violet-500/20 to-cyan-400/10 text-white" : "border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-white"}`}><span>{item}</span>{filter === item && <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />}</button>)}</div></section><section className="rounded-2xl border border-cyan-300/20 bg-gradient-to-br from-violet-500/15 via-[#101323]/95 to-cyan-400/10 p-4"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-200">Your Nexora</p><p className="mt-2 text-sm font-bold text-white">One place. Every signal.</p><p className="mt-1 text-xs leading-relaxed text-slate-400">Explore creators, join live conversations and keep up with what matters.</p><Link to="/explore" className="mt-3 inline-block text-xs font-bold text-cyan-300">Explore Nexora →</Link></section></aside>
      <div className="min-w-0 w-full max-w-none">
        <section className="mb-5 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-violet-500/[0.09] via-card to-cyan-500/[0.07] p-3 shadow-sm sm:p-4" aria-label="Discover accounts">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold tracking-tight">Stories & creators</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Find people and follow what they share</p>
            </div>
            <Link to="/explore" className="shrink-0 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10">
              Discover
            </Link>
          </div>
          <div className="no-scrollbar -mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
            <Link to="/explore" className="flex w-16 shrink-0 flex-col items-center gap-1.5 text-xs">
              <span className="grid h-[60px] w-[60px] place-items-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-[2px] shadow-md shadow-fuchsia-500/15">
                <span className="grid h-full w-full place-items-center rounded-full bg-background">
                  <Users className="h-6 w-6 text-primary" />
                </span>
              </span>
              <span className="font-medium">Find people</span>
            </Link>
            {people.slice(0, 12).map((person) => (
              <Link key={person.id} to="/u/$userId" reloadDocument params={{ userId: person.id }}
                className="group flex w-16 shrink-0 flex-col items-center gap-1.5 text-xs">
                <span className="rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-[2px] shadow-md shadow-violet-500/10 transition-transform group-hover:scale-105">
                  <Avatar name={person.display_name ?? person.handle} src={person.avatar_url} size={56} storyUserId={person.id} />
                </span>
                <span className="w-full truncate text-center text-muted-foreground">{person.handle}</span>
              </Link>
            ))}
            {!peopleLoading && people.length === 0 && (
              <p className="self-center text-xs text-muted-foreground">No discoverable accounts yet.</p>
            )}
          </div>
        </section>

        <div className="mb-5 flex min-w-0 items-center gap-2 rounded-2xl border border-white/10 bg-card/70 p-2 shadow-sm backdrop-blur">
          <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto px-1" role="toolbar" aria-label="Feed filters">
            {feedFilters.map((item) => (
              <Chip key={item} active={filter === item} onClick={() => setFilter(item)}>{item}</Chip>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="shrink-0 rounded-full" onClick={() => window.location.reload()} aria-label="Refresh feed" title="Refresh feed">
            <RefreshCw className="h-4 w-4" />
            <span className="sr-only">Refresh feed</span>
          </Button>
        </div>

        {newPostsAvailable && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/10 px-4 py-3" role="status">
            <p className="text-sm font-medium">New posts are available in your feed.</p>
            <Button size="sm" className="shrink-0 rounded-full" onClick={() => window.location.reload()}>
              Show posts
            </Button>
          </div>
        )}
        <div className="space-y-4" aria-live="polite" aria-busy={feedLoading}>
          {feedLoading ? (
            [0, 1].map((index) => (
              <div key={index} className="space-y-3 rounded-3xl border bg-card p-4">
                <div className="flex items-center gap-3"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-40" /></div>
                <Skeleton className="aspect-[4/5] w-full rounded-2xl" />
              </div>
            ))
          ) : shown.length === 0 ? (
            <EmptyState icon={<SearchX className="h-6 w-6" />}
              title={filter === "Following" ? "Your Following feed is empty" : "No posts yet"}
              body={filter === "Following" ? "Follow real NEXORA accounts to see their posts here." : "When people publish public posts, they will appear here."}
              action={<Link to="/explore" className="rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted">Explore accounts</Link>} />
          ) : <>{shown.map((post, index) => (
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
          ))}{shown.length > 0 && shown.length < 4 && <ComedyVideoStream limit={8} title="Latest comedian videos" />}</>}
        </div>
        <div ref={loadMoreRef} className="py-5 text-center" aria-live="polite">
          {app.loadingMorePosts ? <p className="text-sm text-muted-foreground">Loading older posts…</p> : app.hasMorePosts ? (
            <Button variant="outline" className="rounded-full" onClick={() => void app.loadMorePosts()}>Load older posts</Button>
          ) : posts.length > 0 ? <p className="text-xs text-muted-foreground">You’re all caught up.</p> : null}
        </div>
      </div>

      <aside className="hidden space-y-3 xl:block">
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pulse Passport</p>
          <p className="mt-2 font-display text-lg font-semibold">Feed tuned to you</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {passport.interests.map((interest) => (
              <span key={interest} className="rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">{interest}</span>
            ))}
          </div>
          <Link to="/profile" className="mt-3 inline-block text-sm font-semibold text-accent">Manage what you share →</Link>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Users className="h-4 w-4" /> Suggested accounts
          </p>
          {peopleLoading ? <p className="text-sm text-muted-foreground">Finding real accounts…</p> :
            people.slice(0, 6).map((person) => <SuggestedAccount key={person.id} person={person} />)}
          {!peopleLoading && people.length === 0 && <p className="text-sm text-muted-foreground">No accounts to suggest yet.</p>}
          <Link to="/explore" className="mt-3 inline-block text-sm font-semibold text-accent">See all accounts →</Link>
        </div>
      </aside>
      </div>
    </div>
  );
}

function SuggestedAccount({ person }: { person: DirectoryPerson }) {
  const graph = useSocialGraph(person.id, { includeCounts: false });
  const { user } = useSession();
  return (
    <div className="flex items-center gap-3 py-2">
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }}>
        <Avatar name={person.display_name ?? person.handle} src={person.avatar_url} size={38} storyUserId={person.id} />
      </Link>
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }} className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{person.display_name ?? person.handle}</p>
        <p className="truncate text-xs text-muted-foreground">@{person.handle}{person.private_profile ? " · Private" : ""}</p>
      </Link>
      <Button size="sm" variant={graph.isFollowing ? "outline" : "default"} disabled={graph.loading || !user} onClick={() => void graph.toggleFollow()} className="rounded-full">
        {graph.isFollowing ? "Following" : graph.isPending ? "Requested" : "Follow"}
      </Button>
    </div>
  );
}

