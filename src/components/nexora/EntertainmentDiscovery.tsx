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

export function EntertainmentDiscovery({ compact = false }: { compact?: boolean }) {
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
    const tmdbKey = import.meta.env.VITE_TMDB_API_KEY;
    const match = item.id.match(/^tmdb-(movie|tv)-(\\d+)$/);
    if (tmdbKey && match) {
      try {
        const response = await fetch("https://api.themoviedb.org/3/" + match[1] + "/" + match[2] + "/videos?api_key=" + encodeURIComponent(tmdbKey));
        const payload = response.ok ? await response.json() : { results: [] };
        const trailer = (payload.results ?? []).find((video: { site?: string; type?: string; official?: boolean; key?: string }) => video.site === "YouTube" && video.type === "Trailer" && video.key && video.official !== false);
        if (trailer?.key) {
          const url = "https://www.youtube.com/watch?v=" + trailer.key;
          setTrailerUrls(current => ({ ...current, [item.id]: url }));
          setPlaying(item.id);
          setTrailerNotice("");
          return;
        }
      } catch { /* Show the no-trailer message below. */ }
    }
    setTrailerNotice("No playable official trailer is available for " + item.title + " yet. Open Details to view its listing.");
  }

  useEffect(() => {
    let active = true;
    const load = async () => {
      const today = new Date().toISOString().slice(0, 10);
      const requests = await Promise.allSettled([
        fetch("https://api.tvmaze.com/schedule?country=US&date=" + today).then(r => r.ok ? r.json() : []),
        fetch("https://api.jikan.moe/v4/seasons/now?sfw=true&limit=12").then(r => r.ok ? r.json() : { data: [] }),
        fetch("https://api.jikan.moe/v4/top/anime?type=movie&limit=12").then(r => r.ok ? r.json() : { data: [] }),
      ]);
      if (!active) return;
      const next: EntertainmentItem[] = [];
      const schedule = requests[0].status === "fulfilled" && Array.isArray(requests[0].value) ? requests[0].value : [];
      for (const row of schedule) {
        const show = row.show;
        if (!show?.id || !show?.name) continue;
        next.push({
          id: "tvmaze-" + show.id,
          title: show.name,
          description: [show.type, show.genres?.slice(0, 2).join(" · "), row.name].filter(Boolean).join(" · ") || "TV series and show",
          image: show.image?.medium || show.image?.original || null,
          year: show.premiered?.slice(0, 4),
          kind: "show",
          externalUrl: show.url || "https://www.tvmaze.com/",
        });
      }
      const anime = requests[1].status === "fulfilled" ? requests[1].value?.data ?? [] : [];
      for (const row of anime) {
        next.push({
          id: "anime-" + row.mal_id,
          title: row.title,
          description: row.synopsis || "Currently airing anime",
          image: row.images?.jpg?.large_image_url || row.images?.jpg?.image_url || null,
          year: row.year ? String(row.year) : undefined,
          kind: "anime",
          trailerUrl: row.trailer?.embed_url || null,
          externalUrl: row.url || "https://myanimelist.net/",
        });
      }
      const movies = requests[2].status === "fulfilled" ? requests[2].value?.data ?? [] : [];
      for (const row of movies) {
        next.push({
          id: "anime-movie-" + row.mal_id,
          title: row.title,
          description: row.synopsis || "Animated feature film",
          image: row.images?.jpg?.large_image_url || row.images?.jpg?.image_url || null,
          year: row.year ? String(row.year) : undefined,
          kind: "movie",
          trailerUrl: row.trailer?.embed_url || null,
          externalUrl: row.url || "https://myanimelist.net/",
        });
      }

      const tmdbKey = import.meta.env.VITE_TMDB_API_KEY;
      if (tmdbKey) {
        const tmdbResults = await Promise.allSettled([
          fetch("https://api.themoviedb.org/3/trending/movie/week?api_key=" + encodeURIComponent(tmdbKey)).then(r => r.ok ? r.json() : { results: [] }),
          fetch("https://api.themoviedb.org/3/trending/tv/week?api_key=" + encodeURIComponent(tmdbKey)).then(r => r.ok ? r.json() : { results: [] }),
        ]);
        if (!active) return;
        for (const [index, result] of tmdbResults.entries()) {
          const rows = result.status === "fulfilled" ? result.value?.results ?? [] : [];
          for (const row of rows.slice(0, 10)) {
            const isMovie = index === 0;
            next.unshift({
              id: "tmdb-" + (isMovie ? "movie-" : "tv-") + row.id,
              title: row.title || row.name || "Untitled",
              description: row.overview || "Trending " + (isMovie ? "movie" : "series"),
              image: row.poster_path ? "https://image.tmdb.org/t/p/w500" + row.poster_path : null,
              year: (row.release_date || row.first_air_date || "").slice(0, 4),
              kind: isMovie ? "movie" : "show",
              externalUrl: "https://www.themoviedb.org/" + (isMovie ? "movie/" : "tv/") + row.id,
            });
          }
        }
      }
      const unique = Array.from(new Map(next.map(item => [item.id, item])).values());
      setItems(unique);
      setSourceNote(tmdbKey ? "Free public feeds · TMDB trending + TVmaze + Jikan" : "Free public feeds · TVmaze + Jikan anime. Add VITE_TMDB_API_KEY for mainstream movie and TV discovery.");
      setLoading(false);
    };
    void load().catch(() => { if (active) { setSourceNote("Entertainment feeds are temporarily unavailable."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const visible = items.filter(item => tab === "All" || (tab === "Movies" ? item.kind === "movie" : tab === "Series & Shows" ? item.kind === "show" : item.kind === "anime"));
  const limit = compact ? 6 : 18;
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
