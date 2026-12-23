import { createFileRoute, Link } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Film, Search, Video, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useStrictMediaItems, type StrictMediaItem } from "@/components/nexora/StrictMediaFeed";
import { Avatar } from "@/components/nexora/ui";
import { NexoraMediaThumbnail, preloadNexoraMedia } from "@/components/nexora/NexoraMediaThumbnail";

export const Route = createFileRoute("/search")({
  head: () => ({ meta: [{ title: "Search — NEXORA" }, { name: "description", content: "Discover videos, Reels and creators on NEXORA." }] }),
  component: SearchPage,
});

type Creator = { id: string; display_name: string | null; handle: string | null; avatar_url: string | null };

function SearchPage() {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [tab, setTab] = useState<"all" | "reels" | "videos">("all");
  // Search is a poster-only surface: do not sign or prefetch MP4s until the
  // destination player mounts after the user opens a tile.
  const searchMediaOptions = { allowVideoPrefetch: false, resolveMediaUrls: false };
  const { items: reels, loading: reelsLoading, error: reelsError } = useStrictMediaItems("reel", undefined, true, searchMediaOptions);
  const { items: videos, loading: videosLoading, error: videosError } = useStrictMediaItems("video", undefined, true, searchMediaOptions);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [creatorsLoading, setCreatorsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (deferredQuery.length < 2) { setCreators([]); setCreatorsLoading(false); return; }
    setCreatorsLoading(true);
    const timer = window.setTimeout(() => {
      void (supabase as any).rpc("get_discoverable_profiles", { p_query: deferredQuery, p_limit: 12 })
        .then(({ data, error }: { data: Creator[] | null; error: unknown }) => {
          if (!active) return;
          setCreators(error ? [] : (data ?? []).filter((person) => person.handle));
          setCreatorsLoading(false);
        });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [deferredQuery]);

  const media = useMemo(() => {
    const source = tab === "reels" ? reels : tab === "videos" ? videos : [...reels, ...videos];
    const unique = new Map<string, StrictMediaItem>();
    source.forEach((item) => unique.set(item.id, item));
    return [...unique.values()]
      .filter((item) => !deferredQuery || (item.caption ?? "").toLowerCase().includes(deferredQuery))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [reels, videos, tab, deferredQuery]);

  const loading = (tab === "videos" ? videosLoading : tab === "reels" ? reelsLoading : reelsLoading || videosLoading);
  const error = tab === "videos" ? videosError : tab === "reels" ? reelsError : reelsError && videosError;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col overflow-hidden bg-[#070812] text-white">
      <header className="shrink-0 border-b border-white/10 bg-[#0b0d18]/90 px-3.5 pb-3 pt-3 backdrop-blur-xl sm:px-5">
        <div className="mb-3 flex items-center justify-between">
          <div><h1 className="text-xl font-extrabold tracking-tight">Search</h1><p className="mt-0.5 text-[11px] text-white/50">Find Reels, videos and creators</p></div>
          <Link to="/explore" search={{ post: "" }} className="rounded-full border border-white/10 px-3 py-2 text-[11px] font-semibold text-cyan-200 hover:bg-white/5">Explore <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link>
        </div>
        <label className="flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] px-4 shadow-inner shadow-black/20 focus-within:border-cyan-300/50 focus-within:ring-2 focus-within:ring-cyan-300/10">
          <Search className="h-5 w-5 shrink-0 text-cyan-200" />
          <span className="sr-only">Search NEXORA</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" placeholder="Search videos, Reels, creators…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/40" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="grid h-8 w-8 place-items-center rounded-full text-white/60 hover:bg-white/10"><X className="h-4 w-4" /></button>}
        </label>
        <div className="mt-3 flex gap-2" role="tablist" aria-label="Search media type">
          {(["all", "reels", "videos"] as const).map((value) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={`rounded-full border px-4 py-2 text-[11px] font-bold capitalize transition ${tab === value ? "border-cyan-300/40 bg-cyan-300/15 text-cyan-100" : "border-white/10 bg-white/[0.035] text-white/60 hover:bg-white/10"}`}>{value}</button>)}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-24 pt-3 sm:px-3">
        {deferredQuery.length >= 2 && (creatorsLoading || creators.length > 0) && (
          <section className="mb-4 px-1">
            <h2 className="mb-2 text-xs font-bold text-white/70">Creators</h2>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {creators.map((creator) => <Link key={creator.id} to="/profile/$handle" params={{ handle: creator.handle || "" }} className="flex w-20 shrink-0 flex-col items-center gap-1.5 rounded-xl p-2 hover:bg-white/5">
                <Avatar name={creator.display_name || creator.handle || "Creator"} src={creator.avatar_url} size={48} storyUserId={creator.id} />
                <span className="w-full truncate text-center text-[10px] font-semibold">{creator.display_name || creator.handle}</span>
                <span className="w-full truncate text-center text-[9px] text-white/45">@{creator.handle}</span>
              </Link>)}
              {creatorsLoading && <span className="self-center text-xs text-white/45">Searching creators…</span>}
            </div>
          </section>
        )}
        {loading ? <p className="py-16 text-center text-sm text-white/50">Loading videos…</p>
          : error ? <p role="alert" className="py-16 text-center text-sm text-white/50">Search is temporarily unavailable.</p>
          : media.length === 0 ? <div className="py-16 text-center"><Search className="mx-auto mb-3 h-8 w-8 text-white/25" /><p className="text-sm font-semibold text-white/70">{deferredQuery ? "No matching videos yet" : "No videos to show yet"}</p><p className="mt-1 text-xs text-white/40">Try another search or open Explore to discover more.</p></div>
          : <div className="grid grid-cols-3 auto-rows-[116px] gap-1 sm:auto-rows-[160px] sm:gap-1.5">
            {media.map((item, index) => {
              const isReel = item.content_type === "reel";
              const thumbnail = item.thumbnailSrc && !/\.(mp4|m4v|mov|webm|mkv)(?:$|[?#])/i.test(item.thumbnailSrc)
                ? item.thumbnailSrc : undefined;
              const preview = thumbnail || (!item.media_type?.startsWith("video/") && item.mediaSrc ? item.mediaSrc : "");
              const tall = index % 7 === 1 || isReel;
              return <Link key={item.id} to={isReel ? "/reels" : "/videos"} search={{ post: item.id } as any} className={`group relative min-h-0 overflow-hidden rounded-md border border-white/[0.07] bg-[#171827] ${tall ? "row-span-2" : ""}`} aria-label={`Open ${isReel ? "Reel" : "video"}: ${item.caption || "NEXORA media"}`}>
                {preview ? <NexoraMediaThumbnail src={preview} cacheKey={`media-poster:${preview.split("?")[0]}`} alt={item.caption || "NEXORA video"} fallbackLabel={item.caption || "Poster unavailable"} fallbackColor={item.dominant_color} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#141222] p-3 text-center text-white/75"><span className="grid h-9 w-9 place-items-center rounded-full bg-white/10"><Film className="h-4 w-4" /></span><span className="line-clamp-3 text-[11px] font-semibold">{item.caption || "Video preview unavailable"}</span></div>}
                <span className="absolute right-1.5 top-1.5 rounded-md bg-black/60 p-1 text-white">{isReel ? <Film className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}</span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-2 pb-1.5 pt-7 text-[9px] font-semibold text-white"><span className="mb-0.5 block line-clamp-2 text-[10px]">{item.caption || "NEXORA video"}</span>{Number(item.view_count ?? 0).toLocaleString()} views</span>
              </Link>;
            })}
          </div>}
      </div>
    </div>
  );
}
