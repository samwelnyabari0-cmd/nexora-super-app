import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Heart, MessageCircle, Share2, Film, BarChart3, Bookmark, Repeat2, Eye, Volume2, VolumeX, Search } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { useStrictMediaItems } from "@/components/nexora/StrictMediaFeed";
import { recordUserMediaPostImpression, recordUserMediaPostView } from "@/lib/post-views";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { MediaComments } from "@/components/nexora/MediaComments";
import { Avatar } from "@/components/nexora/ui";
import { formatRelativeTime, formatExactDateTime } from "@/lib/format-relative-time";
import { AutoCommuteDownloader } from "@/components/nexora/AutoCommuteDownloader";
import { SponsoredBoostReel } from "@/components/nexora/SponsoredBoostReel";
import { goBackOrFallback } from "@/lib/navigation-history";
import { CaptionText } from "@/components/nexora/CaptionExperience";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";
import { ReelsSpatialStudio } from "@/components/nexora/ReelsSpatialStudio";
import { isDoubleTap, shouldLikeOnDoubleTap } from "@/lib/feed-card-interactions";
import { chooseStableVisibleFeedItem } from "@/lib/feed-session";

type ComedyReelVideo = { provider_id: string; match_label: string; source_name: string; thumbnail_url: string | null; video_url: string; published_at: string };

function getYoutubeId(value: string) {
  try {
    const url = new URL(value);
    if (url.hostname === "youtu.be") return url.pathname.slice(1);
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      return url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] || "";
    }
  } catch { /* Invalid YouTube URL. */ }
  return "";
}

export const Route = createFileRoute("/reels")({
  validateSearch: (search: Record<string, unknown>) => ({ post: typeof search.post === "string" ? search.post : undefined }),
  head: () => ({ meta: [{ title: "Reels — NEXORA" }, { name: "description", content: "Vertical short-form videos on NEXORA." }] }),
  component: Reels,
});

