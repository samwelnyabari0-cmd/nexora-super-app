import { useEffect, useState } from "react";
import { Clapperboard, Play, Tv, Film, ExternalLink } from "lucide-react";

type EntertainmentItem = {
  id: string;
  title: string;
  description: string;
  image: string | null;
  year?: string;
  kind: "show" | "movie" | "anime";
  trailerUrl?: string | null;
  externalUrl: string;
};

type Tab = "All" | "Movies" | "Series & Shows" | "Anime";

const DISCOVERY_CACHE_KEY = "nexora:entertainment-discovery:v1";
const DISCOVERY_CACHE_TTL = 20 * 60 * 1000;
let memoryCache: EntertainmentItem[] | null = null;
let discoveryRequest: Promise<EntertainmentItem[]> | null = null;

function readDiscoveryCache(): EntertainmentItem[] | null {
  if (memoryCache) return memoryCache;
  try {
    const raw = window.localStorage.getItem(DISCOVERY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: number; items?: EntertainmentItem[] };
    if (!parsed.expiresAt || parsed.expiresAt <= Date.now() || !Array.isArray(parsed.items)) {
      window.localStorage.removeItem(DISCOVERY_CACHE_KEY);
      return null;
    }
    memoryCache = parsed.items;
    return memoryCache;
  } catch { return null; }
}

async function fetchDiscoveryItems(): Promise<EntertainmentItem[]> {
  if (discoveryRequest) return discoveryRequest;
  discoveryRequest = (async () => {
    const today = new Date().toISOString().slice(0, 10);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 9000);
    try {
      const requests = await Promise.allSettled([
        fetch("https://api.tvmaze.com/schedule?country=US&date=" + today, { signal: controller.signal }).then(r => r.ok ? r.json() : []),
        fetch("https://api.jikan.moe/v4/seasons/now?sfw=true&limit=12", { signal: controller.signal }).then(r => r.ok ? r.json() : { data: [] }),
        fetch("https://api.jikan.moe/v4/top/anime?type=movie&limit=12", { signal: controller.signal }).then(r => r.ok ? r.json() : { data: [] }),
      ]);
      const next: EntertainmentItem[] = [];
      const schedule = requests[0].status === "fulfilled" && Array.isArray(requests[0].value) ? requests[0].value : [];
      for (const row of schedule) {
        const show = row.show;
        if (!show?.id || !show?.name) continue;
        next.push({
          id: "tvmaze-" + show.id, title: show.name,
          description: [show.type, show.genres?.slice(0, 2).join(" · "), row.name].filter(Boolean).join(" · ") || "TV series and show",
          image: show.image?.medium || show.image?.original || null,
          year: show.premiered?.slice(0, 4), kind: "show",
          externalUrl: show.url || "https://www.tvmaze.com/",
        });
      }
      const anime = requests[1].status === "fulfilled" ? requests[1].value?.data ?? [] : [];
      for (const row of anime) {
        if (!row?.mal_id || !row?.title) continue;
        next.push({
          id: "anime-" + row.mal_id, title: row.title,
          description: row.synopsis || "Currently airing anime",
          image: row.images?.jpg?.large_image_url || row.images?.jpg?.image_url || null,
          year: row.year ? String(row.year) : undefined, kind: "anime",
          trailerUrl: row.trailer?.embed_url || null,
          externalUrl: row.url || "https://myanimelist.net/",
        });
      }
      const movies = requests[2].status === "fulfilled" ? requests[2].value?.data ?? [] : [];
      for (const row of movies) {
        if (!row?.mal_id || !row?.title) continue;
        next.push({
          id: "anime-movie-" + row.mal_id, title: row.title,
          description: row.synopsis || "Animated feature film",
          image: row.images?.jpg?.large_image_url || row.images?.jpg?.image_url || null,
          year: row.year ? String(row.year) : undefined, kind: "movie",
          trailerUrl: row.trailer?.embed_url || null,
          externalUrl: row.url || "https://myanimelist.net/",
        });
      }
      const unique = Array.from(new Map(next.map(item => [item.id, item])).values());
      if (unique.length) {
        memoryCache = unique;
        try {
          window.localStorage.setItem(DISCOVERY_CACHE_KEY, JSON.stringify({
            expiresAt: Date.now() + DISCOVERY_CACHE_TTL, items: unique,
          }));
        } catch { /* In-memory cache remains available if storage is blocked or full. */ }
      }
      return unique;
    } finally { window.clearTimeout(timeout); }
  })().finally(() => { discoveryRequest = null; });
  return discoveryRequest;
}


function youtubeEmbed(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const id = url.hostname === "youtu.be"
      ? url.pathname.slice(1)
      : url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1];
    return id ? "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?autoplay=1&rel=0" : null;
  } catch { return null; }
}

