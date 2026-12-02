import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Search, SearchX, Play, Layers } from "lucide-react";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";
import { places } from "@/features/core/data";
import { matchesPost, canDiscover } from "@/features/core/tools";
import { PostCard } from "@/components/nexora/PostCard";
import { Avatar, DemoBadge, EmptyState, PageHeader } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { StrictMediaGrid } from "@/components/nexora/StrictMediaFeed";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { normalizeMediaFraming } from "@/lib/media-framing";
import { TechnologyVideoShelf } from "@/components/nexora/TechnologyVideoFeed";
import { NewsStream } from "@/components/nexora/NewsStream";
import { EducationDiscovery } from "@/components/nexora/EducationDiscovery";
import { ComedyVideoStream } from "@/components/nexora/ComedyVideoStream";
import { SponsoredBoostFeed } from "@/components/nexora/SponsoredBoostFeed";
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
function Explore() {
  const { post: requestedPostId } = Route.useSearch();
  const { posts } = useApp();
  const { muted } = useWorkspace();
  const [q, setQ] = useState("");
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
  const query = q.trim().toLowerCase();
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setPeopleLoading(true);
      const { data, error } = await (supabase as any).rpc("get_discoverable_profiles", {
        p_query: query.length >= 2 ? q.trim() : null,
        p_limit: 60,
      });
      if (!active) return;
      if (error) {
        console.error("Account discovery failed:", error.message);
        setPeople([]);
      } else {
        setPeople((data ?? []).filter((person: { handle: string | null }) => typeof person.handle === "string" && person.handle.trim().length > 0));
      }
      setPeopleLoading(false);
    }, query.length >= 2 ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, q]);
  const r = posts.filter((p) => (requestedPostId ? p.id === requestedPostId : p.kind === "post") && !(p.tags ?? []).some((tag) => ["collab", "nx-type-collab"].includes(tag.toLowerCase())) && canDiscover(p, muted) && matchesPost(p, q));
  
  const locations = places.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query));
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
      <PageHeader title="Explore" />
      <label className="mb-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-[#17151F] px-4 py-3 shadow-sm shadow-black/10 focus-within:border-violet-400/50">

        <Search className="h-4 w-4 text-muted-foreground" />
        <span className="sr-only">Universal search</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Posts, creators, places, watch…"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/35"
        />
      </label>
      <div className="-mx-1 mb-4 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["All", "Reels", "Videos", "Comedy", "Education", "News", "Creators", "Posts", "Collabs", "Places"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
            className={`shrink-0 snap-start rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${tab === t ? "border-violet-400/50 bg-violet-500/20 text-violet-100 shadow-sm shadow-violet-950/30" : "border-white/10 bg-[#14141B] text-white/65 hover:border-white/20 hover:text-white"}`}>
            {t === "All" ? "For You" : t}
          </button>
        ))}
      </div>
      <div className="mb-5 rounded-xl border border-white/[0.08] bg-[#14141B] p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>Nexora Arena</strong><span className="ml-2 text-xs text-white/45">Football, gaming, live scores and highlights</span></span><Link to="/match-center" className="text-xs font-semibold text-violet-300 underline">Open Arena</Link></div></div>
      <div className="space-y-7" aria-live="polite">
        {(tab === "All" || tab === "Posts" || tab === "Reels" || tab === "Videos") && <SponsoredBoostFeed />}
        {show("Education") && <EducationDiscovery />}
        {show("News") && <NewsStream limit={36} showFilters />}
        {show("Reels") && <section><h2 className="mb-3 text-lg font-semibold">Reels · vertical videos</h2><StrictMediaGrid contentType="reel" /></section>}
        {show("Videos") && <><section><h2 className="mb-3 text-lg font-semibold">Videos · widescreen</h2><StrictMediaGrid contentType="video" /></section><TechnologyVideoShelf limit={4} /></>}
        {show("Comedy") && <ComedyVideoStream limit={24} title="Latest comedian videos" />}
        {show("Collabs") && <section><h2 className="mb-3 text-lg font-semibold">Collabs</h2><StrictMediaGrid contentType="collab" /></section>}
        {show("Creators") && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">People</h2>
            {peopleLoading ? <p className="text-sm text-muted-foreground">Finding NEXORA accounts…</p> : people.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {people.map((person) => (
                  <Link
  key={person.id}
  to="/u/$userId" reloadDocument
  params={{ userId: person.id }}
  className="flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent"
>
                    <Avatar name={person.display_name ?? person.handle ?? "NEXORA User"} src={person.avatar_url} size={44} />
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
            <h2 className="mb-3 text-lg font-semibold">Posts</h2>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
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
            {selectedPost && <PostCard post={selectedPost} />}
          </DialogContent>
        </Dialog>
        {!count && tab !== "All" && (
          <EmptyState icon={<SearchX />} title="No matches" body="Try another keyword or explore more accounts." />
        )}
      </div>
    </div>
  );
      }
