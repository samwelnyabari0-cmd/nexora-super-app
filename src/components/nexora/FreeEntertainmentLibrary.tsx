import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Film, Play, Search, Tv } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { isHlsManifestUrl, isPlayableCommercialTitle, type LicensedEntertainmentTitle } from "@/lib/licensed-entertainment";
import { shouldSaveWatchProgress } from "@/lib/watch-progress";

type LibraryFilter = "All" | "Movies" | "Episodes";
type WatchProgress = { position_seconds: number; completed: boolean };

const CATALOG_FIELDS = [
  "id", "title", "synopsis", "content_type", "series_title", "season_number",
  "episode_number", "release_year", "genres", "poster_url", "playback_url",
  "playback_type", "provider_name", "provider_url", "subtitle_url",
  "subtitle_language", "duration_seconds", "license_name", "license_url",
  "rights_evidence_url", "attribution_text", "commercial_use_allowed", "rights_verified_at", "is_published",
].join(",");

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatRuntime(seconds: number | null) {
  return seconds && Number.isFinite(seconds) ? formatTime(seconds) : "Runtime unavailable";
}

export function FreeEntertainmentLibrary({
  initialCategory = "All",
  initialSelectedId,
  detailOnly = false,
  returnTo = "/watch",
}: {
  initialCategory?: LibraryFilter;
  initialSelectedId?: string;
  detailOnly?: boolean;
  returnTo?: string;
}) {
  const { user } = useSession();
  const [titles, setTitles] = useState<LicensedEntertainmentTitle[]>([]);
  const [progress, setProgress] = useState<Record<string, WatchProgress>>({});
  const [filter, setFilter] = useState<LibraryFilter>(initialCategory);
  const [search, setSearch] = useState("");
  const selectedId = initialSelectedId ?? null;
  const returnToPath = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/watch";
  const titleReturnTo = `${returnToPath}${returnToPath.includes("?") ? "&" : "?"}libraryFilter=${filter}`;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [playerError, setPlayerError] = useState("");
  const lastSavedAt = useRef<Record<string, number>>({});
  const videoRef = useRef<HTMLVideoElement>(null);
  const destroyHlsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");

    void (async () => {
      const progressRequest = user?.id
        ? (supabase as any)
            .from("entertainment_watch_progress")
            .select("title_id,position_seconds,completed")
            .eq("user_id", user.id)
        : Promise.resolve({ data: [], error: null });

      const [catalogResult, progressResult] = await Promise.all([
        (supabase as any)
          .from("licensed_entertainment")
          .select(CATALOG_FIELDS)
          .eq("is_published", true)
          .eq("commercial_use_allowed", true)
          .not("rights_verified_at", "is", null)
          .order("created_at", { ascending: false })
          .limit(100),
        progressRequest,
      ]);

      if (!active) return;
      if (catalogResult.error) {
        setLoadError("The free movie and episode library is being prepared. Please try again later.");
        setTitles([]);
      } else {
        const rows = (catalogResult.data ?? []) as LicensedEntertainmentTitle[];
        setTitles(rows.filter(isPlayableCommercialTitle));
      }

      if (!progressResult.error) {
        const next: Record<string, WatchProgress> = {};
        for (const row of progressResult.data ?? []) {
          next[row.title_id] = {
            position_seconds: Number(row.position_seconds ?? 0),
            completed: Boolean(row.completed),
          };
        }
        setProgress(next);
      }
      setLoading(false);
    })().catch(() => {
      if (!active) return;
      setLoadError("We couldn't load the free entertainment library. Check your connection and try again.");
      setLoading(false);
    });

    return () => { active = false; };
  }, [user?.id]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return titles.filter((title) => {
      const matchesType = filter === "All" ||
        (filter === "Movies" ? title.content_type === "movie" : title.content_type === "episode");
      const searchable = [
        title.title,
        title.series_title,
        title.synopsis,
        title.provider_name,
        ...(title.genres ?? []),
      ].filter(Boolean).join(" ").toLowerCase();
      return matchesType && (!query || searchable.includes(query));
    });
  }, [titles, filter, search]);

  const continueWatching = useMemo(
    () => titles.filter((title) => {
      const saved = progress[title.id];
      return saved && !saved.completed && saved.position_seconds > 10;
    }).sort((a, b) => (progress[b.id]?.position_seconds ?? 0) - (progress[a.id]?.position_seconds ?? 0)),
    [titles, progress],
  );

  const selected = titles.find((title) => title.id === selectedId) ?? null;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !selected || selected.playback_type !== "video") return;
    let cancelled = false;

    const startPlayback = async () => {
      if (isHlsManifestUrl(selected.playback_url)) {
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = selected.playback_url;
          return;
        }

        const { default: HlsEngine } = await import("hls.js");
        if (cancelled) return;
        if (!HlsEngine.isSupported()) {
          setPlayerError("HLS playback is not supported by this browser.");
          return;
        }

        const hls = new HlsEngine({ enableWorker: true, capLevelToPlayerSize: true });
        destroyHlsRef.current = () => hls.destroy();
        hls.on(HlsEngine.Events.ERROR, (_event, data) => {
          if (data.fatal) setPlayerError("This stream could not be loaded. Please try another title.");
        });
        hls.loadSource(selected.playback_url);
        hls.attachMedia(video);
        return;
      }

      video.src = selected.playback_url;
    };

    setPlayerError("");
    void startPlayback().catch(() => {
      if (!cancelled) setPlayerError("The video player could not be initialized.");
    });

    return () => {
      cancelled = true;
      destroyHlsRef.current?.();
      destroyHlsRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [selected?.id, selected?.playback_url, selected?.playback_type]);

  async function saveProgress(title: LicensedEntertainmentTitle, position: number, completed = false) {
    const safePosition = Number.isFinite(position) ? Math.max(0, Math.floor(position)) : 0;
    setProgress((current) => ({
      ...current,
      [title.id]: { position_seconds: safePosition, completed },
    }));
    if (!user?.id) return;
    const { error } = await (supabase as any)
      .from("entertainment_watch_progress")
      .upsert({
        user_id: user.id,
        title_id: title.id,
        position_seconds: safePosition,
        completed,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,title_id" });
    if (error) console.warn("Could not save entertainment watch progress:", error.message);
  }

  return (
    <section aria-label="Free movies and episodes with verified commercial rights" className="min-w-0 space-y-4">
      {!detailOnly && <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Free to watch · rights checked</p>
          <h2 className="flex items-center gap-2 text-xl font-black tracking-tight">
            <Film className="h-5 w-5" /> Free Movies & Episodes
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">Complete films and episodes with verified commercial-use permissions. Runtime and creator credits are shown.</p>
        </div>
        <span className="rounded-full border px-3 py-1.5 text-[10px] font-semibold text-muted-foreground">No rental fees</span>
      </header>}

      {selected && (
        <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
          <div className="flex items-center gap-3">
            {detailOnly && (
              <button type="button" onClick={() => {
                window.location.assign(titleReturnTo);
              }} aria-label="Go back to movies and episodes" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-background hover:bg-muted">
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary">
                {selected.content_type === "movie" ? "Complete film" : "Complete episode"}
              </p>
              <h3 className={detailOnly ? "text-base font-bold" : "truncate text-sm font-bold"}>{selected.title}</h3>
            </div>
          </div>
          {selected.synopsis && <p className="text-xs text-muted-foreground">{selected.synopsis}</p>}
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            {selected.playback_type === "video" ? (
              <video
                key={selected.id}
                ref={videoRef}
                poster={selected.poster_url ?? undefined}
                controls
                autoPlay
                playsInline
                preload="metadata"
                onLoadedMetadata={(event) => {
                  const saved = progress[selected.id];
                  const video = event.currentTarget;
                  if (saved && !saved.completed && saved.position_seconds > 10 &&
                    (!Number.isFinite(video.duration) || saved.position_seconds < video.duration - 10)) {
                    video.currentTime = saved.position_seconds;
                  }
                }}
                onTimeUpdate={(event) => {
                  const video = event.currentTarget;
                  if (!user?.id || !shouldSaveWatchProgress(lastSavedAt.current, selected.id, video.currentTime)) return;
                  lastSavedAt.current[selected.id] = video.currentTime;
                  void saveProgress(selected, video.currentTime);
                }}
                onEnded={(event) => void saveProgress(selected, event.currentTarget.duration || 0, true)}
                onError={() => setPlayerError("This stream is temporarily unavailable. Please try another title.")}
                className="h-full w-full object-contain"
              >
                {selected.subtitle_url && (
                  <track
                    kind="subtitles"
                    src={selected.subtitle_url}
                    srcLang={selected.subtitle_language || "en"}
                    label={selected.subtitle_language || "Subtitles"}
                    default
                  />
                )}
              </video>
            ) : (
              <iframe
                key={selected.id}
                src={`${selected.playback_url}${selected.playback_url.includes("?") ? "&" : "?"}autoplay=1&playsinline=1&rel=0`}
                title={selected.title}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
                className="h-full w-full border-0"
              />
            )}
          </div>
          {playerError && <p role="alert" className="text-xs text-destructive">{playerError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>{selected.provider_name} · {selected.license_name} · {formatRuntime(selected.duration_seconds)}</span>
            <span className="flex gap-3">
              <a href={selected.provider_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">Source</a>
              <a href={selected.license_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">License</a>
              <a href={selected.rights_evidence_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">Rights proof</a>
            </span>
          </div>
          <p className="rounded-lg bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Required attribution:</span> {selected.attribution_text}
          </p>
          {selected.content_type === "episode" && (
            <p className="text-xs text-muted-foreground">
              {selected.series_title} · Season {selected.season_number} · Episode {selected.episode_number}
            </p>
          )}
          {!user?.id && selected.playback_type === "video" && (
            <p className="text-[11px] text-muted-foreground">Sign in to save your watch progress across devices.</p>
          )}
        </div>
      )}
      {detailOnly && loading && <p className="rounded-xl border p-4 text-sm text-muted-foreground">Loading your film…</p>}
      {detailOnly && !loading && !loadError && !selected && <p role="status" className="rounded-xl border p-4 text-sm text-muted-foreground">This title is unavailable or no longer published.</p>}
      {detailOnly && loadError && <p role="alert" className="rounded-xl border p-4 text-sm text-destructive">{loadError}</p>}

      {!detailOnly && continueWatching.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-bold">Continue watching</h3>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {continueWatching.map((title) => (
              <Link key={title.id} to="/watch" search={{ titleId: title.id, returnTo: titleReturnTo }} className="flex w-64 shrink-0 items-center gap-3 rounded-xl border bg-card p-2 text-left hover:bg-muted/50">
                {title.poster_url ? <img src={title.poster_url} alt="" loading="lazy" className="h-16 w-12 rounded-md object-cover" /> : <span className="grid h-16 w-12 place-items-center rounded-md bg-muted"><Film className="h-5 w-5" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-xs font-bold">{title.title}</span>
                  <span className="mt-1 block text-[10px] text-muted-foreground">{formatTime(progress[title.id]?.position_seconds ?? 0)} watched</span>
                </span>
                <Play className="h-4 w-4 shrink-0 text-primary" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {!detailOnly && <div className="flex flex-wrap items-center gap-2">
        {(["All", "Movies", "Episodes"] as LibraryFilter[]).map((value) => (
          <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === value ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
            {value}
          </button>
        ))}
        <label className="ml-auto flex min-w-0 flex-1 items-center gap-2 rounded-full border bg-muted/30 px-3 py-2 sm:max-w-xs">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="sr-only">Search full movies and episodes</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search titles or genres" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
        </label>
      </div>}

      {!detailOnly && loading && <p className="rounded-xl border p-4 text-sm text-muted-foreground">Loading the verified free library…</p>}
      {!detailOnly && !loading && loadError && <p role="status" className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{loadError}</p>}
      {!detailOnly && !loading && !loadError && visible.length === 0 && (
        <div className="rounded-2xl border border-dashed p-6 text-center">
          <Tv className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
          <h3 className="text-sm font-bold">More free titles are coming</h3>
          <p className="mx-auto mt-1 max-w-lg text-xs text-muted-foreground">
            Nexora is adding independent films and full episodes after commercial streaming rights are checked. No unlicensed or subscription-only streams are listed here.
          </p>
        </div>
      )}
      {!detailOnly && <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {visible.map((title) => {
          const saved = progress[title.id];
          const episodeLabel = title.content_type === "episode"
            ? `S${title.season_number ?? "?"} · E${title.episode_number ?? "?"}`
            : title.release_year ? String(title.release_year) : "Film";
          const filmKind = title.duration_seconds && title.duration_seconds < 3600 ? "Short film" : "Feature film";
          return (
            <Link key={title.id} to="/watch" search={{ titleId: title.id, returnTo: titleReturnTo }}
              className="group block min-w-0 overflow-hidden rounded-xl border bg-card text-left transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="relative aspect-[2/3] bg-muted">
                {title.poster_url
                  ? <img src={title.poster_url} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]" />
                  : <span className="grid h-full place-items-center text-muted-foreground">{title.content_type === "episode" ? <Tv className="h-10 w-10" /> : <Film className="h-10 w-10" />}</span>}
                <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground"><Play className="h-5 w-5 fill-current" /></span>
                </span>
                <span className="absolute left-2 top-2 rounded-full bg-black/75 px-2 py-1 text-[9px] font-bold text-white">{title.content_type === "movie" ? "FILM" : "EPISODE"}</span>
                {saved && !saved.completed && saved.position_seconds > 10 && title.duration_seconds && (
                  <span className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
                    <span className="block h-full bg-primary" style={{ width: `${Math.min(100, saved.position_seconds / title.duration_seconds * 100)}%` }} />
                  </span>
                )}
              </div>
              <span className="block space-y-1 p-2.5">
                <span className="line-clamp-2 block text-xs font-bold">{title.title}</span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {title.series_title ? `${title.series_title} · ${episodeLabel}` : `${filmKind} · ${title.release_year ?? "Year unknown"}`}
                </span>
                <span className="block truncate text-[10px] text-muted-foreground">{formatRuntime(title.duration_seconds)} · {title.genres?.slice(0, 2).join(" · ") || title.provider_name}</span>
              </span>
            </Link>
          );
        })}
      </div>}
    </section>
  );
}