export function EntertainmentDiscovery({ compact = false, feed = false }: { compact?: boolean; feed?: boolean }) {
  const [items, setItems] = useState<EntertainmentItem[]>([]);
  const [tab, setTab] = useState<Tab>("All");
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sourceNote, setSourceNote] = useState("");
  const [trailerNotice, setTrailerNotice] = useState("");
  const [trailerUrls, setTrailerUrls] = useState<Record<string, string>>({});

  async function playTrailer(item: EntertainmentItem) {
    const knownUrl = trailerUrls[item.id] || item.trailerUrl;
    if (knownUrl) { setTrailerNotice(""); setPlaying(item.id); return; }
    setTrailerNotice("No playable official trailer is available for " + item.title + " yet. Open Details to view its listing.");
  }

  useEffect(() => {
    let active = true;
    const cached = readDiscoveryCache();
    if (cached?.length) {
      setItems(cached);
      setSourceNote("Fast cached listings · refreshing in the background.");
      setLoading(false);
    }
    void fetchDiscoveryItems().then((next) => {
      if (!active) return;
      if (next.length) {
        setItems(next);
        setSourceNote("Free public feeds · TVmaze series and shows + Jikan anime and animated films.");
      } else if (!cached?.length) {
        setSourceNote("Entertainment feeds are temporarily unavailable.");
      }
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      if (!cached?.length) setSourceNote("Entertainment feeds are temporarily unavailable.");
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const visible = items.filter(item => tab === "All" || (tab === "Movies" ? item.kind === "movie" : tab === "Series & Shows" ? item.kind === "show" : item.kind === "anime"));
  const limit = compact ? 6 : 18;
  const feedItem = visible.find(item => Boolean(item.trailerUrl));
  const feedEmbed = youtubeEmbed(feedItem?.trailerUrl);
  if (feed) {
    if (loading || !feedItem || !feedEmbed) return null;
    return (
      <article className="media-feed-item min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Entertainment trailer</span>
          <span className="text-[10px] text-muted-foreground">Jikan · trailer listing</span>
        </div>
        <div className="relative aspect-video overflow-hidden bg-black">
          {playing === feedItem.id ? (
            <iframe title={feedItem.title + " trailer"} src={feedEmbed} loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin" allowFullScreen className="h-full w-full" />
          ) : (
            <button type="button" onClick={() => void playTrailer(feedItem)} className="group relative h-full w-full text-left" aria-label={"Play trailer for " + feedItem.title}>
              {feedItem.image && <img src={feedItem.image} alt="" loading="lazy" className="h-full w-full object-cover opacity-75" />}
              <span className="absolute inset-0 grid place-items-center bg-black/20"><span className="grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-xl"><Play className="h-6 w-6 fill-current" /></span></span>
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 p-3">
          <div className="min-w-0"><h3 className="truncate text-sm font-bold">{feedItem.title}</h3><p className="line-clamp-1 text-xs text-muted-foreground">{feedItem.year || "Anime"} · Official trailer listing</p></div>
          <a href={feedItem.externalUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs font-semibold text-primary">Details <ExternalLink className="inline h-3 w-3" /></a>
        </div>
      </article>
    );
  }
  return (
    <section className="min-w-0 space-y-3" aria-label="Entertainment trailers and discovery">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Watch something new</p><h2 className="flex items-center gap-2 text-lg font-bold"><Clapperboard className="h-5 w-5" /> Movies, Series & Shows</h2></div>
        <span className="text-[10px] text-muted-foreground">Tap a trailer to play</span>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {(["All", "Movies", "Series & Shows", "Anime"] as Tab[]).map(value => <button key={value} type="button" onClick={() => setTab(value)} aria-pressed={tab === value} className={"shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold " + (tab === value ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{value}</button>)}
      </div>
      {loading && <p className="rounded-xl border p-4 text-sm text-muted-foreground">Loading free entertainment listings…</p>}
      {trailerNotice && <p role="status" className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">{trailerNotice}</p>}
      {!loading && !visible.length && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No titles are available in this category right now.</p>}
      <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
        {visible.slice(0, limit).map(item => {
          const embed = youtubeEmbed(trailerUrls[item.id] || item.trailerUrl);
          return <article key={item.id} className="min-w-0 overflow-hidden rounded-xl border bg-card">
            <div className="relative aspect-[2/3] bg-muted">
              {playing === item.id && embed ? <iframe title={item.title + " trailer"} src={embed} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen className="h-full w-full" /> : item.image ? <img src={item.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-muted-foreground">{item.kind === "show" ? <Tv className="h-10 w-10" /> : <Film className="h-10 w-10" />}</div>}
              {playing !== item.id && <button type="button" onClick={() => void playTrailer(item)} aria-label={"Play trailer for " + item.title} className="absolute inset-0 grid place-items-center bg-black/15"><span className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg"><Play className="h-5 w-5 fill-current" /></span></button>}
            </div>
            <div className="space-y-1.5 p-2.5">
              <h3 className="line-clamp-2 text-xs font-bold">{item.title}</h3>
              <p className="line-clamp-1 text-[10px] text-muted-foreground">{item.year || item.kind} · {item.kind === "show" ? "TVmaze" : "Jikan"}</p>
              <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary">Details <ExternalLink className="h-3 w-3" /></a>
            </div>
          </article>;
        })}
      </div>
      <p className="text-[10px] text-muted-foreground">{sourceNote} · Only available official trailer embeds are playable here; full movies and episodes require authorized stream rights.</p>
    </section>
  );
}
