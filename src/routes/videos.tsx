import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Play, Video, ArrowLeft, BarChart3, Heart, Share2, Repeat2, Bookmark, MoreHorizontal,
  Eye, Search, House, Music2, Trophy, Clapperboard, Tv, Radio,
  ListVideo, Gamepad2, GraduationCap, Newspaper, Cpu, Laugh, MessageCircle, ShieldCheck, Sparkles, UsersRound,
  Clock3, List, PanelLeftClose, PanelLeftOpen, ThumbsUp, Plus,
  Pause, PictureInPicture2, Maximize2, Minimize2, Volume2, VolumeX,
} from "lucide-react";
import { useStrictMediaItems } from "@/components/nexora/StrictMediaFeed";
import { useSession } from "@/lib/session";
import { recordUserMediaPostImpression, recordUserMediaPostView } from "@/lib/post-views";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { MediaComments } from "@/components/nexora/MediaComments";
import { Avatar } from "@/components/nexora/ui";
import { formatRelativeTime, formatExactDateTime } from "@/lib/format-relative-time";
import { AutoCommuteDownloader } from "@/components/nexora/AutoCommuteDownloader";
import { WorldNewsPanel } from "@/components/nexora/WorldNewsPanel";
import { MultiSportHub } from "@/components/nexora/MultiSportHub";
import { ComedyHub } from "@/components/nexora/ComedyHub";
import { ComedyVideoStream } from "@/components/nexora/ComedyVideoStream";
import { EducationDiscovery } from "@/components/nexora/EducationDiscovery";
import { EntertainmentDiscovery } from "@/components/nexora/EntertainmentDiscovery";
import { FreeEntertainmentLibrary } from "@/components/nexora/FreeEntertainmentLibrary";
import { SponsoredBoostFeed } from "@/components/nexora/SponsoredBoostFeed";
import { goBackOrFallback } from "@/lib/navigation-history";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";
import { createVideosPlaybackSession, mergeVideosSearch, validateVideosSearch, VIDEO_CATEGORY_LABELS, getOptionalTechnologyFeedError, matchesVideosSearch } from "@/lib/videos-route-state";
import { addVideoToPlaylist, createVideoPlaylist, parseVideoHistory, parseVideoPlaylists, recordVideoHistory, type VideoHistoryEntry, type VideoPlaylist } from "@/lib/videos-library";

const categories = [
  { label: "Home", icon: House, terms: [] as string[] },
  { label: "Music", icon: Music2, terms: ["music", "song", "audio", "concert", "beat", "dj", "afrobeats", "gospel", "hip hop", "rap"] },
  { label: "Gaming", icon: Gamepad2, terms: ["game", "gaming", "gamer", "gameplay", "playstation", "xbox", "nintendo", "esports", "minecraft", "fortnite", "pubg", "free fire"] },
  { label: "Sports", icon: Trophy, terms: ["sport", "football", "soccer", "basketball", "rugby", "tennis", "match", "goal", "fitness"] },
  { label: "Movies", icon: Clapperboard, terms: ["movie", "film", "cinema", "trailer", "short film"] },
  { label: "Series & Shows", icon: Tv, terms: ["series", "episode", "show", "season", "drama", "comedy", "documentary"] },
  { label: "Education", icon: GraduationCap, terms: ["learn", "lesson", "tutorial", "education", "course", "study", "how to", "explained", "school"] },
  { label: "News", icon: Newspaper, terms: ["news", "breaking", "politics", "update", "report", "headline", "current affairs"] },
  { label: "Technology", icon: Cpu, terms: ["tech", "technology", "ai", "artificial intelligence", "software", "gadget", "phone", "review", "coding"] },
  { label: "Comedy", icon: Laugh, terms: ["comedy", "funny", "humor", "prank", "skit", "joke", "memes"] },
] as const;

export const Route = createFileRoute("/videos")({
  validateSearch: validateVideosSearch,
  head: () => ({ meta: [{ title: "Videos — NEXORA" }, { name: "description", content: "Discover, search and watch videos on NEXORA." }] }),
  component: Videos,
});

