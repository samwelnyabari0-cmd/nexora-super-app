import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Heart, MessageCircle, Share2, Film, BarChart3, Bookmark, Repeat2, Eye, Volume2, VolumeX, Download } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { useStrictMediaItems } from "@/components/nexora/StrictMediaFeed";
import { recordUserMediaPostImpression, recordUserMediaPostView } from "@/lib/post-views";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { MediaComments } from "@/components/nexora/MediaComments";
import { Avatar } from "@/components/nexora/ui";
import { formatRelativeTime, formatExactDateTime } from "@/lib/format-relative-time";
import { saveCommuteMedia } from "@/lib/offline-storage";
import { SponsoredBoostReel } from "@/components/nexora/SponsoredBoostReel";
import { goBackOrFallback } from "@/lib/navigation-history";
import { CaptionText } from "@/components/nexora/CaptionExperience";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";
import { isDoubleTap, shouldLikeOnDoubleTap } from "@/lib/feed-card-interactions";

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
  const [playBlockedId, setPlayBlockedId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [requestedComedyPlaybackId, setRequestedComedyPlaybackId] = useState<string | null>(null);
  const [commentsReelId, setCommentsReelId] = useState<string | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [savingOfflineId, setSavingOfflineId] = useState<string | null>(null);
  const [heartBurstReelId, setHeartBurstReelId] = useState<string | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const heartBurstTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const lastTapAtRef = useRef<number | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const watchProgressRef = useRef(new Map<string, { lastPingSecond: number; lastPlaybackSecond: number; completionRecorded: boolean }>());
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

  const itemIdsKey = useMemo(
    () => items.map((item) => item.id).join("|") + "::" + comedyVideos.map((item) => item.provider_id).join("|") + "::edu:" + educationVideos.map((item) => item.provider_id).join("|"),
    [items, comedyVideos, educationVideos],
  );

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
    const feed = feedRef.current;
    if (!feed) return;

    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible || visible.intersectionRatio < 0.5) {
        videoRefs.current.forEach((video) => video.pause());
        setActiveReelId(null);
        setRequestedComedyPlaybackId(null);
        return;
      }

      const nextId = (visible.target as HTMLElement).dataset.reelId;
      if (!nextId) return;
      videoRefs.current.forEach((video, id) => {
        if (id !== nextId) video.pause();
      });
      setPlayBlockedId((current) => current === nextId ? current : null);
      setRequestedComedyPlaybackId((current) => current === nextId ? current : null);
      setActiveReelId(nextId);
    }, { root: feed, threshold: [0, 0.25, 0.5, 0.65, 0.8, 1] });

    feed.querySelectorAll<HTMLElement>("[data-reel-id]").forEach((article) => observer.observe(article));
    return () => {
      observer.disconnect();
      videoRefs.current.forEach((video) => video.pause());
    };
  }, [itemIdsKey]);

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

  async function saveReelOffline(item: (typeof items)[number]) {
    if (!item.mediaSrc) return toast.error("This Reel has no downloadable media file.");
    setSavingOfflineId(item.id);
    try {
      const result = await saveCommuteMedia({
        id: item.id,
        title: item.caption || "NEXORA Reel",
        mediaUrl: item.mediaSrc,
        thumbnailUrl: item.thumbnailSrc ?? null,
        mediaType: "video",
        contentType: "reel",
      });
      window.dispatchEvent(new Event("nexora:offline-pack-updated"));
      toast.success("Reel saved to your Daily Commute Pack (" + (result.item.sizeBytes / 1048576).toFixed(1) + " MB).");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not save this Reel offline.");
    } finally {
      setSavingOfflineId(null);
    }
  }

  function handleBack() {
    goBackOrFallback(
      () => router.history.back(),
      () => { void navigate({ to: "/explore" }); },
      window.history.state,
    );
  }

  if ((loading || comedyLoading || educationLoading) && !items.length && !comedyVideos.length && !educationVideos.length) return <div className="py-16 text-center text-sm text-muted-foreground">Loading Reels…</div>;
  if (error && !items.length && !comedyVideos.length && !educationVideos.length) return <div role="alert" className="py-16 text-center text-sm text-muted-foreground">{error}</div>;
  if (!items.length && !comedyVideos.length && !educationVideos.length) return <div className="mx-auto max-w-md py-16 text-center"><Film className="mx-auto mb-3 h-10 w-10 text-muted-foreground" /><h1 className="font-semibold">No Reels yet</h1><p className="mt-1 text-sm text-muted-foreground">Vertical videos and comedy Shorts will appear here.</p><Link to="/create" className="mt-4 inline-flex rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Create a Reel</Link></div>;

  const ordered = useMemo(
    () => requestedId ? [...items].sort((a, b) => Number(b.id === requestedId) - Number(a.id === requestedId)) : items,
    [items, requestedId],
  );
  const reelSequence = useMemo(
    () => [...ordered.map((item) => item.id), ...comedyVideos.map((video) => "comedy:" + video.provider_id), ...educationVideos.map((video) => "education:" + video.provider_id)],
    [ordered, comedyVideos, educationVideos],
  );
  const activeSequenceIndex = useMemo(
    () => activeReelId ? reelSequence.indexOf(activeReelId) : -1,
    [activeReelId, reelSequence],
  );

  return (
    <main className="fixed inset-0 z-[60] h-[100svh] bg-black text-white">
      <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 pb-4 pt-5">
        {reelSequence.length > 0 && <div className="absolute inset-x-4 top-1 flex gap-1" role="progressbar" aria-label={activeSequenceIndex >= 0 ? `Reel ${activeSequenceIndex + 1} of ${reelSequence.length}` : `Reel feed with ${reelSequence.length} videos`} aria-valuemin={1} aria-valuemax={reelSequence.length} aria-valuenow={activeSequenceIndex >= 0 ? activeSequenceIndex + 1 : 1}>
          {reelSequence.map((id, index) => <span key={id} className={`h-0.5 min-w-0 flex-1 rounded-full transition-colors ${index <= activeSequenceIndex ? "bg-white" : "bg-white/30"}`} />)}
        </div>}
        <button type="button" onClick={handleBack} aria-label="Go back" className="rounded-full bg-black/50 p-2"><ArrowLeft className="h-5 w-5" /></button>
        <span className="rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold">NEXORA REELS</span>
        <Link to="/create" className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold">＋ Create</Link>
      </div>
      <div ref={feedRef} className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain">
        {ordered.map((item, index) => (
          <Fragment key={item.id}>
          <article key={item.id} data-reel-id={item.id} className="relative flex h-[100svh] min-h-[100svh] snap-start snap-always items-center justify-center bg-black">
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
                controls
                loop
                preload={activeReelId === item.id ? "auto" : "none"}
                onPlaybackError={(failedUrl) => {
                  setPlayBlockedId(item.id);
                  void refreshItemUrl(item, "media", failedUrl);
                }}
                onPlay={(event) => {
                  if (activeReelId && activeReelId !== item.id) event.currentTarget.pause();
                  setPlayBlockedId(null);
                  if (user?.id) void recordUserMediaPostImpression(item.id, "reels");
                  const state = watchProgressRef.current.get(item.id) ?? {
                    lastPingSecond: Math.floor(event.currentTarget.currentTime),
                    lastPlaybackSecond: event.currentTarget.currentTime,
                    completionRecorded: false,
                  };
                  state.lastPingSecond = Math.floor(event.currentTarget.currentTime);
                  state.lastPlaybackSecond = event.currentTarget.currentTime;
                  watchProgressRef.current.set(item.id, state);
                }}
                onTimeUpdate={(event) => trackReelWatch(item.id, event.currentTarget)}
                onClick={(event) => handleReelMediaTap(item.id, event.currentTarget)}
                className="h-full w-full object-contain"
              />
            ) : <p className="p-8 text-center">{item.caption}</p>}
            {heartBurstReelId === item.id && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
                <Heart className="h-20 w-20 animate-pop fill-pink-500 text-pink-500 drop-shadow-[0_4px_18px_rgba(236,72,153,0.65)]" />
              </div>
            )}
            <div className="absolute bottom-8 left-4 right-20 z-20 space-y-2 bg-gradient-to-t from-black/70 to-transparent pb-3 pt-10">
              <CreatorFollow ownerId={item.user_id} profile={creatorProfiles[item.user_id ?? ""]} isSelf={user?.id === item.user_id} />
              {user?.id && item.user_id === user.id && <Link to="/dashboard" search={{ postId: item.id }} className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/60 px-3 py-1.5 text-[11px] font-semibold"><BarChart3 className="h-3.5 w-3.5" /> Insights</Link>}
              <CaptionText caption={item.caption || ""} className="text-sm" />
              <p className="text-[11px] text-white/70" title={formatExactDateTime(item.created_at)}>{formatRelativeTime(item.created_at)}</p>
              <p className="flex items-center gap-1 text-[11px] text-white/80"><Eye className="h-3.5 w-3.5" /> {Number(item.view_count ?? 0).toLocaleString()} views · {item.duration_seconds ?? "—"} sec</p>
            </div>
            {playBlockedId === item.id && activeReelId === item.id && (
              <button type="button" onClick={() => {
                const video = videoRefs.current.get(item.id);
                if (!video) return;
                video.muted = false;
                setIsMuted(false);
                videoRefs.current.forEach((reelVideo) => { reelVideo.muted = false; });
                void video.play().then(() => setPlayBlockedId(null)).catch(() => setPlayBlockedId(item.id));
              }} className="absolute inset-0 z-20 grid place-items-center bg-black/25" aria-label="Play Reel with sound">
                <span className="rounded-full bg-black/75 px-5 py-3 text-sm font-semibold text-white ring-1 ring-white/30">Tap to play with sound</span>
              </button>
            )}
            <div className="absolute bottom-24 right-3 z-30 flex flex-col items-center gap-5">
              <button type="button" onClick={() => void toggleLike(item.id)} aria-label={liked.includes(item.id) ? "Unlike Reel" : "Like Reel"} className="flex flex-col items-center gap-1"><Heart className={`h-7 w-7 ${liked.includes(item.id) ? "fill-pink-500 text-pink-500" : "text-white"}`} /><span className="text-[11px]">{Number(likeCounts[item.id] ?? item.like_count ?? 0)}</span></button>
              <button type="button" onClick={() => setCommentsReelId(item.id)} aria-label="Open comments" aria-haspopup="dialog" className="flex flex-col items-center gap-1"><MessageCircle className="h-7 w-7" /><span className="text-[11px]">{Number(commentCounts[item.id] ?? item.comment_count ?? 0)}</span></button>
              <button type="button" onClick={() => void shareReel(item.id, item.caption)} aria-label="Share Reel" className="flex flex-col items-center gap-1"><Share2 className="h-7 w-7" /><span className="text-[11px]">{Number(shareCounts[item.id] ?? item.share_count ?? 0)}</span></button>
              <button type="button" onClick={() => void toggleRepost(item.id)} aria-label="Repost Reel" className={`flex flex-col items-center gap-1 ${reposted.includes(item.id) ? "text-emerald-400" : ""}`}><Repeat2 className="h-7 w-7" /><span className="text-[11px]">{Number(repostCounts[item.id] ?? item.repost_count ?? 0)}</span></button>
              <button type="button" onClick={() => void toggleSave(item.id)} aria-label={saved.includes(item.id) ? "Unsave Reel" : "Save Reel"} className={`flex flex-col items-center gap-1 ${saved.includes(item.id) ? "text-amber-300" : ""}`}><Bookmark className={`h-7 w-7 ${saved.includes(item.id) ? "fill-current" : ""}`} /><span className="text-[11px]">{saved.includes(item.id) ? "Saved" : "Save"}</span></button>
              <button type="button" onClick={() => {
                const nextMuted = !isMuted;
                setIsMuted(nextMuted);
                videoRefs.current.forEach((reelVideo) => { reelVideo.muted = nextMuted; });
              }} aria-label={isMuted ? "Unmute Reel" : "Mute Reel"} className="flex flex-col items-center gap-1">
                {isMuted ? <VolumeX className="h-7 w-7" /> : <Volume2 className="h-7 w-7" />}
                <span className="text-[11px]">{isMuted ? "Muted" : "Sound"}</span>
              </button>
              <button type="button" onClick={() => void saveReelOffline(item)} disabled={savingOfflineId === item.id} aria-label="Save Reel for offline use" className="flex flex-col items-center gap-1 disabled:opacity-50"><Download className="h-7 w-7" /><span className="text-[11px]">{savingOfflineId === item.id ? "Saving" : "Offline"}</span></button>
              <MediaComments postId={item.id} open={commentsReelId === item.id} variant="sheet" onClose={() => setCommentsReelId(null)} onCountChange={(count) => setCommentCounts((current) => ({ ...current, [item.id]: count }))} />
            </div>
          </article>
          {index === 4 && <SponsoredBoostReel />}
          </Fragment>
        ))}
        {comedyVideos.map((video) => {
          const reelId = "comedy:" + video.provider_id;
          const id = getYoutubeId(video.video_url);
          return (
            <article key={reelId} data-reel-id={reelId} className="relative flex h-[100svh] min-h-[100svh] snap-start snap-always items-center justify-center bg-black">
              {activeReelId === reelId && requestedComedyPlaybackId === reelId ? (
                <iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&mute=0&playsinline=1&controls=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(window.location.origin)}
                  title={video.match_label} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              ) : (
                <button type="button" onClick={() => { setActiveReelId(reelId); setRequestedComedyPlaybackId(reelId); }} className="absolute inset-0 grid place-items-center bg-black" aria-label={"Play " + video.match_label}>
                  <img src={video.thumbnail_url || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"} alt="" loading="lazy" className="h-full w-full object-contain" />
                  <span className="absolute grid h-16 w-16 place-items-center rounded-full bg-black/70 text-white ring-1 ring-white/50"><Film className="h-7 w-7" /></span>
                </button>
              )}
              <div className="pointer-events-none absolute bottom-8 left-4 right-20 z-20 space-y-2 bg-gradient-to-t from-black/75 to-transparent pb-3 pt-10">
                <p className="text-xs font-bold text-fuchsia-200">COMEDY · {video.source_name}</p>
                <p className="text-sm font-semibold">{video.match_label}</p>
                <p className="text-[11px] text-white/70">{formatRelativeTime(video.published_at)}</p>
              </div>
              <a href={video.video_url} target="_blank" rel="noopener noreferrer" className="absolute bottom-8 right-4 z-30 rounded-full bg-black/70 px-3 py-2 text-[11px] font-semibold">YouTube</a>
            </article>
          );
        })}
        {educationVideos.map((video) => {
          const reelId = "education:" + video.provider_id;
          const id = getYoutubeId(video.video_url);
          return (
            <article key={reelId} data-reel-id={reelId} className="relative flex h-[100svh] min-h-[100svh] snap-start snap-always items-center justify-center bg-black">
              {activeReelId === reelId && requestedComedyPlaybackId === reelId ? (
                <iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&mute=0&playsinline=1&controls=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(window.location.origin)}
                  title={video.match_label} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              ) : (
                <button type="button" onClick={() => { setActiveReelId(reelId); setRequestedComedyPlaybackId(reelId); }} className="absolute inset-0 grid place-items-center bg-black" aria-label={"Play lesson " + video.match_label}>
                  <img src={video.thumbnail_url || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"} alt="" loading="lazy" className="h-full w-full object-contain" />
                  <span className="absolute grid h-16 w-16 place-items-center rounded-full bg-primary/90 text-white ring-1 ring-white/50"><Film className="h-7 w-7" /></span>
                </button>
              )}
              <div className="pointer-events-none absolute bottom-8 left-4 right-20 z-20 space-y-2 bg-gradient-to-t from-black/75 to-transparent pb-3 pt-10">
                <p className="text-xs font-bold text-cyan-200">EDUCATION · {video.source_name}</p>
                <p className="text-sm font-semibold">{video.match_label}</p>
                <p className="text-[11px] text-white/70">{formatRelativeTime(video.published_at)}</p>
              </div>
            </article>
          );
        })}
      </div>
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