function Reels() {
  const navigate = useNavigate();
  const router = useRouter();
  const { post: requestedId } = Route.useSearch();
  const { user } = useSession();
  const { items, loading, error, loadMediaUrl, refreshItemUrl } = useStrictMediaItems("reel");
  const [comedyVideos, setComedyVideos] = useState<ComedyReelVideo[]>([]);
  const [educationVideos, setEducationVideos] = useState<ComedyReelVideo[]>([]);
  const [educationLoading, setEducationLoading] = useState(true);
  const [comedyLoading, setComedyLoading] = useState(true);
  const [liked, setLiked] = useState<string[]>([]);
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [shareCounts, setShareCounts] = useState<Record<string, number>>({});
  const [repostCounts, setRepostCounts] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState<string[]>([]);
  const [reposted, setReposted] = useState<string[]>([]);
  const [creatorProfiles, setCreatorProfiles] = useState<Record<string, { display_name: string | null; handle: string; avatar_url: string | null; private_profile: boolean }>>({});
  const [activeReelId, setActiveReelId] = useState<string | null>(null);
  const requestedPlaybackHandledRef = useRef<string | null>(null);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [playBlockedId, setPlayBlockedId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [feedMode, setFeedMode] = useState<"forYou" | "following" | "reels">("reels");
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [requestedComedyPlaybackId, setRequestedComedyPlaybackId] = useState<string | null>(null);
  const [commentsReelId, setCommentsReelId] = useState<string | null>(null);
  const [commentTimestamp, setCommentTimestamp] = useState<number | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [playingReelId, setPlayingReelId] = useState<string | null>(null);
  const [heartBurstReelId, setHeartBurstReelId] = useState<string | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const heartBurstTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const lastTapAtRef = useRef<number | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const reelVisibilityRef = useRef(new Map<string, number>());
  const activeReelRef = useRef<string | null>(null);
  const watchProgressRef = useRef(new Map<string, { lastPingSecond: number; lastPlaybackSecond: number; completionRecorded: boolean; retentionSessionId: string; lastRetentionBucket: number }>());
  const qualifiedViewsRef = useRef(new Set<string>());
  useEffect(() => () => {
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    if (heartBurstTimerRef.current !== null) window.clearTimeout(heartBurstTimerRef.current);
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel(`reels-engagement-counts-${user?.id ?? "guest"}`)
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
    let active = true;
    const loadComedyVideos = async () => {
      const { data, error: feedError } = await (supabase as any).from("football_highlights")
        .select("provider_id,match_label,source_name,thumbnail_url,video_url,published_at")
        .eq("provider", "youtube-comedy").eq("is_published", true)
        .order("published_at", { ascending: false }).limit(24);
      if (!active) return;
      if (!feedError) {
        // Keep the newest row for each YouTube video. The same clip can be
        // imported more than once under different provider IDs or titles.
        const uniqueVideos = new Map<string, ComedyReelVideo>();
        for (const row of (data ?? []) as ComedyReelVideo[]) {
          const youtubeId = getYoutubeId(row.video_url);
          if (youtubeId && !uniqueVideos.has(youtubeId)) uniqueVideos.set(youtubeId, row);
        }
        setComedyVideos(Array.from(uniqueVideos.values()));
      }
      else console.warn("Could not load comedy Reels:", feedError.message);
      setComedyLoading(false);
    };
    void loadComedyVideos();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadComedyVideos();
    }, 15 * 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    const loadEducationVideos = async () => {
      const { data, error: feedError } = await (supabase as any).from("football_highlights")
        .select("provider_id,match_label,source_name,thumbnail_url,video_url,published_at")
        .eq("provider", "youtube-education").eq("is_published", true)
        .order("published_at", { ascending: false }).limit(18);
      if (!active) return;
      setEducationLoading(false);
      if (!feedError) {
        const uniqueVideos = new Map<string, ComedyReelVideo>();
        for (const row of (data ?? []) as ComedyReelVideo[]) {
          const youtubeId = getYoutubeId(row.video_url);
          if (youtubeId && !uniqueVideos.has(youtubeId)) uniqueVideos.set(youtubeId, row);
        }
        setEducationVideos(Array.from(uniqueVideos.values()));
      } else console.warn("Could not load education Reels:", feedError.message);
    };
    void loadEducationVideos();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!user) { setLiked([]); return; }
    void Promise.all([
      supabase.rpc("get_my_liked_user_media_posts"),
      (supabase as any).from("user_media_post_saves").select("post_id").eq("user_id", user.id),
      supabase.rpc("get_my_reposted_user_media_posts"),
    ]).then(([likes, saves, reposts]) => {
      if (!active) return;
      if (!likes.error) setLiked((likes.data ?? []) as string[]);
      if (!saves.error) setSaved((saves.data ?? []).map((row: { post_id: string }) => row.post_id));
      if (!reposts.error) setReposted((reposts.data ?? []) as string[]);
    });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (!user?.id) { setCreatorProfiles({}); return; }
    void (supabase as any).rpc("get_discoverable_profiles", { p_query: null, p_limit: 60 })
      .then(({ data, error: profileError }: { data: any[] | null; error: any }) => {
        if (!active || profileError) return;
        const next: typeof creatorProfiles = {};
        for (const profile of data ?? []) next[profile.id] = profile;
        setCreatorProfiles(next);
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (!user?.id) { setFollowingIds([]); return; }
    void (supabase as any).from("follows").select("following_id").eq("follower_id", user.id).limit(500)
      .then(({ data, error: followError }: { data: Array<{ following_id: string }> | null; error: unknown }) => {
        if (active && !followError) setFollowingIds((data ?? []).map((row) => row.following_id));
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.reelId;
        if (id) reelVisibilityRef.current.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
      }
      const samples = [...reelVisibilityRef.current].map(([id, ratio]) => ({
        id, ratio, isIntersecting: ratio > 0,
      }));
      const currentId = activeReelRef.current;
      const currentRatio = currentId ? reelVisibilityRef.current.get(currentId) ?? 0 : 0;
      const nextId = chooseStableVisibleFeedItem(samples, currentId);
      if (currentId && currentRatio < 0.25) {
        videoRefs.current.forEach((video) => video.pause());
        setRequestedComedyPlaybackId(null);
      }
      if (!nextId || nextId === currentId) return;
      videoRefs.current.forEach((video, id) => { if (id !== nextId) video.pause(); });
      activeReelRef.current = nextId;
      setPlayBlockedId((current) => current === nextId ? current : null);
      setRequestedComedyPlaybackId((current) => current === nextId ? current : null);
      setActiveReelId(nextId);
    }, { root: feed, threshold: [0, 0.25, 0.35, 0.5, 0.65, 0.8, 1] });

    const observeReelNodes = (node: ParentNode) => {
      if (node instanceof HTMLElement && node.matches("[data-reel-id]")) observer.observe(node);
      node.querySelectorAll<HTMLElement>("[data-reel-id]").forEach((article) => observer.observe(article));
    };
    const forgetReelNodes = (node: ParentNode) => {
      const nodes = [
        ...(node instanceof HTMLElement && node.matches("[data-reel-id]") ? [node] : []),
        ...Array.from(node.querySelectorAll<HTMLElement>("[data-reel-id]")),
      ];
      for (const article of nodes) {
        const id = article.dataset.reelId;
        if (!id) continue;
        reelVisibilityRef.current.delete(id);
        if (activeReelRef.current === id) {
          activeReelRef.current = null;
          setActiveReelId(null);
          setRequestedComedyPlaybackId(null);
        }
      }
    };
    observeReelNodes(feed);
    const mutationObserver = new MutationObserver((records) => {
      records.forEach((record) => {
        record.addedNodes.forEach((node) => { if (node instanceof HTMLElement) observeReelNodes(node); });
        record.removedNodes.forEach((node) => { if (node instanceof HTMLElement) forgetReelNodes(node); });
      });
    });
    mutationObserver.observe(feed, { childList: true, subtree: true });
    return () => {
      mutationObserver.disconnect();
      observer.disconnect();
      reelVisibilityRef.current.clear();
      activeReelRef.current = null;
      videoRefs.current.forEach((video) => video.pause());
    };
  }, []);

  useEffect(() => {
    if (!activeReelId || activeReelId.startsWith("comedy:") || activeReelId.startsWith("education:")) return;
    const item = items.find((entry) => entry.id === activeReelId);
    if (!item) return;
    if (!item.mediaSrc) {
      void loadMediaUrl(item);
      return;
    }
    videoRefs.current.forEach((video, id) => { if (id !== activeReelId) video.pause(); });
    // NexoraVideoPlayer owns the active element's play/pause lifecycle. This
    // effect only loads missing URLs and pauses every inactive Reel.
  }, [activeReelId, items, loadMediaUrl]);

  function trackReelWatch(postId: string, video: HTMLVideoElement) {
    if (!user?.id) return;
    if (video.currentTime >= 3 && !qualifiedViewsRef.current.has(postId)) {
      qualifiedViewsRef.current.add(postId);
      void recordUserMediaPostView(postId, "reels");
    }
    const state = watchProgressRef.current.get(postId) ?? {
      lastPingSecond: Math.floor(video.currentTime),
      lastPlaybackSecond: video.currentTime,
      completionRecorded: false,
      retentionSessionId: crypto.randomUUID(),
      lastRetentionBucket: -5,
    };
    const currentSecond = Math.floor(video.currentTime);
    if (state.lastPlaybackSecond > 5 && currentSecond < 1) {
      state.retentionSessionId = crypto.randomUUID();
      state.lastRetentionBucket = -5;
      void (supabase as any).rpc("record_nexora_post_watch", {
        p_post_id: postId, p_watch_seconds: 0, p_replay_count: 1, p_completed: false,
      });
      state.lastPingSecond = 0;
    }
    const retentionBucket = Math.floor(currentSecond / 5) * 5;
    if (retentionBucket > state.lastRetentionBucket) {
      state.lastRetentionBucket = retentionBucket;
      void (supabase as any).rpc("record_reel_retention_sample", {
        p_post_id: postId,
        p_session_id: state.retentionSessionId,
        p_bucket_second: retentionBucket,
      });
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
    if (!user) return toast.error("Sign in to like Reels.");
    const wasLiked = liked.includes(postId);
    const previousCount = Number(likeCounts[postId] ?? items.find((item) => item.id === postId)?.like_count ?? 0);
    setLiked((current) => wasLiked ? current.filter((id) => id !== postId) : [...current, postId]);
    setLikeCounts((current) => ({ ...current, [postId]: Math.max(0, previousCount + (wasLiked ? -1 : 1)) }));
    const { data, error: rpcError } = await (supabase as any).rpc(
      wasLiked ? "unlike_user_media_post" : "like_user_media_post",
      { target_post_id: postId },
    );
    if (rpcError) {
      setLiked((current) => wasLiked ? [...current, postId] : current.filter((id) => id !== postId));
      setLikeCounts((current) => ({ ...current, [postId]: previousCount }));
      return toast.error("Could not update your like.");
    }
    if (typeof data === "number") setLikeCounts((current) => ({ ...current, [postId]: data }));
  }

  function handleReelMediaTap(postId: string, video: HTMLVideoElement) {
    const now = Date.now();
    if (isDoubleTap(lastTapAtRef.current, now)) {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      lastTapAtRef.current = null;
      if (shouldLikeOnDoubleTap(liked.includes(postId))) void toggleLike(postId);
      setHeartBurstReelId(postId);
      if (heartBurstTimerRef.current !== null) window.clearTimeout(heartBurstTimerRef.current);
      heartBurstTimerRef.current = window.setTimeout(() => {
        setHeartBurstReelId((current) => current === postId ? null : current);
        heartBurstTimerRef.current = null;
      }, 650);
      return;
    }

    lastTapAtRef.current = now;
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      lastTapAtRef.current = null;
      if (video.paused) {
        video.muted = false;
        setIsMuted(false);
        videoRefs.current.forEach((reelVideo) => { reelVideo.muted = false; });
        void video.play().catch(() => setPlayBlockedId(postId));
      } else {
        video.pause();
      }
    }, 320);
  }

  async function shareReel(postId: string, caption: string | null) {
    const url = `${window.location.origin}/reels?post=${postId}`;
    try {
      if (navigator.share) await navigator.share({ title: "NEXORA Reel", text: caption || "Watch this Reel", url });
      else { await navigator.clipboard.writeText(url); toast.success("Reel link copied."); }
      if (user) {
        const previousCount = Number(shareCounts[postId] ?? items.find((item) => item.id === postId)?.share_count ?? 0);
        setShareCounts((current) => ({ ...current, [postId]: previousCount + 1 }));
        const { data, error: shareError } = await (supabase as any).rpc("increment_user_media_post_shares", { target_post_id: postId });
        if (shareError) {
          setShareCounts((current) => ({ ...current, [postId]: previousCount }));
          toast.error("Link shared, but the share count could not be updated.");
        } else if (typeof data === "number") setShareCounts((current) => ({ ...current, [postId]: data }));
      }
    } catch (reason) {
      if ((reason as Error).name !== "AbortError") toast.error("Could not share this Reel.");
    }
  }

  async function toggleSave(postId: string) {
    if (!user) return toast.error("Sign in to save Reels.");
    const wasSaved = saved.includes(postId);
    const result = wasSaved
      ? await (supabase as any).from("user_media_post_saves").delete().eq("post_id", postId).eq("user_id", user.id)
      : await (supabase as any).from("user_media_post_saves").insert({ post_id: postId, user_id: user.id });
    if (result.error) return toast.error("Could not update saved Reels.");
    setSaved((current) => wasSaved ? current.filter((id) => id !== postId) : [...current, postId]);
  }

  async function toggleRepost(postId: string) {
    if (!user) return toast.error("Sign in to repost.");
    const wasReposted = reposted.includes(postId);
    const previousCount = Number(repostCounts[postId] ?? items.find((item) => item.id === postId)?.repost_count ?? 0);
    setReposted((current) => wasReposted
      ? current.filter((id) => id !== postId)
      : [...current, postId]);
    setRepostCounts((current) => ({ ...current, [postId]: Math.max(0, previousCount + (wasReposted ? -1 : 1)) }));
    const { data, error: repostError } = await (supabase as any).rpc(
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
    if (typeof data === "number") setRepostCounts((current) => ({ ...current, [postId]: data }));
    toast.success(wasReposted ? "Repost removed." : "Reposted to your profile.");
  }

  function handleBack() {
    goBackOrFallback(
      () => router.history.back(),
      () => { void navigate({ to: "/explore" }); },
      window.history.state,
    );
  }

  const ordered = useMemo(() => {
    const prioritized = requestedId ? [...items].sort((a, b) => Number(b.id === requestedId) - Number(a.id === requestedId)) : items;
    return feedMode === "following" ? prioritized.filter((item) => Boolean(item.user_id && followingIds.includes(item.user_id))) : prioritized;
  }, [items, requestedId, feedMode, followingIds]);

  useEffect(() => {
    const currentIndex = ordered.findIndex((item) => item.id === activeReelId);
    const start = Math.max(0, currentIndex);
    ordered.slice(start + 1, start + 3).forEach((item) => {
      if (!item.mediaSrc) void loadMediaUrl(item);
    });
  }, [ordered, activeReelId, loadMediaUrl]);

  useEffect(() => {
    if (!requestedId) {
      requestedPlaybackHandledRef.current = null;
      return;
    }
    if (requestedPlaybackHandledRef.current === requestedId || !ordered.some((item) => item.id === requestedId)) return;
    requestedPlaybackHandledRef.current = requestedId;
    activeReelRef.current = requestedId;
    setActiveReelId(requestedId);
    feedRef.current?.querySelector<HTMLElement>(`[data-reel-id="${CSS.escape(requestedId)}"]`)?.scrollIntoView({ behavior: "auto", block: "start" });
  }, [requestedId, ordered]);
  if ((loading || comedyLoading || educationLoading) && !items.length && !comedyVideos.length && !educationVideos.length) return <div className="py-16 text-center text-sm text-muted-foreground">Loading Reels…</div>;
  if (error && !items.length && !comedyVideos.length && !educationVideos.length) return <div role="alert" className="py-16 text-center text-sm text-muted-foreground">{error}</div>;
  if (!items.length && !comedyVideos.length && !educationVideos.length) return <div className="mx-auto max-w-md py-16 text-center"><Film className="mx-auto mb-3 h-10 w-10 text-muted-foreground" /><h1 className="font-semibold">No Reels yet</h1><p className="mt-1 text-sm text-muted-foreground">Vertical videos and comedy Shorts will appear here.</p><Link to="/create" className="mt-4 inline-flex rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Create a Reel</Link></div>;

  const activeItem = ordered.find((item) => item.id === activeReelId) ?? ordered[0] ?? null;
  const activeReelIndex = Math.max(0, ordered.findIndex((item) => item.id === activeReelId));
  const scrollToReel = (id: string) => {
    feedRef.current?.querySelector<HTMLElement>(`[data-reel-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="fixed inset-0 z-[60] h-[100dvh] overflow-hidden bg-black text-white">
      <AutoCommuteDownloader userId={user?.id} likedIds={liked} items={items} triggerId={playingReelId} contentType="reel" loadMediaUrl={loadMediaUrl} />
      <header className="pointer-events-none absolute inset-x-0 top-0 z-50 flex h-[calc(58px+env(safe-area-inset-top))] items-end justify-between bg-gradient-to-b from-black/65 via-black/25 to-transparent px-3 pb-2 pt-[env(safe-area-inset-top)] lg:h-[54px] lg:items-center lg:bg-[#07080f]/85 lg:px-4 lg:backdrop-blur-xl">
        <button type="button" onClick={handleBack} aria-label="Go back" className="pointer-events-auto grid h-9 w-9 shrink-0 place-items-center rounded-full text-white drop-shadow-[0_2px_8px_rgba(0,0,0,.9)]"><ArrowLeft className="h-5 w-5" /></button>
        <nav aria-label="Reels feed" className="pointer-events-auto flex items-center gap-4 text-[13px] font-extrabold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,.95)]">
          <button type="button" onClick={() => setFeedMode("following")} className={feedMode === "following" ? "relative pb-1 text-white after:absolute after:inset-x-1 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-white" : "pb-1 text-white/70"}>Following</button>
          <button type="button" onClick={() => setFeedMode("reels")} className={feedMode === "reels" ? "relative pb-1 text-white after:absolute after:inset-x-1 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-white" : "pb-1 text-white/70"}>Reels</button>
          <button type="button" onClick={() => setFeedMode("forYou")} className={feedMode === "forYou" ? "relative pb-1 text-white after:absolute after:inset-x-1 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-white" : "pb-1 text-white/70"}>For You</button>
        </nav>
        <Link to="/search" aria-label="Search videos and creators" title="Search" className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/55 text-white shadow-lg backdrop-blur-md"><Search className="h-5 w-5" /></Link>
      </header>

      <div className="absolute inset-x-0 top-0 bottom-[56px] z-10 grid min-h-0 grid-cols-1 gap-3 overflow-hidden p-0 lg:top-[54px] lg:bottom-0 lg:grid-cols-[270px_minmax(0,1fr)_300px] lg:p-3">
        <aside className="hidden min-h-0 flex-col gap-3 overflow-hidden lg:flex">
          <section className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-slate-950/65 p-3 shadow-xl shadow-black/20 backdrop-blur-xl">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400"><span>Channels</span><span>{ordered.length + comedyVideos.length + educationVideos.length} reels</span></div>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full border border-cyan-400/50 bg-cyan-400/10 px-2.5 py-1 text-[10px] font-bold text-cyan-200">For You</span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-slate-400">Following</span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-slate-400">Comedy</span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-slate-400">Learn</span>
            </div>
          </section>
          <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-2xl border border-white/10 bg-slate-950/65 p-3 backdrop-blur-xl">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400"><span>Up next</span><span className="text-cyan-300">Live feed</span></div>
            <div className="min-h-0 space-y-1.5 overflow-y-auto pr-1">
              {ordered.map((item, index) => (
                <button key={item.id} type="button" onClick={() => scrollToReel(item.id)} className={`flex w-full items-center gap-2 rounded-xl border p-2 text-left transition ${activeReelId === item.id ? "border-violet-400/70 bg-violet-500/15" : "border-white/5 bg-white/[.025] hover:border-cyan-400/40"}`}>
                  <span className="grid h-10 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-violet-600/50 to-cyan-500/30 text-[10px] font-black">{String(index + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold">{item.caption || "NEXORA Reel"}</span><span className="block text-[10px] text-slate-500">{formatRelativeTime(item.created_at)}</span></span>
                </button>
              ))}
              {comedyVideos.slice(0, 8).map((video) => <div key={video.provider_id} className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[.025] p-2"><span className="grid h-10 w-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-[10px] font-black text-amber-300">COM</span><span className="min-w-0 truncate text-[11px] font-semibold">{video.match_label}</span></div>)}
              {educationVideos.slice(0, 4).map((video) => <div key={video.provider_id} className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[.025] p-2"><span className="grid h-10 w-8 shrink-0 place-items-center rounded-lg bg-cyan-500/15 text-[10px] font-black text-cyan-300">EDU</span><span className="min-w-0 truncate text-[11px] font-semibold">{video.match_label}</span></div>)}
            </div>
          </section>
        </aside>

        <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div ref={feedRef} className="nexora-reels-scroll h-full min-h-0 snap-y snap-mandatory overflow-y-auto overscroll-contain scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {feedMode === "following" && ordered.length === 0 && <div className="absolute inset-0 z-20 grid place-items-center bg-black/70 px-8 text-center text-sm text-white/75">Follow creators to see their Reels here.</div>}
            {ordered.map((item, index) => (
              <Fragment key={item.id}>
              <article data-reel-id={item.id} className="nexora-reel-page relative flex h-full min-h-full snap-start snap-always snap-stop-always items-center justify-center overflow-hidden bg-[#05060c]">
                <div className="pointer-events-none absolute inset-3 z-10 rounded-2xl border border-cyan-300/10 before:absolute before:-left-px before:-top-px before:h-4 before:w-4 before:border-l-2 before:border-t-2 before:border-cyan-300/70 after:absolute after:-bottom-px after:-right-px after:h-4 after:w-4 after:border-b-2 after:border-r-2 after:border-cyan-300/70" />
                {item.mediaSrc ? (
                  <NexoraVideoPlayer
                    key={item.id + item.mediaSrc}
                    ref={(element) => {
                      if (element) videoRefs.current.set(item.id, element);
                      else videoRefs.current.delete(item.id);
                    }}
                    videoUrl={item.mediaSrc}
                    posterUrl={item.thumbnailSrc}
                    isActive={activeReelId === item.id}
                    autoPlay={activeReelId === item.id}
                    muted={isMuted}
                    showMuteButton={false}
                    controls={false}
                    loop
                    preload={activeReelId === item.id ? "auto" : Math.abs(index - activeReelIndex) <= 1 ? "metadata" : "none"}
                    onPlaybackError={(failedUrl) => {
                      if (activeReelId !== item.id) return;
                      setPlayBlockedId(item.id);
                      void refreshItemUrl(item, "media", failedUrl);
                    }}
                    onPlay={(event) => {
                      if (activeReelId !== item.id) { event.currentTarget.pause(); return; }
                      setPlayBlockedId(null);
                      setPlayingReelId(item.id);
                      if (user?.id) void recordUserMediaPostImpression(item.id, "reels");
                      const watchState = watchProgressRef.current.get(item.id) ?? {
                        lastPingSecond: Math.floor(event.currentTarget.currentTime),
                        lastPlaybackSecond: event.currentTarget.currentTime,
                        completionRecorded: false,
                        retentionSessionId: crypto.randomUUID(),
                        lastRetentionBucket: -5,
                      };
                      watchState.lastPingSecond = Math.floor(event.currentTarget.currentTime);
                      watchState.lastPlaybackSecond = event.currentTarget.currentTime;
                      watchProgressRef.current.set(item.id, watchState);
                    }}
                    onTimeUpdate={(event) => { if (activeReelId === item.id) trackReelWatch(item.id, event.currentTarget); }}
                    onClick={(event) => handleReelMediaTap(item.id, event.currentTarget)}
                    className="h-full w-full object-cover"
                  />
                ) : <p className="p-8 text-center">{item.caption}</p>}
                <ReelsSpatialStudio
                  postId={item.id}
                  caption={item.caption || ""}
                  videoRef={videoRefs.current.get(item.id) ?? null}
                  originalUrl={item.mediaSrc || ""}
                  isOwner={user?.id === item.user_id}
                  onOpenComments={(timestamp) => {
                    setCommentTimestamp(timestamp ?? null);
                    setCommentsReelId(item.id);
                  }}
                />
                {heartBurstReelId === item.id && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 grid place-items-center"><Heart className="h-20 w-20 animate-pop fill-pink-500 text-pink-500 drop-shadow-[0_4px_18px_rgba(236,72,153,0.65)]" /></div>}
                {playBlockedId === item.id && activeReelId === item.id && <button type="button" onClick={() => {
                  const video = videoRefs.current.get(item.id);
                  if (!video) return;
                  video.muted = false;
                  setIsMuted(false);
                  videoRefs.current.forEach((reelVideo) => { reelVideo.muted = false; });
                  void video.play().then(() => setPlayBlockedId(null)).catch(() => setPlayBlockedId(item.id));
                }} className="absolute inset-0 z-20 grid place-items-center bg-black/25" aria-label="Play Reel with sound"><span className="rounded-full bg-black/75 px-5 py-3 text-sm font-semibold text-white ring-1 ring-white/30">Tap to play with sound</span></button>}
                <div className="absolute bottom-3 left-3 right-[66px] z-20 space-y-1.5 bg-gradient-to-t from-black/90 via-black/45 to-transparent pb-1 pt-8 sm:left-4 sm:right-[72px]">
                  <CreatorFollow ownerId={item.user_id} profile={creatorProfiles[item.user_id ?? ""]} isSelf={user?.id === item.user_id} />
                  {user?.id && item.user_id === user.id && <Link to="/dashboard" search={{ postId: item.id }} className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/60 px-3 py-1 text-[10px] font-semibold"><BarChart3 className="h-3 w-3" /> Private insights</Link>}
                  <CaptionText caption={item.caption || ""} className="text-sm font-semibold" />
                  <p className="text-[10px] text-white/75" title={formatExactDateTime(item.created_at)}>{formatRelativeTime(item.created_at)} · <Eye className="inline h-3 w-3" /> {Number(item.view_count ?? 0).toLocaleString()} views · {item.duration_seconds ?? "—"} sec</p>
                </div>
                <div className="absolute bottom-3 right-2 z-30 flex flex-col items-center gap-2 bg-transparent px-0 py-0 drop-shadow-[0_2px_9px_rgba(0,0,0,.95)] sm:right-3 sm:gap-3">
                  <button type="button" onClick={() => void toggleLike(item.id)} aria-label={liked.includes(item.id) ? "Unlike Reel" : "Like Reel"} className="flex flex-col items-center gap-0.5"><span className={`grid h-8 w-8 place-items-center rounded-full bg-transparent ${liked.includes(item.id) ? "text-rose-400" : "text-white"}`}><Heart className={`h-5 w-5 ${liked.includes(item.id) ? "fill-current" : ""}`} /></span><span className="text-[9px] font-bold">{Number(likeCounts[item.id] ?? item.like_count ?? 0)}</span></button>
                  <button type="button" onClick={() => setCommentsReelId(item.id)} aria-label="Open comments" aria-haspopup="dialog" className="flex flex-col items-center gap-0.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-white/5"><MessageCircle className="h-5 w-5" /></span><span className="text-[9px] font-bold">{Number(commentCounts[item.id] ?? item.comment_count ?? 0)}</span></button>
                  <button type="button" onClick={() => void shareReel(item.id, item.caption)} aria-label="Share Reel" className="flex flex-col items-center gap-0.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-white/5"><Share2 className="h-5 w-5" /></span><span className="text-[9px] font-bold">{Number(shareCounts[item.id] ?? item.share_count ?? 0)}</span></button>
                  <button type="button" onClick={() => void toggleRepost(item.id)} aria-label="Repost Reel" className={`flex flex-col items-center gap-0.5 ${reposted.includes(item.id) ? "text-emerald-300" : ""}`}><span className="grid h-8 w-8 place-items-center rounded-full bg-white/5"><Repeat2 className="h-5 w-5" /></span><span className="text-[9px] font-bold">{Number(repostCounts[item.id] ?? item.repost_count ?? 0)}</span></button>
                  <button type="button" onClick={() => void toggleSave(item.id)} aria-label={saved.includes(item.id) ? "Unsave Reel" : "Save Reel"} className={`flex flex-col items-center gap-0.5 ${saved.includes(item.id) ? "text-amber-300" : ""}`}><span className="grid h-8 w-8 place-items-center rounded-full bg-white/5"><Bookmark className={`h-5 w-5 ${saved.includes(item.id) ? "fill-current" : ""}`} /></span><span className="text-[9px] font-bold">{saved.includes(item.id) ? "Saved" : "Save"}</span></button>
                  <button type="button" onClick={() => {
                    const nextMuted = !isMuted;
                    setIsMuted(nextMuted);
                    videoRefs.current.forEach((reelVideo) => { reelVideo.muted = nextMuted; });
                  }} aria-label={isMuted ? "Unmute Reel" : "Mute Reel"} className={`flex flex-col items-center gap-0.5 ${isMuted ? "text-cyan-300" : "text-white"}`}><span className="grid h-8 w-8 place-items-center rounded-full bg-white/5">{isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</span><span className="text-[9px] font-bold">{isMuted ? "Muted" : "Audio"}</span></button>
                </div>
                <MediaComments postId={item.id} open={commentsReelId === item.id} variant="sheet" initialTimestamp={commentsReelId === item.id ? commentTimestamp : null} onTimestampClick={(seconds) => { const video = videoRefs.current.get(item.id); if (video) { video.currentTime = seconds; void video.play().catch(() => undefined); } }} onClose={() => { setCommentsReelId(null); setCommentTimestamp(null); }} onCountChange={(count) => setCommentCounts((current) => ({ ...current, [item.id]: count }))} />
              </article>
              {feedMode !== "following" && index === 4 && <SponsoredBoostReel />}
              </Fragment>
            ))}
            {feedMode !== "following" && comedyVideos.map((video) => {
              const reelId = "comedy:" + video.provider_id;
              const id = getYoutubeId(video.video_url);
              return (
                <article key={reelId} data-reel-id={reelId} className="nexora-reel-page relative flex h-full min-h-full snap-start snap-always snap-stop-always items-center justify-center overflow-hidden bg-black">
                  {activeReelId === reelId && requestedComedyPlaybackId === reelId ? <iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&mute=0&playsinline=1&controls=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(window.location.origin)} title={video.match_label} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> : <button type="button" onClick={() => { activeReelRef.current = reelId; setActiveReelId(reelId); setRequestedComedyPlaybackId(reelId); }} className="absolute inset-0 grid place-items-center bg-black" aria-label={"Play " + video.match_label}><NexoraMediaThumbnail src={video.thumbnail_url || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"} cacheKey={`media-poster:${id}`} alt="Video poster" loading="lazy" className="h-full w-full object-contain" /><span className="absolute grid h-16 w-16 place-items-center rounded-full bg-black/70 text-white ring-1 ring-white/50"><Film className="h-7 w-7" /></span></button>}
                  <div className="pointer-events-none absolute bottom-3 left-4 right-20 z-20 space-y-1.5 bg-gradient-to-t from-black/85 to-transparent pb-1 pt-8"><p className="text-xs font-bold text-fuchsia-200">COMEDY · {video.source_name}</p><p className="text-sm font-semibold">{video.match_label}</p><p className="text-[11px] text-white/70">{formatRelativeTime(video.published_at)}</p></div>
                  <a href={video.video_url} target="_blank" rel="noopener noreferrer" className="absolute bottom-8 right-4 z-30 rounded-full bg-black/70 px-3 py-2 text-[11px] font-semibold">YouTube</a>
                </article>
              );
            })}
            {feedMode !== "following" && educationVideos.map((video) => {
              const reelId = "education:" + video.provider_id;
              const id = getYoutubeId(video.video_url);
              return (
                <article key={reelId} data-reel-id={reelId} className="nexora-reel-page relative flex h-full min-h-full snap-start snap-always snap-stop-always items-center justify-center overflow-hidden bg-black">
                  {activeReelId === reelId && requestedComedyPlaybackId === reelId ? <iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&mute=0&playsinline=1&controls=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(window.location.origin)} title={video.match_label} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> : <button type="button" onClick={() => { activeReelRef.current = reelId; setActiveReelId(reelId); setRequestedComedyPlaybackId(reelId); }} className="absolute inset-0 grid place-items-center bg-black" aria-label={"Play lesson " + video.match_label}><NexoraMediaThumbnail src={video.thumbnail_url || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"} cacheKey={`media-poster:${id}`} alt="Video poster" loading="lazy" className="h-full w-full object-contain" /><span className="absolute grid h-16 w-16 place-items-center rounded-full bg-cyan-600/90 text-white ring-1 ring-white/50"><Film className="h-7 w-7" /></span></button>}
                  <div className="pointer-events-none absolute bottom-3 left-4 right-20 z-20 space-y-1.5 bg-gradient-to-t from-black/85 to-transparent pb-1 pt-8"><p className="text-xs font-bold text-cyan-200">EDUCATION · {video.source_name}</p><p className="text-sm font-semibold">{video.match_label}</p><p className="text-[11px] text-white/70">{formatRelativeTime(video.published_at)}</p></div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="hidden min-h-0 flex-col gap-3 overflow-y-auto lg:flex">
          <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-3 backdrop-blur-xl">
            <div className="mb-3 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">Reel inspector</div>
            <div className="rounded-xl border border-white/10 bg-white/[.035] p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Now viewing</p>
              <p className="mt-1 line-clamp-3 text-sm font-bold">{activeItem?.caption || "Select a Reel"}</p>
              <p className="mt-2 text-[11px] text-slate-400">{activeItem ? formatRelativeTime(activeItem.created_at) : "Your vertical feed"}</p>
            </div>
          </section>
          <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-3 backdrop-blur-xl">
            <div className="mb-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">Engagement</div>
            {activeItem ? <div className="space-y-2 text-xs"><div className="flex justify-between"><span className="text-slate-400">Views</span><strong>{Number(activeItem.view_count ?? 0).toLocaleString()}</strong></div><div className="flex justify-between"><span className="text-slate-400">Likes</span><strong>{Number(likeCounts[activeItem.id] ?? activeItem.like_count ?? 0).toLocaleString()}</strong></div><div className="flex justify-between"><span className="text-slate-400">Comments</span><strong>{Number(commentCounts[activeItem.id] ?? activeItem.comment_count ?? 0).toLocaleString()}</strong></div><div className="flex justify-between"><span className="text-slate-400">Reposts</span><strong>{Number(repostCounts[activeItem.id] ?? activeItem.repost_count ?? 0).toLocaleString()}</strong></div></div> : <p className="text-xs text-slate-500">Engagement details appear when a Reel is selected.</p>}
          </section>
          <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-3 backdrop-blur-xl">
            <div className="mb-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">Studio tools</div>
            <Link to="/create" className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold">Create a Reel <span className="text-cyan-300">＋</span></Link>
            {activeItem && user?.id === activeItem.user_id && <Link to="/dashboard" search={{ postId: activeItem.id }} className="mt-2 flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold">Private insights <BarChart3 className="h-4 w-4 text-cyan-300" /></Link>}
            <p className="mt-3 text-[10px] leading-relaxed text-slate-500">Playback stays focused on the most visible Reel. Scroll to move between videos; nothing auto-advances.</p>
          </section>
        </aside>
      </div>

      <nav aria-label="Reels tools" className="absolute left-2 right-[58px] top-[calc(64px+env(safe-area-inset-top))] z-40 flex items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:hidden">
        <button type="button" onClick={() => {
          const index = ordered.findIndex((item) => item.id === (activeReelId ?? activeItem?.id));
          if (index > 0) scrollToReel(ordered[index - 1].id);
        }} className="shrink-0 rounded-full border border-white/25 bg-black/45 px-3 py-1.5 text-[10px] font-bold text-white shadow-md backdrop-blur-md">↑ Prev</button>
        <button type="button" onClick={() => {
          const index = ordered.findIndex((item) => item.id === (activeReelId ?? activeItem?.id));
          if (index >= 0 && index < ordered.length - 1) scrollToReel(ordered[index + 1].id);
        }} className="rounded-xl border border-white/10 bg-white/[.04] text-[10px] font-bold text-slate-200">↓ Next</button>
        <button type="button" onClick={() => setShelfOpen(true)} className="rounded-xl border border-white/10 bg-white/[.04] text-[10px] font-bold text-slate-200">Shelf</button>
        <button type="button" onClick={() => activeItem ? setCommentsReelId(activeItem.id) : toast.message("Select a Reel to open its comments.")} className="rounded-xl border border-white/10 bg-white/[.04] text-[10px] font-bold text-slate-200">Chat</button>
        <button type="button" onClick={() => {
          const nextMuted = !isMuted;
          setIsMuted(nextMuted);
          videoRefs.current.forEach((video) => { video.muted = nextMuted; });
        }} className="rounded-xl border border-white/10 bg-white/[.04] text-[10px] font-bold text-slate-200">{isMuted ? "Audio off" : "Audio on"}</button>
        <button type="button" onClick={() => {
          if (activeItem && user?.id === activeItem.user_id) void navigate({ to: "/dashboard", search: { postId: activeItem.id } });
          else toast.message("Private insights are available on your own Reels.");
        }} className="rounded-xl border border-white/10 bg-white/[.04] text-[10px] font-bold text-slate-200">Insights</button>
      </nav>
      {shelfOpen && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="presentation" onClick={() => setShelfOpen(false)}>
        <section role="dialog" aria-modal="true" aria-label="Reels shelf" className="max-h-[70dvh] w-full max-w-[520px] overflow-y-auto rounded-t-[20px] border border-cyan-300/20 bg-[#0c1022] p-4 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-extrabold">Reels Shelf</p><p className="text-[10px] text-slate-400">Jump to a video in your feed</p></div><button type="button" onClick={() => setShelfOpen(false)} className="rounded-full border border-white/10 px-3 py-1 text-xs">Close</button></div>
          {ordered.map((item, index) => <button key={item.id} type="button" onClick={() => { setShelfOpen(false); scrollToReel(item.id); }} className={`mb-2 flex w-full items-center gap-3 rounded-xl border p-3 text-left ${activeReelId === item.id ? "border-cyan-300/50 bg-cyan-300/10" : "border-white/10 bg-white/[.03]"}`}><span className="grid h-9 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-violet-600/40 to-cyan-500/30 text-[10px] font-black">{String(index + 1).padStart(2, "0")}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold">{item.caption || "NEXORA Reel"}</span><span className="text-[10px] text-slate-400">{formatRelativeTime(item.created_at)}</span></span><span className="text-[10px] font-bold text-cyan-300">OPEN</span></button>)}
          {comedyVideos.map((video) => <div key={video.provider_id} className="mb-2 rounded-xl border border-white/10 bg-white/[.03] p-3"><p className="text-xs font-bold">{video.match_label}</p><p className="text-[10px] text-amber-300">COMEDY · {video.source_name}</p></div>)}
          {educationVideos.map((video) => <div key={video.provider_id} className="mb-2 rounded-xl border border-white/10 bg-white/[.03] p-3"><p className="text-xs font-bold">{video.match_label}</p><p className="text-[10px] text-cyan-300">LEARN · {video.source_name}</p></div>)}
        </section>
      </div>}
      <footer className="absolute inset-x-0 bottom-0 z-50 grid h-[56px] grid-cols-6 items-center border-t border-white/10 bg-black/[.96] lg:hidden">
        <Link to="/" className="flex flex-col items-center gap-0.5 text-[9px] font-bold text-slate-400"><span className="text-base">⌂</span>Home</Link>
        <span className="flex flex-col items-center gap-0.5 text-[9px] font-bold text-cyan-300"><span className="text-base">▶</span>Reels</span>
        <Link to="/create" aria-label="Create" className="-mt-3 mx-auto grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-violet-600 via-rose-500 to-cyan-400 text-xl font-black text-white shadow-lg">＋</Link>
        <Link to="/videos" className="flex flex-col items-center gap-0.5 text-[9px] font-bold text-slate-400"><span className="text-base">▣</span>Videos</Link>
        <Link to="/messages" className="flex flex-col items-center gap-0.5 text-[9px] font-bold text-slate-400"><span className="text-base">✉</span>Messages</Link>
        <Link to="/profile" className="flex flex-col items-center gap-0.5 text-[9px] font-bold text-slate-400"><span className="text-base">◉</span>Profile</Link>
      </footer>
    </main>
  );
}


function CreatorFollow({ ownerId, profile, isSelf }: { ownerId: string | null; profile?: { display_name: string | null; handle: string; avatar_url: string | null; private_profile: boolean }; isSelf: boolean }) {
  const social = useSocialGraph(ownerId ?? undefined, { includeCounts: false });
  if (!ownerId) return <p className="text-xs font-semibold">NEXORA Creator</p>;
  const label = profile?.display_name || profile?.handle || "NEXORA Creator";
  return (
    <div className="flex items-center gap-2">
      <Link to="/u/$userId" reloadDocument params={{ userId: ownerId }} className="flex min-w-0 items-center gap-2">
        <Avatar name={label} src={profile?.avatar_url} size={36} storyUserId={ownerId} />
        <span className="min-w-0"><span className="block max-w-[145px] truncate text-xs font-bold">{label}</span><span className="block text-[10px] text-white/70">@{profile?.handle || "creator"}</span></span>
      </Link>
      {!isSelf && <button type="button" disabled={social.loading} onClick={() => void social.toggleFollow()} className="rounded-full border border-white/70 px-3 py-1 text-[11px] font-bold text-white">{social.isFollowing ? "Following" : social.isPending ? "Requested" : "Follow"}</button>}
    </div>
  );
}