function Videos() {
  const { items, loading, error, refreshItemUrl, loadMediaUrl } = useStrictMediaItems("video");
  const { user } = useSession();
  const navigate = useNavigate({ from: "/videos" });
  const { post: requestedPostId, category: requestedCategory, view: requestedView, libraryFilter: requestedLibraryFilter, returnTo } = Route.useSearch();
  const router = useRouter();
  const [activeId, setActiveId] = useState<string | null>(requestedPostId ?? null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const playbackSessionRef = useRef(createVideosPlaybackSession());
  playbackSessionRef.current.activate(activeId);
  const [searchText, setSearchText] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [category, setCategory] = useState<string>(() => categories.some((entry) => entry.label === requestedCategory) ? requestedCategory! : "Home");
  const [entertainmentMode, setEntertainmentMode] = useState<"discovery" | "library" | null>(() => requestedView ?? null);
  const [liked, setLiked] = useState<string[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [reposted, setReposted] = useState<string[]>([]);
  const [repostCounts, setRepostCounts] = useState<Record<string, number>>({});
  const [shareCounts, setShareCounts] = useState<Record<string, number>>({});
  const [creatorProfiles, setCreatorProfiles] = useState<Record<string, { display_name: string | null; handle: string; avatar_url: string | null; private_profile: boolean }>>({});
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [videoSection, setVideoSection] = useState<"home" | "subscriptions" | "history" | "playlists" | "watchLater" | "liked">("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [videoHistory, setVideoHistory] = useState<VideoHistoryEntry[]>([]);
  const [videoPlaylists, setVideoPlaylists] = useState<VideoPlaylist[]>([]);
  const [historyHydratedFor, setHistoryHydratedFor] = useState<string | null>(null);
  const [playlistsHydratedFor, setPlaylistsHydratedFor] = useState<string | null>(null);
  const [playlistName, setPlaylistName] = useState("");
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [followedCreatorIds, setFollowedCreatorIds] = useState<string[]>([]);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playerMuted, setPlayerMuted] = useState(true);
  const [playerTime, setPlayerTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [isPlayerPlaying, setIsPlayerPlaying] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const watchVideoRef = useRef<HTMLVideoElement | null>(null);
  const libraryReturnTo = `/videos?category=${encodeURIComponent(category)}${entertainmentMode ? `&view=${entertainmentMode}` : ""}`;
  const watchProgressRef = useRef(new Map<string, { lastPingSecond: number; lastPlaybackSecond: number; completionRecorded: boolean }>());
  const qualifiedViewsRef = useRef(new Set<string>());
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const historyStorageKey = `nexora:videos:history:${user?.id ?? "guest"}`;
  const playlistsStorageKey = `nexora:videos:playlists:${user?.id ?? "guest"}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setVideoHistory(parseVideoHistory(window.localStorage.getItem(historyStorageKey)));
    setVideoPlaylists(parseVideoPlaylists(window.localStorage.getItem(playlistsStorageKey)));
    setHistoryHydratedFor(historyStorageKey);
    setPlaylistsHydratedFor(playlistsStorageKey);
    setActivePlaylistId(null);
  }, [historyStorageKey, playlistsStorageKey]);

  useEffect(() => {
    if (typeof window !== "undefined" && historyHydratedFor === historyStorageKey) window.localStorage.setItem(historyStorageKey, JSON.stringify(videoHistory));
  }, [historyStorageKey, historyHydratedFor, videoHistory]);

  useEffect(() => {
    if (typeof window !== "undefined" && playlistsHydratedFor === playlistsStorageKey) window.localStorage.setItem(playlistsStorageKey, JSON.stringify(videoPlaylists));
  }, [playlistsStorageKey, playlistsHydratedFor, videoPlaylists]);

  useEffect(() => {
    let active = true;
    if (!user?.id) { setFollowedCreatorIds([]); return; }
    void (supabase as any).from("follows").select("following_id").eq("follower_id", user.id).limit(500)
      .then(({ data, error: followError }: { data: Array<{ following_id: string }> | null; error: unknown }) => {
        if (active && !followError) setFollowedCreatorIds((data ?? []).map((row) => row.following_id));
      });
    return () => { active = false; };
  }, [user?.id]);

  function recordViewedVideo(postId: string) {
    setVideoHistory((current) => recordVideoHistory(current, postId));
  }

  function handlePlayerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLElement && /^(INPUT|BUTTON|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
    const video = watchVideoRef.current;
    if (!video) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "k") { event.preventDefault(); if (video.paused) void video.play(); else video.pause(); }
    else if (key === "j" || key === "arrowleft") { event.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 10); }
    else if (key === "l" || key === "arrowright") { event.preventDefault(); video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10); }
    else if (key === "m") { const nextMuted = !video.muted; video.muted = nextMuted; setPlayerMuted(nextMuted); }
    else if (key === "f") { event.preventDefault(); if (document.fullscreenElement) void document.exitFullscreen(); else void video.parentElement?.requestFullscreen?.(); }
  }
  useEffect(() => {
    const channel = supabase
      .channel(`videos-engagement-counts-${user?.id ?? "guest"}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "user_media_posts" }, (payload: any) => {
        const row = payload.new;
        if (!row?.id) return;
        setLikeCounts((current) => ({ ...current, [row.id]: Number(row.like_count ?? 0) }));
        setCommentCounts((current) => ({ ...current, [row.id]: Number(row.comment_count ?? 0) }));
        setShareCounts((current) => ({ ...current, [row.id]: Number(row.share_count ?? 0) }));
        setRepostCounts((current) => ({ ...current, [row.id]: Number(row.repost_count ?? 0) }));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id]);


  useEffect(() => {
    setActiveId(requestedPostId ?? null);
    setPlayingVideoId(null);
    setCommentsOpen(false);
  }, [requestedPostId]);

  useEffect(() => {
    setCategory(VIDEO_CATEGORY_LABELS.includes(requestedCategory as (typeof VIDEO_CATEGORY_LABELS)[number]) ? requestedCategory! : "Home");
    setEntertainmentMode(requestedView ?? null);
  }, [requestedCategory, requestedView]);

  useEffect(() => {
    const session = createVideosPlaybackSession();
    playbackSessionRef.current = session;
    session.activate(activeIdRef.current);
    return () => {
      session.dispose();
      watchProgressRef.current.clear();
      qualifiedViewsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!activeId) return;
    const item = itemsById.get(activeId);
    if (item && !item.mediaSrc) void loadMediaUrl(item);
  }, [activeId, itemsById, loadMediaUrl]);

  useEffect(() => {
    if (!activeId) return;
    const index = items.findIndex((item) => item.id === activeId);
    if (index < 0) return;
    items.slice(index + 1, index + 3).forEach((item) => {
      if (!item.mediaSrc) void loadMediaUrl(item);
    });
  }, [activeId, items, loadMediaUrl]);

  useEffect(() => {
    let mounted = true;
    if (!user?.id) return;
    void Promise.all([
      supabase.rpc("get_my_liked_user_media_posts"),
      (supabase as any).from("user_media_post_saves").select("post_id").eq("user_id", user.id),
      supabase.rpc("get_my_reposted_user_media_posts"),
      (supabase as any).rpc("get_discoverable_profiles", { p_query: null, p_limit: 60 }),
    ]).then(([likes, saves, reposts, profiles]) => {
      if (!mounted) return;
      if (!likes.error) setLiked((likes.data ?? []) as string[]);
      if (!saves.error) setSaved((saves.data ?? []).map((row: { post_id: string }) => row.post_id));
      if (!reposts.error) setReposted((reposts.data ?? []) as string[]);
      if (!profiles.error) {
        const next: typeof creatorProfiles = {};
        for (const profile of profiles.data ?? []) next[profile.id] = profile;
        setCreatorProfiles(next);
      }
    });
    return () => { mounted = false; };
  }, [user?.id]);

  const active = activeId ? itemsById.get(activeId) ?? null : null;
  const normalizedSearch = submittedSearch.trim().toLowerCase();
  const selectedCategory = categories.find((entry) => entry.label === category);
  const filteredItems = useMemo(() => items.filter((item) => {
    const text = (item.caption ?? "").toLowerCase();
    const creator = creatorProfiles[item.user_id ?? ""];
    const matchesSearch = matchesVideosSearch(normalizedSearch, [item.caption, creator?.display_name, creator?.handle]);
    const matchesCategory = !selectedCategory || selectedCategory.terms.length === 0 || selectedCategory.terms.some((term) => text.includes(term));
    return matchesSearch && matchesCategory;
  }), [items, normalizedSearch, selectedCategory, creatorProfiles]);

  const recommendations = useMemo(() => {
    if (!active) return [];
    const words = (active.caption ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3);
    return items.filter((item) => item.id !== active.id)
      .map((item) => {
        const caption = (item.caption ?? "").toLowerCase();
        const score = words.reduce((total, word) => total + (caption.includes(word) ? 1 : 0), 0) + Number(item.feed_score ?? 0);
        return { item, score };
      })
      .sort((a, b) => b.score - a.score || new Date(b.item.created_at).getTime() - new Date(a.item.created_at).getTime())
      .slice(0, 12)
      .map(({ item }) => item);
  }, [active, items]);

  const currentSearch = { post: requestedPostId, category: requestedCategory, view: requestedView, libraryFilter: requestedLibraryFilter, returnTo };
  const sectionItems = useMemo(() => {
    if (videoSection === "subscriptions") return filteredItems.filter((item) => item.user_id && followedCreatorIds.includes(item.user_id));
    if (videoSection === "history") return videoHistory.map((entry) => itemsById.get(entry.postId)).filter((item): item is NonNullable<typeof item> => Boolean(item));
    if (videoSection === "watchLater") return filteredItems.filter((item) => saved.includes(item.id));
    if (videoSection === "liked") return filteredItems.filter((item) => liked.includes(item.id));
    if (videoSection === "playlists" && activePlaylistId) {
      const playlist = videoPlaylists.find((entry) => entry.id === activePlaylistId);
      return (playlist?.postIds ?? []).map((id) => itemsById.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item));
    }
    return filteredItems;
  }, [videoSection, filteredItems, followedCreatorIds, videoHistory, itemsById, saved, liked, activePlaylistId, videoPlaylists]);

  async function updateCategory(nextCategory: string) {
    setCategory(nextCategory);
    setEntertainmentMode(null);
    await navigate({ to: "/videos", search: mergeVideosSearch(currentSearch, { category: nextCategory, view: undefined }), replace: true });
  }

  async function updateEntertainmentMode(nextMode: "discovery" | "library" | null) {
    setEntertainmentMode(nextMode);
    await navigate({ to: "/videos", search: mergeVideosSearch(currentSearch, { view: nextMode ?? undefined }), replace: true });
  }

  async function openVideo(postId: string) {
    recordViewedVideo(postId);
    setPlayerTime(0);
    setPlayerDuration(0);
    setIsPlayerPlaying(false);
    setActiveId(postId);
    await navigate({ to: "/videos", search: mergeVideosSearch(currentSearch, { post: postId }), replace: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function handleBackFromVideo() {
    if (returnTo) {
      setActiveId(null);
      goBackOrFallback(
        () => router.history.back(),
        () => { void navigate({ to: returnTo as any }); },
        window.history.state,
      );
      return;
    }
    void backToVideos();
  }

  async function backToVideos() {
    setActiveId(null);
    await navigate({ to: "/videos", search: mergeVideosSearch(currentSearch, { post: undefined }), replace: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function trackVideoWatch(postId: string, video: HTMLVideoElement) {
    if (!user?.id) return;
    if (video.currentTime >= 3 && !qualifiedViewsRef.current.has(postId)) {
      qualifiedViewsRef.current.add(postId);
      void recordUserMediaPostView(postId, "videos");
    }
    const state = watchProgressRef.current.get(postId) ?? {
      lastPingSecond: Math.floor(video.currentTime),
      lastPlaybackSecond: video.currentTime,
      completionRecorded: false,
    };
    const currentSecond = Math.floor(video.currentTime);
    if (state.lastPlaybackSecond > 5 && currentSecond < 1) {
      void (supabase as any).rpc("record_nexora_post_watch", {
        p_post_id: postId, p_watch_seconds: 0, p_replay_count: 1, p_completed: false,
      });
      state.lastPingSecond = 0;
    }
    const watchDelta = currentSecond - state.lastPingSecond;
    if (watchDelta >= 10 && watchDelta <= 15) {
      state.lastPingSecond = currentSecond;
      void (supabase as any).rpc("record_nexora_post_watch", {
        p_post_id: postId, p_watch_seconds: watchDelta, p_replay_count: 0, p_completed: false,
      });
    } else if (watchDelta > 15) {
      state.lastPingSecond = currentSecond;
    }
    if (!state.completionRecorded && video.duration > 0 && video.currentTime >= video.duration * 0.9) {
      state.completionRecorded = true;
      void (supabase as any).rpc("record_nexora_post_watch", {
        p_post_id: postId, p_watch_seconds: 0, p_replay_count: 0, p_completed: true,
      });
      void (supabase as any).rpc("record_nexora_post_completion", { p_post_id: postId });
    }
    state.lastPlaybackSecond = video.currentTime;
    watchProgressRef.current.set(postId, state);
  }

  async function toggleLike(postId: string) {
    if (!user) return toast.error("Sign in to like videos.");
    const wasLiked = liked.includes(postId);
    const previousCount = Number(likeCounts[postId] ?? itemsById.get(postId)?.like_count ?? 0);
    setLiked((current) => wasLiked ? current.filter((id) => id !== postId) : [...current, postId]);
    setLikeCounts((current) => ({ ...current, [postId]: Math.max(0, previousCount + (wasLiked ? -1 : 1)) }));
    const { data, error: likeError } = await (supabase as any).rpc(
      wasLiked ? "unlike_user_media_post" : "like_user_media_post",
      { target_post_id: postId },
    );
    if (likeError) {
      setLiked((current) => wasLiked ? [...current, postId] : current.filter((id) => id !== postId));
      setLikeCounts((current) => ({ ...current, [postId]: previousCount }));
      return toast.error("Could not update your like.");
    }
    if (typeof data === "number") setLikeCounts((current) => ({ ...current, [postId]: data }));
  }
  async function toggleSave(postId: string) {
    if (!user) return toast.error("Sign in to save videos.");
    const wasSaved = saved.includes(postId);
    const result = wasSaved
      ? await (supabase as any).from("user_media_post_saves").delete().eq("post_id", postId).eq("user_id", user.id)
      : await (supabase as any).from("user_media_post_saves").insert({ post_id: postId, user_id: user.id });
    if (result.error) return toast.error("Could not update saved videos.");
    setSaved((current) => wasSaved ? current.filter((id) => id !== postId) : [...current, postId]);
  }
  async function repostVideo(postId: string) {
    if (!user) return toast.error("Sign in to repost.");
    const wasReposted = reposted.includes(postId);
    const previousCount = Number(repostCounts[postId] ?? itemsById.get(postId)?.repost_count ?? 0);
    setReposted((current) => wasReposted
      ? current.filter((id) => id !== postId)
      : [...current, postId]);
    setRepostCounts((current) => ({ ...current, [postId]: Math.max(0, previousCount + (wasReposted ? -1 : 1)) }));
    const { data: updatedCount, error: repostError } = await (supabase as any).rpc(
      wasReposted ? "unrepost_user_media_post" : "repost_user_media_post",
      { target_post_id: postId },
    );
    if (repostError) {
      setReposted((current) => wasReposted
        ? [...current, postId]
        : current.filter((id) => id !== postId));
      setRepostCounts((current) => ({ ...current, [postId]: previousCount }));
      return toast.error("Could not update your repost.");
    }
    if (typeof updatedCount === "number") {
      setRepostCounts((current) => ({ ...current, [postId]: updatedCount }));
    }
    toast.success(wasReposted ? "Repost removed." : "Reposted to your profile.");
  }
  async function togglePictureInPicture() {
    const video = watchVideoRef.current;
    if (!video) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
      return;
    }
    if (!document.pictureInPictureEnabled || !video.requestPictureInPicture) {
      toast.error("Picture-in-Picture is not supported by this browser.");
      return;
    }
    try {
      await video.requestPictureInPicture();
    } catch {
      toast.error("Could not open Picture-in-Picture.");
    }
  }

  async function shareVideo() {
    if (!active) return;
    const url = `${window.location.origin}/videos?post=${active.id}`;
    try {
      if (navigator.share) await navigator.share({ title: "NEXORA Video", text: active.caption || "Watch this video", url });
      else { await navigator.clipboard.writeText(url); toast.success("Video link copied."); }
      if (user) {
        const previousCount = Number(shareCounts[active.id] ?? active.share_count ?? 0);
        setShareCounts((current) => ({ ...current, [active.id]: previousCount + 1 }));
        const { data, error: shareError } = await (supabase as any).rpc(
          "increment_user_media_post_shares", { target_post_id: active.id },
        );
        if (shareError) {
          setShareCounts((current) => ({ ...current, [active.id]: previousCount }));
          toast.error("Shared, but the share count could not be updated.");
        } else if (typeof data === "number") setShareCounts((current) => ({ ...current, [active.id]: data }));
      }
    } catch (shareError) { if ((shareError as Error).name !== "AbortError") toast.error("Could not share video."); }
  }
  if (activeId && !active && loading) return <div role="status" className="mx-auto max-w-5xl py-12 text-sm text-muted-foreground">Loading requested video…</div>;
  if (activeId && !active) return <div className="mx-auto max-w-5xl py-12"><button onClick={handleBackFromVideo} className="mb-5 inline-flex items-center gap-2 text-sm font-medium"><ArrowLeft className="h-4 w-4" /> Back to Videos</button><p className="text-sm text-muted-foreground">This video is unavailable or you do not have permission to view it.</p></div>;

  if (active) return (
    <main className="fixed inset-0 z-[60] h-[100dvh] w-full overflow-y-auto bg-background p-0 text-foreground shadow-none">
      <AutoCommuteDownloader userId={user?.id} likedIds={liked} items={items} triggerId={playingVideoId} contentType="video" loadMediaUrl={loadMediaUrl} />
      <header className="absolute inset-x-0 top-0 z-50 flex h-14 items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-black/25 px-3 py-2.5 backdrop-blur-sm">
        <button onClick={handleBackFromVideo} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-sm font-semibold text-slate-200 hover:border-cyan-400/50"><ArrowLeft className="h-4 w-4" /> Videos</button>
        <Link to="/videos" className="text-xs font-black tracking-[0.18em] text-white sm:text-sm">NEXORA <span className="bg-gradient-to-r from-cyan-300 to-fuchsia-400 bg-clip-text text-transparent">VIDEOS</span></Link>
        <span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[10px] font-bold text-emerald-300 sm:inline-flex"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> NOW PLAYING</span>
      </header>
      <div className={`grid gap-4 px-0 pb-6 pt-14 sm:px-3 ${theaterMode ? "grid-cols-1" : "xl:grid-cols-[minmax(0,1fr)_336px]"}`}>
        <section className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-none border-0 bg-[#05060c] shadow-none sm:rounded-[18px] sm:border sm:border-white/10 sm:shadow-[0_18px_55px_rgba(0,0,0,0.48)]">
            <div className="relative h-[min(68dvh,760px)] min-h-[300px] bg-black sm:h-[min(74dvh,820px)]" tabIndex={0} onKeyDown={handlePlayerKeyDown} aria-label="Video player. Keyboard shortcuts: Space or K play and pause, J and L seek, M mute, F fullscreen.">
              <span aria-hidden="true" className="pointer-events-none absolute left-2 top-2 z-10 h-4 w-4 border-l-2 border-t-2 border-cyan-300/70" />
              <span aria-hidden="true" className="pointer-events-none absolute right-2 top-2 z-10 h-4 w-4 border-r-2 border-t-2 border-cyan-300/70" />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 z-10 h-4 w-4 border-b-2 border-l-2 border-cyan-300/70" />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-2 z-10 h-4 w-4 border-b-2 border-r-2 border-cyan-300/70" />
              {active.mediaSrc && (
                <NexoraVideoPlayer
                  ref={watchVideoRef}
                  playbackRate={playbackRate}
                  key={active.id + active.mediaSrc}
                  videoUrl={active.mediaSrc}
                  posterUrl={active.thumbnailSrc}
                  isActive
                  autoPlay
                  defaultMuted
                  muted={playerMuted}
                  controls={false}
                  showMuteButton={false}
                  preload="metadata"
                  onPlaybackError={(failedUrl) => { if (playbackSessionRef.current.isCurrent(active.id)) void refreshItemUrl(active, "media", failedUrl); }}
                  onPlay={(event) => {
                    if (!playbackSessionRef.current.isCurrent(active.id)) return;
                    setIsPlayerPlaying(true);
                    setPlayingVideoId(active.id);
                    recordViewedVideo(active.id);
                    if (user?.id) void recordUserMediaPostImpression(active.id, "videos");
                    const state = watchProgressRef.current.get(active.id) ?? {
                      lastPingSecond: Math.floor(event.currentTarget.currentTime),
                      lastPlaybackSecond: event.currentTarget.currentTime,
                      completionRecorded: false,
                    };
                    state.lastPingSecond = Math.floor(event.currentTarget.currentTime);
                    watchProgressRef.current.set(active.id, state);
                  }}
                  onTimeUpdate={(event) => {
                    if (playbackSessionRef.current.isCurrent(active.id)) {
                      setPlayerTime(event.currentTarget.currentTime);
                      if (Number.isFinite(event.currentTarget.duration)) setPlayerDuration(event.currentTarget.duration);
                      trackVideoWatch(active.id, event.currentTarget);
                    }
                  }}
                  onLoadedMetadata={(event) => setPlayerDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
                  onPause={() => setIsPlayerPlaying(false)}
                  onEnded={() => {
                    setIsPlayerPlaying(false);
                    if (playbackSessionRef.current.isCurrent(active.id) && autoPlayNext && recommendations.length) void openVideo(recommendations[0].id);
                  }}
                  onWatchMore={recommendations.length ? () => void openVideo(recommendations[0].id) : undefined}
                  className="h-full w-full object-contain"
                />
              )}
            </div>
            <div className="flex flex-col gap-2 border-t border-white/[0.08] bg-[rgba(9,11,22,0.96)] px-3 py-3">
              <input
                aria-label="Seek video"
                type="range"
                min={0}
                max={playerDuration || 0}
                step={0.1}
                value={Math.min(playerTime, playerDuration || 0)}
                disabled={!playerDuration}
                onChange={(event) => {
                  const nextTime = Number(event.target.value);
                  if (watchVideoRef.current) watchVideoRef.current.currentTime = nextTime;
                  setPlayerTime(nextTime);
                }}
                className="h-1.5 w-full cursor-pointer accent-cyan-400 disabled:cursor-not-allowed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => {
                    const video = watchVideoRef.current;
                    if (!video) return;
                    if (video.paused) void video.play(); else video.pause();
                  }} aria-label={isPlayerPlaying ? "Pause video" : "Play video"} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-white hover:border-cyan-400/60">
                    {isPlayerPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                  </button>
                  <button type="button" onClick={() => {
                    const nextMuted = !playerMuted;
                    setPlayerMuted(nextMuted);
                    if (watchVideoRef.current) watchVideoRef.current.muted = nextMuted;
                  }} aria-label={playerMuted ? "Unmute video" : "Mute video"} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-slate-200 hover:border-cyan-400/60">
                    {playerMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <span className="text-[11px] tabular-nums text-slate-400">{formatVideoTime(playerTime)} / {formatVideoTime(playerDuration)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300">Speed
                    <select aria-label="Playback speed" value={playbackRate} onChange={(event) => setPlaybackRate(Number(event.target.value))} className="bg-transparent text-[10px] font-bold text-cyan-300 outline-none">
                      {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => <option key={rate} value={rate} className="bg-slate-900">{rate === 1 ? "1×" : `${rate}×`}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => void togglePictureInPicture()} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 hover:border-cyan-400/60" aria-label="Picture in Picture"><PictureInPicture2 className="h-4 w-4" /></button>
                  <button type="button" onClick={() => setTheaterMode((enabled) => !enabled)} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 hover:border-cyan-400/60" aria-label={theaterMode ? "Exit theater mode" : "Enter theater mode"}>{theaterMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
                </div>
              </div>
            </div>
          </div>
          <div className="space-y-3 rounded-[18px] border border-white/[0.08] bg-[rgba(14,17,34,0.72)] p-3 backdrop-blur-xl sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <h1 className="min-w-0 text-base font-extrabold leading-snug text-white md:text-xl">{active.caption || "NEXORA Video"}</h1>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <VideoCreatorFollow ownerId={active.user_id} profile={creatorProfiles[active.user_id ?? ""]} isSelf={user?.id === active.user_id} />
                {user?.id && active.user_id === user.id && <Link to="/dashboard" search={{ postId: active.id }} className="inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold text-primary"><BarChart3 className="h-3.5 w-3.5" /> Insights</Link>}
              </div>
              <p className="flex items-center gap-1 text-xs text-muted-foreground"><Eye className="h-3.5 w-3.5" /> {Number(active.view_count ?? 0).toLocaleString()} views · <time dateTime={active.created_at} title={formatExactDateTime(active.created_at)}>{formatRelativeTime(active.created_at)}</time></p>
            </div>
            <div data-testid="nexora-creator-dock" aria-label="Video interactions" className="flex w-full min-w-0 items-center gap-1 overflow-x-auto rounded-[15px] border border-[rgba(148,175,255,0.22)] bg-[rgba(15,20,40,0.94)] px-1.5 py-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <VideoDockAction label="Resonate" count={Number(likeCounts[active.id] ?? active.like_count ?? 0)} active={liked.includes(active.id)} tone="like" onClick={() => void toggleLike(active.id)}><Heart className={`h-[17px] w-[17px] ${liked.includes(active.id) ? "fill-current" : ""}`} /></VideoDockAction>
              <VideoDockAction label="Echo" count={Number(commentCounts[active.id] ?? active.comment_count ?? 0)} tone="cyan" onClick={() => setCommentsOpen((open) => !open)}><MessageCircle className="h-[17px] w-[17px]" /></VideoDockAction>
              <VideoDockAction label="Amplify" count={Number(repostCounts[active.id] ?? active.repost_count ?? 0)} active={reposted.includes(active.id)} tone="cyan" onClick={() => void repostVideo(active.id)}><Repeat2 className="h-[17px] w-[17px]" /></VideoDockAction>
              <VideoDockAction label="Beam" count={Number(shareCounts[active.id] ?? active.share_count ?? 0)} tone="violet" onClick={() => void shareVideo()}><Share2 className="h-[17px] w-[17px]" /></VideoDockAction>
              <VideoDockAction label="Scan" count={Number(active.view_count ?? 0)} tone="muted" onClick={() => toast.message(Number(active.view_count ?? 0).toLocaleString() + " views")}><Eye className="h-[17px] w-[17px]" /></VideoDockAction>
              <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-white/15" />
              <button type="button" onClick={() => void toggleSave(active.id)} aria-pressed={saved.includes(active.id)} aria-label={saved.includes(active.id) ? "Remove from Vault" : "Save to Vault"} title="Vault" className={`grid h-9 w-9 shrink-0 place-items-center rounded-[11px] transition hover:bg-amber-400/10 hover:text-amber-300 ${saved.includes(active.id) ? "bg-amber-400/15 text-amber-300" : "text-slate-200"}`}><Bookmark className={`h-[17px] w-[17px] ${saved.includes(active.id) ? "fill-current" : ""}`} /></button>
              <button type="button" onClick={() => setTheaterMode((value) => !value)} aria-label={theaterMode ? "Exit expanded video" : "Expand video"} title="Expand" className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-slate-200 transition hover:bg-cyan-400/10 hover:text-cyan-200"><Maximize2 className="h-[17px] w-[17px]" /></button>
              <button type="button" onClick={() => void togglePictureInPicture()} aria-label="Open Lens Tray" title="Lens Tray" className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-slate-200 transition hover:bg-white/10"><MoreHorizontal className="h-[19px] w-[19px]" /></button>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setAutoPlayNext((enabled) => !enabled)} aria-pressed={autoPlayNext} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold ${autoPlayNext ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}><ListVideo className="h-3.5 w-3.5" /> Auto-play next {autoPlayNext ? "On" : "Off"}</button>
            </div>
            <MediaComments postId={active.id} open={commentsOpen} onClose={() => setCommentsOpen(false)} onCountChange={(count) => setCommentCounts((current) => ({ ...current, [active.id]: count }))} />
            <div className="rounded-xl bg-muted/60 p-3 text-sm">
              <p className="font-semibold">{Number(active.view_count ?? 0).toLocaleString()} views</p>
              <p className="mt-1 whitespace-pre-wrap">{active.caption || "No description added."}</p>
              <p className="mt-2 text-xs text-muted-foreground" title={formatExactDateTime(active.created_at)}>Posted {formatRelativeTime(active.created_at)}</p>
            </div>
          </div>
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold"><ListVideo className="h-5 w-5" /> Related videos</h2>
            <div className="space-y-3">
              {recommendations.map((item) => <VideoRecommendation key={item.id} item={item} onOpen={() => void openVideo(item.id)} profile={creatorProfiles[item.user_id ?? ""]} />)}
              {!recommendations.length && <p className="text-sm text-muted-foreground">More videos will appear here as creators upload them.</p>}
            </div>
          </section>
        </section>
        <aside className={`hidden space-y-3 rounded-[18px] border border-white/[0.08] bg-[rgba(14,17,34,0.72)] p-3 backdrop-blur-xl ${theaterMode ? "" : "xl:block"}`}>
          <div className="flex items-center justify-between gap-2"><h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">Up next</h2><span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 text-[9px] font-bold text-cyan-300">{recommendations.length} videos</span></div>
          {recommendations.slice(0, 5).map((item) => <VideoRecommendation key={item.id} item={item} onOpen={() => void openVideo(item.id)} compact profile={creatorProfiles[item.user_id ?? ""]} />)}
        </aside>
      </div>
    </main>
  );

  return (
    <main className="mx-auto max-w-[1600px] space-y-5">
      <div className={`grid gap-5 ${sidebarCollapsed ? "lg:grid-cols-[76px_minmax(0,1fr)]" : "lg:grid-cols-[220px_minmax(0,1fr)]"}`}>
        <aside aria-label="Video library navigation" className={`hidden lg:block ${sidebarCollapsed ? "w-16" : "w-full"}`}>
          <div data-theme-surface className="sticky top-20 space-y-2 rounded-2xl border p-2">
            <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} className="flex h-10 w-full items-center justify-center rounded-xl hover:bg-muted" aria-label={sidebarCollapsed ? "Expand video sidebar" : "Collapse video sidebar"}>{sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}</button>
            {([
              ["home", "Home", House], ["subscriptions", "Subscriptions", UsersRound],
              ["history", "History", Clock3], ["playlists", "Playlists", List],
              ["watchLater", "Watch later", Clock3], ["liked", "Liked videos", ThumbsUp],
            ] as const).map(([id, label, Icon]) => <button key={id} type="button" onClick={() => { setVideoSection(id); setActivePlaylistId(null); }} aria-current={videoSection === id ? "page" : undefined} title={sidebarCollapsed ? label : undefined} className={`flex w-full items-center ${sidebarCollapsed ? "justify-center" : "gap-3 px-3"} rounded-xl py-3 text-sm font-medium transition ${videoSection === id ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}><Icon className="h-4 w-4 shrink-0" />{!sidebarCollapsed && <span>{label}</span>}</button>)}
          </div>
        </aside>
        <div className="min-w-0 space-y-5">
      <div className="no-scrollbar flex gap-2 overflow-x-auto lg:hidden" aria-label="Video library navigation">
        {(["home", "subscriptions", "history", "playlists", "watchLater", "liked"] as const).map((id) => <button key={id} type="button" onClick={() => { setVideoSection(id); setActivePlaylistId(null); }} aria-pressed={videoSection === id} className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold ${videoSection === id ? "bg-foreground text-background" : "bg-muted"}`}>{({home:"Home",subscriptions:"Subscriptions",history:"History",playlists:"Playlists",watchLater:"Watch later",liked:"Liked videos"})[id]}</button>)}
      </div>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground"><Play className="h-5 w-5 fill-current" /></span><div><h1 className="text-xl font-black tracking-tight">NEXORA Videos</h1><p className="text-xs text-muted-foreground">Watch what moves you</p></div></div>
        <form className="flex w-full max-w-xl items-center gap-2" role="search" onSubmit={(event) => { event.preventDefault(); setSubmittedSearch(searchText.trim()); }}>
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border bg-muted/40 px-4 py-2.5"><Search className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="sr-only">Search videos and creators</span><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search videos and creators" aria-label="Search videos and creators" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />{searchText && <button type="button" onClick={() => { setSearchText(""); setSubmittedSearch(""); }} aria-label="Clear video search" className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"><span aria-hidden="true">×</span></button>}</label>
          <button type="submit" aria-label="Search videos" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-muted hover:bg-muted/80"><Search className="h-4 w-4" /></button>
        </form>
      </header>
      {videoSection === "home" && <nav aria-label="Video categories" className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {categories.map(({ label, icon: Icon }) => <button key={label} type="button" onClick={() => { void updateCategory(label); }} aria-pressed={category === label} className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition ${category === label ? "bg-foreground text-background" : "bg-muted hover:bg-muted/80"}`}><Icon className="h-4 w-4" />{label}</button>)}
        <Link to="/live" className="inline-flex shrink-0 items-center gap-2 rounded-full bg-muted px-4 py-2.5 text-sm font-semibold hover:bg-muted/80"><Radio className="h-4 w-4 text-red-500" /> Live</Link>
      </nav>}
      {videoSection === "playlists" && <section data-theme-surface className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="font-bold">Your playlists</h2><p className="text-xs text-muted-foreground">Create collections of videos on this device.</p></div>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setVideoPlaylists((current) => createVideoPlaylist(current, playlistName)); setPlaylistName(""); }}>
          <input value={playlistName} onChange={(event) => setPlaylistName(event.target.value)} maxLength={60} placeholder="Playlist name" aria-label="New playlist name" className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-sm" />
          <button type="submit" disabled={!playlistName.trim()} className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"><Plus className="h-4 w-4" /> Create</button>
        </form>
        <div className="flex flex-wrap gap-2">{videoPlaylists.map((playlist) => <button key={playlist.id} type="button" onClick={() => setActivePlaylistId(playlist.id)} aria-pressed={activePlaylistId === playlist.id} className={`rounded-full px-3 py-2 text-xs font-semibold ${activePlaylistId === playlist.id ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{playlist.name} · {playlist.postIds.length}</button>)}</div>
        {activePlaylistId && <button type="button" onClick={() => setActivePlaylistId(null)} className="text-xs text-primary">Back to all playlists</button>}
        {activePlaylistId && <p className="text-xs text-muted-foreground">Open videos below and use “Add to playlist” to build this collection.</p>}
      </section>}
      {entertainmentMode === "discovery" ? <EntertainmentDiscovery /> : entertainmentMode === "library" ? <FreeEntertainmentLibrary initialCategory={requestedLibraryFilter} returnTo={libraryReturnTo} /> : category === "Comedy" ? <div className="space-y-6"><ComedyHub /><ComedyVideoStream limit={24} title="Latest official comedian uploads" /></div> : category === "Education" ? <EducationDiscovery variant="full" /> : category === "News" ? <WorldNewsPanel variant="full" /> : <>
      {category === "Movies" && <div className="space-y-5"><section aria-label="Entertainment sections" className="grid gap-3 sm:grid-cols-3">
        <button type="button" onClick={() => { void updateCategory("Series & Shows"); }} className="group rounded-2xl border bg-card p-4 text-left transition hover:border-primary hover:bg-primary/5" aria-label="Browse series and shows uploaded by NEXORA users">
          <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-violet-500/15 text-violet-500"><UsersRound className="h-6 w-6" /></span>
          <span className="block text-sm font-bold">Series & Shows</span>
          <span className="mt-1 block text-xs text-muted-foreground">Uploaded by NEXORA users</span>
        </button>
        <button type="button" onClick={() => { void updateEntertainmentMode("discovery"); }} className="group rounded-2xl border bg-card p-4 text-left transition hover:border-primary hover:bg-primary/5" aria-label="Discover movies, series and shows">
          <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-sky-500/15 text-sky-500"><Sparkles className="h-6 w-6" /></span>
          <span className="block text-sm font-bold">Movies, Series & Shows</span>
          <span className="mt-1 block text-xs text-muted-foreground">Watch something new</span>
        </button>
        <button type="button" onClick={() => { void updateEntertainmentMode("library"); }} className="group rounded-2xl border bg-card p-4 text-left transition hover:border-primary hover:bg-primary/5" aria-label="Browse full movies and episodes with checked rights">
          <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-emerald-500/15 text-emerald-500"><ShieldCheck className="h-6 w-6" /></span>
          <span className="block text-sm font-bold">Full Movies & Episodes</span>
          <span className="mt-1 block text-xs text-muted-foreground">Free to watch · rights checked</span>
        </button>
      </section><FreeEntertainmentLibrary initialCategory={requestedLibraryFilter === "All" ? "Movies" : requestedLibraryFilter ?? "Movies"} returnTo={libraryReturnTo} /><EntertainmentDiscovery /></div>}
      {category === "Sports" && <MultiSportHub />}
      {category === "Series & Shows" && <div className="space-y-5"><FreeEntertainmentLibrary initialCategory={requestedLibraryFilter === "All" ? "Episodes" : requestedLibraryFilter ?? "Episodes"} returnTo={libraryReturnTo} /><EntertainmentDiscovery /></div>}
      {category === "Technology" && <TechnologyHub />}
      <SponsoredBoostFeed />
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{videoSection === "home" ? (submittedSearch ? `Search results for “${submittedSearch}”` : category === "Home" ? "Recommended videos" : category) : ({subscriptions:"Subscriptions",history:"Watch history",playlists:videoPlaylists.find((entry) => entry.id === activePlaylistId)?.name ?? "Your playlists",watchLater:"Watch later",liked:"Liked videos"})[videoSection]}</h2><span className="text-xs text-muted-foreground">{sectionItems.length} videos</span></div>
      {loading && <p role="status" className="rounded-xl border p-3 text-sm text-muted-foreground">Loading NEXORA creator videos…</p>}
      {error && <p role="alert" className="rounded-xl border p-3 text-sm text-destructive">{error}</p>}
      {sectionItems.length ? <div className="grid gap-x-4 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sectionItems.map((item) => <article key={item.id} className="group min-w-0">
          <button type="button" onClick={() => void openVideo(item.id)} className="block w-full min-w-0 text-left">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
            {item.thumbnailSrc ? <NexoraMediaThumbnail src={item.thumbnailSrc} cacheKey={`media-poster:${item.thumbnailSrc.split("?")[0]}`} alt="Video poster" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]" /> : <div className="grid h-full place-items-center gap-2 text-white/70"><Play className="h-8 w-8" /><span className="text-[10px]">Video</span></div>}
            <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">{item.duration_seconds ? `${Math.floor(item.duration_seconds / 60)}:${String(item.duration_seconds % 60).padStart(2, "0")}` : "VIDEO"}</span>
            <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/20 group-hover:opacity-100"><Play className="h-12 w-12 fill-white text-white drop-shadow" /></span>
          </div>
          <div className="mt-3 flex gap-3">
            <CreatorAvatar profile={creatorProfiles[item.user_id ?? ""]} userId={item.user_id ?? undefined} />
            <div className="min-w-0 flex-1"><h3 className="line-clamp-2 text-sm font-semibold leading-5">{item.caption || "NEXORA Video"}</h3><p className="mt-1 truncate text-xs text-muted-foreground">{creatorProfiles[item.user_id ?? ""]?.display_name || creatorProfiles[item.user_id ?? ""]?.handle || "NEXORA Creator"}</p><p className="mt-1 text-xs text-muted-foreground">{Number(item.view_count ?? 0).toLocaleString()} views · {formatRelativeTime(item.created_at)}</p></div>
          </div>
          </button>
          {videoPlaylists.length > 0 && <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">Add to playlist
            <select aria-label={`Add ${item.caption || "video"} to playlist`} defaultValue="" onChange={(event) => { if (event.target.value) setVideoPlaylists((current) => addVideoToPlaylist(current, event.target.value, item.id)); event.target.value = ""; }} className="min-w-0 rounded-lg border bg-background px-2 py-1 text-xs">
              <option value="">Choose…</option>{videoPlaylists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
            </select>
          </label>}
        </article>)}
      </div> : videoSection === "subscriptions" && !user ? <div className="rounded-xl border p-6 text-center text-sm text-muted-foreground">Sign in to see videos from creators you follow.</div> : videoSection === "subscriptions" ? <div className="rounded-xl border p-6 text-center text-sm text-muted-foreground">Videos from creators you follow will appear here.</div> : category === "Home" && !submittedSearch && videoSection === "home" ? <div className="rounded-2xl border border-dashed p-5 text-center sm:p-7"><Video className="mx-auto mb-2 h-8 w-8 text-muted-foreground" /><h3 className="text-sm font-bold">No creator-uploaded videos yet</h3><p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">Videos uploaded by NEXORA creators will appear here. You can still explore movies, episodes, comedy and other video categories above.</p><Link to="/create" className="mt-3 inline-flex rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Upload a Video</Link></div> : !loading && <div className="rounded-2xl border py-10 text-center"><Search className="mx-auto mb-3 h-8 w-8 text-muted-foreground" /><h3 className="font-semibold">No videos found</h3><p className="mt-1 text-sm text-muted-foreground">Try another search or choose Home to browse all videos.</p><button onClick={() => { setSearchText(""); setSubmittedSearch(""); void updateCategory("Home"); }} className="mt-4 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Show all videos</button></div>}
      {category === "Home" && videoSection === "home" && <ComedyVideoStream limit={8} title="Latest comedian videos" />}
      </>}
        </div>
      </div>
    </main>
  );
}

function formatVideoTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const remainder = whole % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}` : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function CreatorAvatar({ profile, userId }: { profile?: { display_name: string | null; handle: string; avatar_url: string | null }; userId?: string }) {
  const label = profile?.display_name || profile?.handle || "NEXORA Creator";
  return <Avatar name={label} src={profile?.avatar_url} size={40} storyUserId={userId} />;
}

function VideoRecommendation({ item, onOpen, profile, compact = false }: { item: { id: string; caption: string | null; thumbnailSrc?: string; mediaSrc?: string; duration_seconds: number | null; view_count: number | null; created_at: string }; onOpen: () => void; profile?: { display_name: string | null; handle: string; avatar_url: string | null }; compact?: boolean }) {
  return <button type="button" onClick={onOpen} className={`flex w-full min-w-0 gap-3 rounded-xl text-left transition hover:bg-muted/50 ${compact ? "p-1" : "p-2"}`}>
    <div className={`relative shrink-0 overflow-hidden rounded-lg bg-black ${compact ? "w-40" : "w-[42%] max-w-64"} aspect-video`}>{item.thumbnailSrc ? <NexoraMediaThumbnail src={item.thumbnailSrc} cacheKey={`media-poster:${item.thumbnailSrc.split("?")[0]}`} alt="Video poster" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-white/60"><Play className="h-6 w-6" /></div>}<span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[10px] text-white">{item.duration_seconds ? `${Math.floor(item.duration_seconds / 60)}:${String(item.duration_seconds % 60).padStart(2, "0")}` : "VIDEO"}</span></div>
    <span className="min-w-0 flex-1"><span className="line-clamp-2 block text-sm font-semibold">{item.caption || "NEXORA Video"}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{profile?.display_name || profile?.handle || "NEXORA Creator"}</span><span className="mt-1 block text-xs text-muted-foreground">{Number(item.view_count ?? 0).toLocaleString()} views · {formatRelativeTime(item.created_at)}</span></span>
  </button>;
}

function VideoCreatorFollow({ ownerId, profile, isSelf }: { ownerId: string | null; profile?: { display_name: string | null; handle: string; avatar_url: string | null; private_profile: boolean }; isSelf: boolean }) {
  const social = useSocialGraph(ownerId ?? undefined, { includeCounts: false });
  if (!ownerId) return null;
  const label = profile?.display_name || profile?.handle || "NEXORA Creator";
  return <div className="flex items-center gap-3">
    <Link to="/u/$userId" reloadDocument params={{ userId: ownerId }} className="flex min-w-0 items-center gap-2">
      <Avatar name={label} src={profile?.avatar_url} size={40} storyUserId={ownerId} />
      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{label}</span><span className="block text-xs text-muted-foreground">@{profile?.handle || "creator"}</span></span>
    </Link>
    {!isSelf && <button type="button" disabled={social.loading} onClick={() => void social.toggleFollow()} className="rounded-full bg-foreground px-4 py-2 text-xs font-semibold text-background">{social.isFollowing ? "Following" : social.isPending ? "Requested" : "Subscribe"}</button>}
  </div>;
}


type TechStory = {
  id: string;
  source_name: string;
  headline: string;
  summary: string;
  thumbnail_url: string | null;
  source_url: string;
  published_at: string;
};
type TechVideo = {
  id: string;
  provider_id: string;
  match_label: string;
  source_name: string;
  thumbnail_url: string | null;
  published_at: string;
};

function TechnologyHub() {
  const [stories, setStories] = useState<TechStory[]>([]);
  const [videos, setVideos] = useState<TechVideo[]>([]);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [activeTechSection, setActiveTechSection] = useState<"updates" | "videos">("updates");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const [storyResult, videoResult] = await Promise.allSettled([
        (supabase as any).from("football_announcements")
          .select("id,source_name,headline,summary,thumbnail_url,source_url,published_at")
          .eq("provider", "tech-rss").eq("is_published", true)
          .order("published_at", { ascending: false }).limit(40),
        (supabase as any).from("football_highlights")
          .select("id,provider_id,match_label,source_name,thumbnail_url,published_at")
          .eq("provider", "youtube-tech").eq("is_published", true)
          .order("published_at", { ascending: false }).limit(30),
      ]);
      if (!mounted) return;
      const storiesFailed = storyResult.status === "rejected" || (storyResult.status === "fulfilled" && Boolean(storyResult.value.error));
      const videosFailed = videoResult.status === "rejected" || (videoResult.status === "fulfilled" && Boolean(videoResult.value.error));
      if (storyResult.status === "fulfilled" && !storyResult.value.error) setStories((storyResult.value.data ?? []) as TechStory[]);
      if (videoResult.status === "fulfilled" && !videoResult.value.error) setVideos((videoResult.value.data ?? []) as TechVideo[]);
      setLoadError(getOptionalTechnologyFeedError(storiesFailed, videosFailed));
      setLoading(false);
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30 * 60_000);
    const onVisibility = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <section aria-label="Technology" className="min-w-0 space-y-5">
      <header className="overflow-hidden rounded-2xl border bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-4 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-cyan-300">NEXORA · TECHNOLOGY</p>
            <h2 className="text-2xl font-black tracking-tight sm:text-3xl">Ideas shaping tomorrow.</h2>
            <p className="max-w-xl text-sm text-slate-300">Discover breakthroughs, creator insights, AI research and the tools building what comes next.</p>
          </div>
          <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-slate-200">Free feeds · refreshed every 30 min</span>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3" aria-label="Technology sections">
        <button type="button" onClick={() => setActiveTechSection("videos")} aria-pressed={activeTechSection === "videos"}
          className={`group flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition sm:p-4 ${activeTechSection === "videos" ? "border-primary bg-primary/10 ring-1 ring-primary/30" : "bg-card hover:bg-muted/60"}`}>
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${activeTechSection === "videos" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}><Clapperboard className="h-5 w-5" /></span>
          <span className="min-w-0"><span className="block text-xs font-bold leading-tight sm:text-sm">Tech & Creator Videos</span><span className="mt-1 block text-[11px] text-muted-foreground">{videos.length ? `${videos.length} videos` : "Creator watchlist"}</span></span>
        </button>
        <button type="button" onClick={() => setActiveTechSection("updates")} aria-pressed={activeTechSection === "updates"}
          className={`group flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition sm:p-4 ${activeTechSection === "updates" ? "border-primary bg-primary/10 ring-1 ring-primary/30" : "bg-card hover:bg-muted/60"}`}>
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${activeTechSection === "updates" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}><Cpu className="h-5 w-5" /></span>
          <span className="min-w-0"><span className="block text-xs font-bold leading-tight sm:text-sm">Technology</span><span className="mt-1 block text-[11px] text-muted-foreground">{stories.length ? `${stories.length} updates` : "AI · Startups · Engineering"}</span></span>
        </button>
      </div>

      {loadError && <p role="status" className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-muted-foreground">{loadError}</p>}

      {activeTechSection === "updates" ? (
        <section className="min-w-0 space-y-4" aria-label="Technology updates">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">The latest</p><h3 className="text-xl font-black tracking-tight">Technology Updates</h3><p className="text-xs text-muted-foreground">AI, startups, deep tech, engineering and product launches</p></div>
            <span className="text-[11px] text-muted-foreground">{stories.length} stories</span>
          </div>
          {loading && !stories.length && <p className="rounded-xl border p-4 text-sm text-muted-foreground">Loading technology updates…</p>}
          {stories.length ? <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {stories.slice(0, 18).map((story) => <TechnologyStoryCard key={story.id} story={story} />)}
          </div> : !loading && <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">New technology stories will appear here after the next feed sync.</p>}
        </section>
      ) : (
        <section className="min-w-0 space-y-4" aria-label="Tech and creator videos">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Watch & learn</p><h3 className="text-xl font-black tracking-tight">Tech & Creator Videos</h3><p className="text-xs text-muted-foreground">Latest public uploads from Fireship, Marques Brownlee and Two Minute Papers</p></div>
            <span className="text-[11px] text-muted-foreground">{videos.length} videos</span>
          </div>
          {videos.length ? <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((video) => <article key={video.id} className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="relative aspect-video bg-black">
                {playingVideoId === video.provider_id ? <iframe title={video.match_label} src={"https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.provider_id) + "?autoplay=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(window.location.origin)} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen className="h-full w-full" /> : <button type="button" onClick={() => setPlayingVideoId(video.provider_id)} aria-label={"Play " + video.match_label} className="group relative h-full w-full">
                  <NexoraMediaThumbnail src={video.thumbnail_url || "https://i.ytimg.com/vi/" + encodeURIComponent(video.provider_id) + "/hqdefault.jpg"} cacheKey={`media-poster:${video.provider_id}`} alt="Video poster" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                  <span className="absolute inset-0 grid place-items-center bg-black/20 transition group-hover:bg-black/35"><span className="grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg"><Play className="h-6 w-6 fill-current" /></span></span>
                </button>}
              </div>
              <div className="p-3"><h4 className="line-clamp-2 text-sm font-bold">{video.match_label}</h4><p className="mt-1 text-xs text-muted-foreground">{video.source_name} · {formatRelativeTime(video.published_at)}</p><a href={"https://www.youtube.com/watch?v=" + encodeURIComponent(video.provider_id)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex text-xs font-semibold text-primary">Watch on YouTube</a></div>
            </article>)}
          </div> : <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">{loading ? "Loading creator videos…" : "Creator videos will appear here after the next feed sync."}</p>}
        </section>
      )}
      <p className="text-[10px] text-muted-foreground">Articles remain on their publishers’ websites. YouTube videos load only after Play is tapped; Nexora does not download or re-host them.</p>
    </section>
  );
}

function TechnologyStoryCard({ story }: { story: TechStory }) {
  const [imageFailed, setImageFailed] = useState(false);
  const source = story.source_name.toLowerCase();
  const VisualIcon = source.includes("startup") || source.includes("product") ? BarChart3
    : source.includes("cloudflare") || source.includes("ars") ? Cpu
    : source.includes("openai") || source.includes("verge") ? Newspaper : GraduationCap;
  const accent = source.includes("startup") || source.includes("product") ? "from-orange-500/25 via-amber-500/10 to-transparent"
    : source.includes("cloudflare") ? "from-orange-500/25 via-rose-500/10 to-transparent"
    : source.includes("openai") || source.includes("verge") ? "from-violet-500/25 via-indigo-500/10 to-transparent"
    : "from-cyan-500/25 via-blue-500/10 to-transparent";

  return (
    <a href={story.source_url} target="_blank" rel="noopener noreferrer" className="group min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className={`relative aspect-[16/9] overflow-hidden bg-gradient-to-br ${accent}`}>
        {story.thumbnail_url && !imageFailed ? <NexoraMediaThumbnail src={story.thumbnail_url} cacheKey={`media-poster:${story.thumbnail_url.split("?")[0]}`} alt="Video story poster" loading="lazy" onError={() => setImageFailed(true)} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : (
          <div className="absolute inset-0 flex flex-col justify-between overflow-hidden p-4">
            <div className="flex items-center justify-between"><span className="rounded-full border border-white/20 bg-black/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-foreground/80">{story.source_name}</span><VisualIcon className="h-5 w-5 text-foreground/60" /></div>
            <div className="relative z-10 max-w-[90%]"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">NEXORA TECH BRIEF</p><p className="mt-1 line-clamp-2 text-base font-black leading-tight text-foreground sm:text-lg">{story.headline}</p></div>
            <VisualIcon className="absolute -bottom-7 -right-3 h-36 w-36 rotate-[-12deg] text-foreground/[0.07]" />
          </div>
        )}
        <span className="absolute bottom-3 left-3 rounded-full border border-white/20 bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur">{story.source_name}</span>
      </div>
      <div className="space-y-2 p-3.5">
        <h4 className="line-clamp-2 text-sm font-bold leading-snug transition group-hover:text-primary">{story.headline}</h4>
        {story.summary && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{story.summary}</p>}
        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground"><span>{formatRelativeTime(story.published_at)}</span><span className="inline-flex items-center gap-1 font-semibold text-primary">Read story <ArrowLeft className="h-3 w-3 rotate-180" /></span></div>
      </div>
    </a>
  );
}


function VideoDockAction({ children, label, count, active, tone, onClick }: { children: React.ReactNode; label: string; count: number; active?: boolean; tone: "like" | "cyan" | "violet" | "muted"; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} title={label} className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[11px] px-2 text-xs font-semibold tabular-nums transition ${tone === "like" ? "text-slate-200 hover:bg-rose-500/10 hover:text-rose-300" : tone === "cyan" ? "text-slate-200 hover:bg-cyan-400/10 hover:text-cyan-200" : tone === "violet" ? "text-slate-200 hover:bg-violet-500/10 hover:text-violet-200" : "text-slate-300 hover:bg-white/5 hover:text-white"} ${active && tone === "like" ? "bg-rose-500/15 text-rose-300" : ""}`}><span className="grid h-7 w-7 shrink-0 place-items-center">{children}</span><span>{compactVideoCount(count)}</span></button>;
}
function compactVideoCount(value: number) { return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0); }
