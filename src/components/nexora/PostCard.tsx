import {
  Bookmark,
  Ban,
  BadgeCheck,
  Heart,
  MessageCircle,
  Send,
  Share2,
  Repeat2,
  Zap,
  Trash2,
  Flag,
  MoreHorizontal,
  EyeOff,
  Volume2,
  VolumeX,
  Maximize2,
  BarChart3,
  Eye,
  Info,
  Users,
  Copy,
  Expand,
  Gauge,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { compact, creatorById, type Post } from "@/features/core/data";
import { useWorkspace } from "@/features/core/workspace";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { blockUser, getBlockedUserIds, unblockUser } from "@/lib/user-blocks";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { useApp } from "@/features/core/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./ui";
import { SceneToAction } from "./SceneToAction";
import { ShareSheet } from "./ShareSheet";
import { sharePost } from "@/lib/social-activity";
import { typeFromTags, visibleTags } from "@/lib/post-types";
import { resolvePostMediaAsset } from "@/lib/post-media-resolver";
import { getFrameAspectRatio, getMediaAspectRatioValue, normalizeMediaFraming } from "@/lib/media-framing";
import { recordUserMediaPostImpression, recordUserMediaPostView } from "@/lib/post-views";
import type { CreatorAnalyticsSource } from "@/lib/creator-analytics";
import { formatRelativeTime, formatExactDateTime } from "@/lib/format-relative-time";
import { profilePathForUser } from "@/lib/profile-navigation";
import { shouldLikeOnDoubleTap } from "@/lib/feed-card-interactions";
import { getRecommendationReasons } from "@/lib/recommendation-explanation";
import { CaptionField, CaptionText, isCaptionWithinHashtagLimit, isCaptionWithinLimit } from "@/components/nexora/CaptionExperience";
import { CollabCoauthorLine } from "@/components/nexora/CollabCoauthorLine";
import { CollabManagerDialog } from "@/components/nexora/CollabManagerDialog";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";
import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import {
  registerFeedVideo,
  requestFeedVideoPlayback,
  setFeedVideoReducedMotion,
  updateFeedVideoVisibility,
} from "@/lib/feed-video-playback";

export function PostCard({ post, analyticsSource = "unknown" }: { post: Post; analyticsSource?: CreatorAnalyticsSource }) {
  const { liked, saved, reposted, toggleLike, toggleSave, repost, deletePost, addComment, passport } =
    useApp();
  const fallbackCreator = creatorById(post.creatorId);
  const c = {
    name: post.creatorId === "me" ? passport.name : post.creatorName ?? fallbackCreator.name,
    handle: post.creatorId === "me" ? passport.handle : post.creatorHandle ?? "",
    avatarUrl: post.creatorAvatarUrl ?? (post.creatorId === "me" ? passport.avatarUrl ?? null : null),
    hue: fallbackCreator.hue,
    verified: post.creatorId === "me" ? false : fallbackCreator.verified,
  };
  const { muted, toggleMute } = useWorkspace();
  const { user } = useSession();
  const socialGraph = useSocialGraph(post.creatorId === "me" ? "" : post.creatorId, { includeCounts: false });
  const [safety, setSafety] = useState(false);
  const [creatorBlocked, setCreatorBlocked] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const confirm = useNexoraConfirm();
  useEffect(() => {
    if (!safety || !user?.id || post.creatorId === "me") return;
    let active = true;
    void getBlockedUserIds().then((ids) => {
      if (active) setCreatorBlocked(ids.includes(post.creatorId));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [safety, user?.id, post.creatorId]);

  const toggleCreatorBlock = async () => {
    if (!user) {
      toast.error("Sign in to block an account.");
      return;
    }
    const shouldBlock = !creatorBlocked;
    if (shouldBlock) {
      const accepted = await confirm({
        title: "Block this account?",
        description: "Their posts will be hidden from your Home, Reels and Videos feeds, and new direct messages will be blocked. This does not yet disable every interaction on profile or comment surfaces. Existing messages remain visible. You can unblock them in Settings.",
        confirmLabel: "Block account",
      });
      if (!accepted) return;
    }
    setBlockBusy(true);
    try {
      const ids = shouldBlock ? await blockUser(post.creatorId) : await unblockUser(post.creatorId);
      setCreatorBlocked(ids.includes(post.creatorId));
      setSafety(false);
      toast.success(shouldBlock ? "Account blocked. Their posts are hidden from your main feeds." : "Account unblocked.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update blocked accounts.");
    } finally {
      setBlockBusy(false);
    }
  };
  const [collabManagerOpen, setCollabManagerOpen] = useState(false);
  const [collabRefreshKey, setCollabRefreshKey] = useState(0);
  const [collabMembershipId, setCollabMembershipId] = useState<string | null>(null);
  const [reason, setReason] = useState("Spam");
  const mediaSources = useMemo(() => {
    if (post.mediaItems?.length) {
      return post.mediaItems.map((item) =>
        item.src
        ?? (item.storage_path && /^https?:\/\//i.test(item.storage_path) ? item.storage_path : undefined)
        ?? (item.is_cover && post.image?.startsWith("http") ? post.image : undefined)
      );
    }
    if (!post.image) return [];
    try {
      const parsed = JSON.parse(post.image);
      return Array.isArray(parsed)
        ? parsed.filter((value): value is string => typeof value === "string" && /^https?:\/\//i.test(value))
        : [post.image];
    } catch {
      return [post.image];
    }
  }, [post.image, post.mediaItems]);
  const [activeSlide, setActiveSlide] = useState(0);
  const activeMediaItem = post.mediaItems?.[activeSlide];
  useEffect(() => setActiveSlide(0), [post.id]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const framing = normalizeMediaFraming({
      focalX: activeMediaItem?.focal_x ?? post.focalX,
      focalY: activeMediaItem?.focal_y ?? post.focalY,
      zoom: activeMediaItem?.zoom ?? post.zoom,
    });
    video.style.objectPosition = framing.focalX + "% " + framing.focalY + "%";
    video.style.transform = "scale(" + framing.zoom + ")";
  }, [activeSlide, activeMediaItem?.focal_x, activeMediaItem?.focal_y, activeMediaItem?.zoom, post.focalX, post.focalY, post.zoom]);
  const mediaSource = mediaSources[Math.min(activeSlide, Math.max(0, mediaSources.length - 1))];
  const activeMediaType = activeMediaItem?.media_type ?? post.mediaType;
  const [refreshedMediaUrl, setRefreshedMediaUrl] = useState<string | undefined>();
  const attemptedRefresh = useRef(new Set<string>());
  const videoRef = useRef<HTMLVideoElement>(null);
  const completionRecorded = useRef(false);
  const lastWatchPingSecond = useRef(0);
  const lastPlaybackSecond = useRef(0);
  const cardRef = useRef<HTMLElement>(null);
  const videoMountRef = useRef<HTMLDivElement>(null);
  const [videoVisible, setVideoVisible] = useState(false);
  const isDbPost = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(post.id);
  const [videoMuted, setVideoMuted] = useState(true);
  const [photoInspectOpen, setPhotoInspectOpen] = useState(false);
  const [contrastLens, setContrastLens] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5>(1);
  useEffect(() => {
    let active = true;
    const targetPostId = post.mediaPostId || post.id;
    if (!user?.id || post.creatorId === "me" || !/^[0-9a-f-]{36}$/i.test(targetPostId)) { setCollabMembershipId(null); return; }
    void (supabase as any).from("user_media_post_collaborators").select("id")
      .eq("post_id", targetPostId).eq("collaborator_id", user.id).eq("status", "accepted").maybeSingle()
      .then(({ data, error }: { data: { id: string } | null; error: unknown }) => {
        if (active) setCollabMembershipId(error ? null : data?.id ?? null);
      });
    return () => { active = false; };
  }, [post.mediaPostId, post.id, post.creatorId, user?.id]);
  useEffect(() => {
    setRefreshedMediaUrl(undefined);
    const item = activeMediaItem;
    const targetPostId = post.mediaPostId || post.id;
    if (!item?.storage_path || item.src || item.storage_provider === "r2") return;
    let active = true;
    void resolvePostMediaAsset({
      postId: targetPostId,
      asset: "media",
      value: item.storage_path,
      storageKey: item.storage_path,
      provider: "supabase",
      expiresIn: 3600,
    }).then((freshUrl) => {
      if (active && freshUrl) setRefreshedMediaUrl(freshUrl);
    });
    return () => { active = false; };
  }, [post.id, post.mediaPostId, activeSlide, activeMediaItem?.storage_path, activeMediaItem?.src, activeMediaItem?.storage_provider]);

  const displayedMediaSource = refreshedMediaUrl ?? mediaSource;
  const activeFrameRatio = activeMediaItem?.frame_ratio ?? post.frameRatio;
  const mediaFrameRatio = useMemo(
    () => activeFrameRatio && activeFrameRatio !== "original"
      ? getFrameAspectRatio(activeFrameRatio as any, getMediaAspectRatioValue(post.aspectRatio))
      : getMediaAspectRatioValue(post.aspectRatio),
    [activeFrameRatio, post.aspectRatio],
  );
  const refreshMediaUrl = async (failedUrl: string) => {
    if (!post.mediaPostId || !failedUrl) return;
    if (attemptedRefresh.current.has(failedUrl)) return;
    attemptedRefresh.current.add(failedUrl);
    const freshUrl = await resolvePostMediaAsset({ postId: post.mediaPostId, asset: "media", value: activeMediaItem?.storage_path ?? post.image, storageKey: activeMediaItem?.storage_path ?? post.mediaStorageKey, provider: (activeMediaItem?.storage_provider as "supabase" | "r2" | undefined) ?? post.mediaStorageProvider, expiresIn: 3600 });
    if (freshUrl && freshUrl !== failedUrl) setRefreshedMediaUrl(freshUrl);
  };
  useEffect(() => {
    if (!activeMediaType?.startsWith("video/")) return;
    const target = videoMountRef.current;
    if (!target) return;
    if (typeof IntersectionObserver === "undefined") {
      setVideoVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      setVideoVisible(Boolean(entry?.isIntersecting));
    }, { threshold: 0.05, rootMargin: "240px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [post.id, activeMediaType, displayedMediaSource]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoVisible) return;
    const unregister = registerFeedVideo(video, videoMuted);
    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    setFeedVideoReducedMotion(Boolean(motionQuery?.matches));
    const handleMotionChange = (event: MediaQueryListEvent) => {
      setFeedVideoReducedMotion(event.matches);
    };
    motionQuery?.addEventListener?.("change", handleMotionChange);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateFeedVideoVisibility(video, entry.isIntersecting ? entry.intersectionRatio : 0, videoMuted);
    }, { threshold: [0, 0.55, 0.7, 1] });
    observer?.observe(video);
    return () => {
      observer?.disconnect();
      motionQuery?.removeEventListener?.("change", handleMotionChange);
      unregister();
    };
  }, [displayedMediaSource, videoMuted, videoVisible]);


  useEffect(() => {
    const card = cardRef.current;
    // PostCard can be backed by the canonical user_media_posts row even when
    // its presentation-level post id differs from the media row id.
    const trackedPostId = post.mediaPostId || post.id;
    const isTrackableId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trackedPostId);
    if (!card || !user?.id || !isTrackableId || activeMediaType?.startsWith("video/") || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let recorded = false;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.55 && !recorded && !timer) {
        timer = setTimeout(() => {
          recorded = true;
          timer = undefined;
          void recordUserMediaPostView(trackedPostId, analyticsSource);
          void recordUserMediaPostImpression(trackedPostId, analyticsSource);
        }, 1200);
      } else if ((!entry.isIntersecting || entry.intersectionRatio < 0.55) && timer) {
        clearTimeout(timer);
        timer = undefined;
      }
    }, { threshold: [0, 0.55, 1] });
    observer.observe(card);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [post.id, post.mediaPostId, activeMediaType, analyticsSource, user?.id]);

  const isHomeFeed = analyticsSource === "home_feed";
  const isLiked = liked.has(post.id);
  const isSaved = saved.has(post.id);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [videoEnded, setVideoEnded] = useState(false);
  const heartBurstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTap = useRef(0);
  const triggerHeartBurst = () => {
    if (shouldLikeOnDoubleTap(isLiked)) toggleLike(post.id);
    setShowHeartBurst(true);
    if (heartBurstTimer.current) clearTimeout(heartBurstTimer.current);
    heartBurstTimer.current = setTimeout(() => setShowHeartBurst(false), 650);
  };
  const handleMediaDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button") || Date.now() - lastTouchTap.current < 500) return;
    triggerHeartBurst();
  };
  const mediaTouchStart = useRef<{ x: number; y: number } | null>(null);
  const handleMediaTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) {
      mediaTouchStart.current = null;
      return;
    }
    const touch = event.touches[0];
    mediaTouchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const handleMediaTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) {
      mediaTouchStart.current = null;
      return;
    }
    const start = mediaTouchStart.current;
    mediaTouchStart.current = null;
    const touch = event.changedTouches[0];
    if (start && touch && mediaSources.length > 1) {
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      if (Math.abs(deltaX) >= 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        setActiveSlide((current) => Math.max(0, Math.min(mediaSources.length - 1, current + (deltaX < 0 ? 1 : -1))));
        lastTouchTap.current = Date.now();
        return;
      }
    }
    const now = Date.now();
    if (now - lastTouchTap.current < 320) {
      event.preventDefault();
      triggerHeartBurst();
      lastTouchTap.current = now;
    } else lastTouchTap.current = now;
  };
  useEffect(() => () => {
    if (heartBurstTimer.current) clearTimeout(heartBurstTimer.current);
  }, []);
  const [showComments, setShowComments] = useState(false);
  const [showRecommendationInfo, setShowRecommendationInfo] = useState(false);
  const [draft, setDraft] = useState("");
  const [scene, setScene] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editedCaption, setEditedCaption] = useState(post.caption);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBump, setShareBump] = useState(0);
  const [notInterested, setNotInterested] = useState(false);
  const recommendationReasons = getRecommendationReasons(post, passport.interests ?? [], socialGraph.isFollowing);
  const contentType = useMemo(() => typeFromTags(post.tags ?? []), [post.tags]);
  const typeLabel =
    contentType === "ad"
      ? "Sponsored"
      : contentType === "story"
        ? "Story"
        : contentType === "carousel"
          ? "Carousel"
          : post.kind === "short"
            ? "Reel"
            : post.kind === "video" || activeMediaType?.startsWith("video/")
              ? "Video"
              : "Post";

  // Count a share only once per person per post, so tapping Share again does not inflate it.
  const countShare = async () => {
    if (!user || !isDbPost) return;
    const key = `nx.shared.${user.id}`;
    let done: string[] = [];
    try {
      done = JSON.parse(localStorage.getItem(key) ?? "[]");
    } catch {
      done = [];
    }
    if (done.includes(post.id)) return;
    try {
      localStorage.setItem(key, JSON.stringify([...done, post.id].slice(-500)));
    } catch {
      /* storage unavailable: still count this one */
    }
    try {
      await sharePost(post.id);
      setShareBump(1);
    } catch {
      toast.error("The share count could not be updated.");
    }
  };

  const markNotInterested = async () => {
    if (!user?.id) {
      toast.error("Sign in to personalise your feed.");
      return;
    }
    const targetPostId = post.mediaPostId || post.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetPostId)) {
      toast.error("This post cannot be used to personalise your feed yet.");
      return;
    }
    const { error } = await (supabase as any).rpc("mark_nexora_not_interested", {
      p_post_id: targetPostId,
    });
    if (error) {
      console.error("Not interested feedback failed:", error);
      toast.error("Could not update your feed preferences.");
      return;
    }
    setNotInterested(true);
    window.dispatchEvent(new CustomEvent("nexora:discovery-feedback", { detail: { postIds: [targetPostId, post.id] } }));
    toast.success("We'll show you less content like this across Explore, Reels and Videos.");
  };

  const collabPostId = post.mediaPostId || post.id;
  const canManageCollabs = post.creatorId === "me" && Boolean(user?.id) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(collabPostId);
  const creatorProfileUserId = post.creatorId === "me" ? user?.id : post.creatorId;
  const creatorProfileLink = profilePathForUser(creatorProfileUserId);
  const header = (
    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
      {creatorProfileLink ? (
        <Link to="/u/$userId" reloadDocument params={{ userId: creatorProfileUserId! }} search={{ post: "" }} className="shrink-0" aria-label="Open creator profile">
          <Avatar name={c.name} hue={c.hue} src={c.avatarUrl} size={38} storyUserId={creatorProfileUserId} />
        </Link>
      ) : (
        <span className="shrink-0" aria-label="Creator profile unavailable">
          <Avatar name={c.name} hue={c.hue} src={c.avatarUrl} size={38} storyUserId={creatorProfileUserId} />
        </span>
      )}
      {creatorProfileLink ? (
        <Link to="/u/$userId" reloadDocument params={{ userId: creatorProfileUserId! }} search={{ post: "" }} className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1 truncate text-sm font-semibold"
            aria-label={typeLabel + " by " + c.name + " at " + post.createdAt}>
            <span className="truncate">{c.name}</span>
            {c.verified && <BadgeCheck className="h-4 w-4 shrink-0 text-accent" aria-label="Verified" />}
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            <span className="truncate text-xs font-normal text-muted-foreground">@{c.handle}</span>
          </p>
        </Link>
      ) : (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{c.name}</p>
          <p className="text-xs text-muted-foreground">Profile details unavailable</p>
        </div>
      )}
      {user?.id && post.creatorId !== "me" && (
        <Button size="sm" variant={socialGraph.isFollowing ? "outline" : "default"} disabled={socialGraph.loading}
          onClick={() => void socialGraph.toggleFollow()} className="h-7 shrink-0 rounded-full border-cyan-300/70 bg-cyan-300/10 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-300 hover:text-slate-950">
          {socialGraph.isFollowing ? "Following" : socialGraph.isPending ? "Requested" : "Follow"}
        </Button>
      )}
      <span className="shrink-0 text-xs text-muted-foreground" title={formatExactDateTime(post.createdAt)}>{formatRelativeTime(post.createdAt)}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Post actions"><MoreHorizontal className="h-5 w-5" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {post.creatorId === "me" ? <>
            <DropdownMenuItem onSelect={() => { window.location.href = `/dashboard?postId=${encodeURIComponent(post.id)}`; }}><BarChart3 className="mr-2 h-4 w-4" />View insights</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setEditing(true)}>Edit post</DropdownMenuItem>
            {canManageCollabs && <DropdownMenuItem onSelect={() => setCollabManagerOpen(true)}><Users className="mr-2 h-4 w-4" />Manage collaborators</DropdownMenuItem>}
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => { void confirm({ title: "Delete this post?", description: "This permanently removes the post and its interactions from NEXORA. This action cannot be undone.", confirmLabel: "Delete post" }).then((accepted) => { if (accepted) void deletePost(post.id); }); }}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
          </> : <>
            {collabMembershipId && <DropdownMenuItem onSelect={async () => {
              const { error } = await (supabase as any).from("user_media_post_collaborators").delete().eq("id", collabMembershipId).eq("collaborator_id", user?.id);
              if (error) { toast.error("Could not remove yourself from this collaboration."); return; }
              setCollabMembershipId(null);
              setCollabRefreshKey((value) => value + 1);
              toast.success("You left the collaboration.");
            }}><Users className="mr-2 h-4 w-4" />Remove me as collaborator</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => void markNotInterested()}>
              <EyeOff className="mr-2 h-4 w-4" />Not interested
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setShowRecommendationInfo(true)}>
              <Info className="mr-2 h-4 w-4" />Why you’re seeing this
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSafety(true)}>Follow, mute or report</DropdownMenuItem>
          </>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setScene(true)}><Zap className="mr-2 h-4 w-4" />Act on this post</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const actions = (
    <div data-testid="nexora-creator-dock" className="nexora-interaction-rail flex w-full min-w-0 items-center gap-1 overflow-x-auto rounded-[15px] border border-[rgba(148,175,255,0.22)] bg-[rgba(15,20,40,0.94)] px-1.5 py-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <DockAction label="Resonate" count={post.likes} active={isLiked} tone="like" onClick={() => toggleLike(post.id)}>
        <Heart className={cn("h-[17px] w-[17px]", isLiked && "fill-current")} />
      </DockAction>
      <DockAction label="Echo" count={post.comments.length} tone="cyan" onClick={() => setShowComments(true)}>
        <MessageCircle className="h-[17px] w-[17px]" />
      </DockAction>
      <DockAction label="Amplify" count={post.reposts ?? 0} active={reposted.has(post.id)} disabled={reposted.has(post.id)} tone="cyan" onClick={() => repost(post.id)}>
        <Repeat2 className="h-[17px] w-[17px]" />
      </DockAction>
      <DockAction label="Beam" count={post.shares + shareBump} tone="violet" onClick={() => setShareOpen(true)}>
        <Share2 className="h-[17px] w-[17px]" />
      </DockAction>
      <DockAction label="Scan" count={post.views ?? 0} tone="muted" onClick={() => toast.message((post.views ?? 0).toLocaleString() + " views")}>
        <Eye className="h-[17px] w-[17px]" />
      </DockAction>
      <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-white/15" />
      <button type="button" onClick={() => toggleSave(post.id)} aria-pressed={isSaved} aria-label={isSaved ? "Remove from Vault" : "Save to Vault"} title={isSaved ? "Saved to Vault" : "Vault"}
        className={cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[11px] px-2 text-xs font-semibold text-slate-200 transition hover:bg-amber-400/10 hover:text-amber-300", isSaved && "bg-amber-400/15 text-amber-300")}>
        <Bookmark className={cn("h-[17px] w-[17px]", isSaved && "fill-current")} />
        <span className="hidden sm:inline">Vault</span>
      </button>
      <button type="button" onClick={() => {
        if (activeMediaType?.startsWith("video/")) {
          const target = videoRef.current?.parentElement;
          if (target?.requestFullscreen) void target.requestFullscreen().catch(() => toast.error("Full-screen viewing is unavailable."));
          else toast.error("Full-screen viewing is not supported by this browser.");
        } else setPhotoInspectOpen(true);
      }} aria-label="Expand media" title="Expand"
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[11px] px-2 text-xs font-semibold text-slate-200 transition hover:bg-cyan-400/10 hover:text-cyan-200">
        <Maximize2 className="h-[17px] w-[17px]" />
        <span className="hidden sm:inline">Expand</span>
      </button>
      <button type="button" onClick={() => setScene(true)} aria-label="Open Lens Tray" title="Lens Tray"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-slate-300 transition hover:bg-white/10 hover:text-white">
        <MoreHorizontal className="h-[19px] w-[19px]" />
      </button>
    </div>
  );

  if (notInterested) return null;

  return (
    <article ref={cardRef} data-testid="uploaded-post-card" className={cn("media-feed-item relative w-full min-w-0 max-w-full overflow-hidden rounded-[22px] border border-[rgba(148,175,255,0.20)] bg-[#0c1020] shadow-[0_16px_40px_rgba(0,0,0,0.45)]", isHomeFeed && "sm:rounded-[22px]")}>
      <div className={cn(isHomeFeed ? "px-3 py-3 sm:p-4 sm:pb-3" : "p-4 pb-3")}>{header}</div>
      {canManageCollabs && user?.id && <CollabManagerDialog postId={collabPostId} userId={user.id} open={collabManagerOpen} onOpenChange={setCollabManagerOpen} onChanged={() => setCollabRefreshKey((value) => value + 1)} />}
      <CollabCoauthorLine postId={collabPostId} currentUserId={user?.id} refreshKey={collabRefreshKey} />
      {activeMediaType?.startsWith("video/") ? (
        <div ref={videoMountRef} onDoubleClick={handleMediaDoubleClick} onTouchStart={handleMediaTouchStart} onTouchEnd={handleMediaTouchEnd} className="relative w-full overflow-hidden rounded-[16px] border border-cyan-300/25 bg-muted" style={{
          backgroundColor: post.dominantColor || "#171717",
          aspectRatio: activeFrameRatio && activeFrameRatio !== "original" ? mediaFrameRatio ?? "16 / 9" : post.kind === "short" ? "9 / 16" : mediaFrameRatio ?? "16 / 9",
          width: "100%",
          maxWidth: "100%",
          marginInline: "auto",
          maxHeight: "78dvh",
        }}>
          {mediaSources.length > 1 && <div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/75 px-3 py-1.5 text-xs text-white"><button type="button" aria-label="Previous carousel slide" disabled={activeSlide===0} onClick={()=>setActiveSlide((value)=>Math.max(0,value-1))}>‹</button><span>{activeSlide+1} / {mediaSources.length}</span><button type="button" aria-label="Next carousel slide" disabled={activeSlide>=mediaSources.length-1} onClick={()=>setActiveSlide((value)=>Math.min(mediaSources.length-1,value+1))}>›</button></div>}
          <span aria-hidden="true" className="pointer-events-none absolute left-2 top-2 z-20 h-[18px] w-[18px] rounded-tl-md border-l-2 border-t-2 border-cyan-300/80" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-2 z-20 h-[18px] w-[18px] rounded-br-md border-b-2 border-r-2 border-cyan-300/80" />
          {post.kind === "short" ? (
            <Link to="/reels" search={{ post: post.mediaPostId || post.id }} aria-label="Open Reel full screen" title="Open full-screen Reel" className="absolute right-3 top-3 z-40 grid h-9 w-9 place-items-center rounded-full border border-white/35 bg-black/45 text-white shadow-lg backdrop-blur-md"><Maximize2 className="h-4 w-4" /></Link>
          ) : (
            <Link to="/videos" search={{ post: post.mediaPostId || post.id, libraryFilter: "All" }} aria-label="Open video full screen" title="Open full-screen video" className="absolute right-3 top-3 z-40 grid h-9 w-9 place-items-center rounded-full border border-white/35 bg-black/45 text-white shadow-lg backdrop-blur-md"><Maximize2 className="h-4 w-4" /></Link>
          )}
          {videoVisible && displayedMediaSource ? (
            <NexoraVideoPlayer
              ref={videoRef}
              videoUrl={displayedMediaSource}
              posterUrl={post.thumbnailUrl}
              isActive={false}
              autoPlay={false}
              muted={videoMuted}
              showMuteButton={false}
              showEndOverlay={false}
              controls
              playbackRate={playbackRate}
              loop={post.kind !== "short"}
              preload="none"
              onPlay={(event) => {
                setVideoEnded(false);
                if (user?.id) { void recordUserMediaPostView(post.mediaPostId || post.id, analyticsSource); void recordUserMediaPostImpression(post.mediaPostId || post.id, analyticsSource); }
                lastWatchPingSecond.current = Math.floor(event.currentTarget.currentTime);
                lastPlaybackSecond.current = event.currentTarget.currentTime;
              }}
              onTimeUpdate={(event) => {
                const video = event.currentTarget;
                const trackedPostId = post.mediaPostId || post.id;
                const trackable = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trackedPostId);
                const currentSecond = Math.floor(video.currentTime);
                if (user?.id && trackable && lastPlaybackSecond.current > 5 && currentSecond < 1) {
                  void (supabase as any).rpc("record_nexora_post_watch", {
                    p_post_id: trackedPostId, p_watch_seconds: 0, p_replay_count: 1, p_completed: false,
                  });
                  lastWatchPingSecond.current = 0;
                }
                const watchDelta = currentSecond - lastWatchPingSecond.current;
                if (user?.id && trackable && watchDelta >= 10 && watchDelta <= 15) {
                  lastWatchPingSecond.current = currentSecond;
                  void (supabase as any).rpc("record_nexora_post_watch", {
                    p_post_id: trackedPostId, p_watch_seconds: watchDelta, p_replay_count: 0, p_completed: false,
                  });
                } else if (watchDelta > 15) {
                  lastWatchPingSecond.current = currentSecond;
                }
                if (!completionRecorded.current && user?.id && trackable && video.duration > 0 && video.currentTime >= video.duration * 0.9) {
                  completionRecorded.current = true;
                  void (supabase as any).rpc("record_nexora_post_watch", {
                    p_post_id: trackedPostId, p_watch_seconds: 0, p_replay_count: 0, p_completed: true,
                  });
                  void (supabase as any).rpc("record_nexora_post_completion", { p_post_id: trackedPostId });
                }
                lastPlaybackSecond.current = video.currentTime;
              }}
              onPlaybackError={refreshMediaUrl}
              onEnded={() => { if (post.kind === "short") setVideoEnded(true); }}
              onClick={(event) => {
                const video = event.currentTarget;
                if (video.paused) requestFeedVideoPlayback(video, videoMuted);
                else video.pause();
              }}
              className={cn("block w-full", activeFrameRatio && activeFrameRatio !== "original" ? "h-full" : "h-auto max-h-[78svh]")}
            />
          ) : post.thumbnailUrl ? (
            <NexoraMediaThumbnail src={post.thumbnailUrl} cacheKey={`media-poster:${(post.thumbnailUrl || "").split("?")[0]}`} alt={post.caption || "Video preview"} fallbackLabel={post.caption || "Video preview"} loading="lazy"
              className={cn("block w-full", post.frameRatio && post.frameRatio !== "original" ? "h-full" : "h-auto max-h-[78svh]")}
              style={{
                objectFit: post.frameRatio && post.frameRatio !== "original" ? "cover" : "contain",
                objectPosition: (normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).focalX + "% ") + normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).focalY + "%",
                transform: "scale(" + normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).zoom + ")",
              }}
            />
          ) : (
            <div className="grid min-h-48 w-full place-items-center text-xs text-muted-foreground">Video preview</div>
          )}
          <div className="absolute left-3 top-3 z-10 flex items-center gap-1.5">
            <button type="button" onClick={() => setPlaybackRate((rate) => rate === 1 ? 1.5 : 1)} aria-label="Change playback speed" className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/60 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur"><Gauge className="h-3.5 w-3.5" />{playbackRate}×</button>
            {post.kind === "short" && <span className="rounded-full border border-white/20 bg-black/55 px-2.5 py-1.5 text-[10px] font-bold text-white">REEL</span>}
          </div>
          <button type="button" onClick={() => setVideoMuted((muted) => !muted)}
            aria-label={videoMuted ? "Unmute video" : "Mute video"}
            className="feed-video-mute-control absolute bottom-3 right-3 grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-black/75 text-white shadow-lg backdrop-blur focus-visible:ring-2 focus-visible:ring-white">
            {videoMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          {showHeartBurst && <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center text-white drop-shadow-lg"><Heart className="h-20 w-20 animate-pop fill-white/90" /></div>}
          {videoEnded && post.kind === "short" && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 p-5 text-center text-white backdrop-blur-sm"><p className="text-lg font-semibold">You’ve reached the end</p><button type="button" onClick={() => { window.location.href = "/reels"; }} className="rounded-full bg-white px-5 py-2 text-sm font-semibold text-black">Watch more reels</button><button type="button" onClick={() => { const video = videoRef.current; if (video) { video.currentTime = 0; requestFeedVideoPlayback(video, videoMuted); } }} className="rounded-full border border-white/70 px-5 py-2 text-sm font-medium">Watch again</button></div>}
          {post.kind === "short" && (
            <button type="button" onClick={() => { window.location.href = "/reels?post=" + encodeURIComponent(post.id); }}
              aria-label="Open Reel full screen"
              className="absolute bottom-3 right-16 grid h-10 w-10 place-items-center rounded-full bg-black/65 text-white backdrop-blur">
              <Maximize2 className="h-5 w-5" />
            </button>
          )}
        </div>
      ) : displayedMediaSource ? (
        <div onDoubleClick={handleMediaDoubleClick} onTouchStart={handleMediaTouchStart} onTouchEnd={handleMediaTouchEnd} className="relative w-full overflow-hidden rounded-[16px] border border-cyan-300/30 bg-[#f5f0f6] shadow-[inset_0_0_0_1px_rgba(34,211,238,0.08)]" style={{
          backgroundColor: post.dominantColor || "#171717",
          aspectRatio: mediaFrameRatio ?? undefined,
          width: "100%",
          maxWidth: "100%",
          marginInline: "auto",
          maxHeight: "78svh",
        }}>
          <div className="pointer-events-none absolute inset-0 z-[1] opacity-40" aria-hidden="true" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.16) .7px, transparent .7px)", backgroundSize: "18px 18px", maskImage: "linear-gradient(135deg, black, transparent 68%)" }} />
          <span aria-hidden="true" className="pointer-events-none absolute left-2 top-2 z-[2] h-[18px] w-[18px] rounded-tl-md border-l-2 border-t-2 border-cyan-300/80" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-2 z-[2] h-[18px] w-[18px] rounded-br-md border-b-2 border-r-2 border-cyan-300/80" />
          <NexoraMediaThumbnail src={displayedMediaSource} cacheKey={`media-image:${(displayedMediaSource || "").split("?")[0]}`} onError={() => void refreshMediaUrl(displayedMediaSource)}
            alt={post.caption} loading="lazy"
            className={cn("relative z-0 block w-full transition-[filter] duration-200", activeFrameRatio && activeFrameRatio !== "original" ? "h-full" : "h-auto max-h-[78dvh]", contrastLens && "contrast-[1.22] brightness-[0.94]")}
            style={{
              objectFit: post.frameRatio && post.frameRatio !== "original" ? "cover" : "contain",
              objectPosition: (normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).focalX + "% ") + normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).focalY + "%",
              transform: "scale(" + normalizeMediaFraming({ focalX: activeMediaItem?.focal_x ?? post.focalX, focalY: activeMediaItem?.focal_y ?? post.focalY, zoom: activeMediaItem?.zoom ?? post.zoom }).zoom + ")",
            }} />
          {mediaSources.length > 1 && <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/75 px-3 py-1.5 text-xs text-white"><button type="button" aria-label="Previous carousel slide" disabled={activeSlide===0} onClick={()=>setActiveSlide((value)=>Math.max(0,value-1))}>‹</button><span>{activeSlide+1} / {mediaSources.length}</span><button type="button" aria-label="Next carousel slide" disabled={activeSlide>=mediaSources.length-1} onClick={()=>setActiveSlide((value)=>Math.min(mediaSources.length-1,value+1))}>›</button></div>}
          <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-white/20 bg-[rgba(8,12,24,0.82)] p-1 shadow-lg backdrop-blur-xl"><button type="button" onClick={() => setContrastLens((value) => !value)} aria-pressed={contrastLens} aria-label={contrastLens ? "Turn contrast lens off" : "Turn contrast lens on"} title="Contrast lens" className={cn("grid h-8 w-8 place-items-center rounded-full text-white transition hover:bg-white/10", contrastLens && "bg-cyan-300/20 text-cyan-200")}><span className="text-base leading-none">◐</span></button><button type="button" onClick={() => setPhotoInspectOpen(true)} aria-label="Inspect photo" title="Inspect photo" className="grid h-8 w-8 place-items-center rounded-full text-white transition hover:bg-white/10"><Expand className="h-4 w-4" /></button></div>
          {showHeartBurst && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-white drop-shadow-lg"><Heart className="h-20 w-20 animate-pop fill-white/90" /></div>}
        </div>
      ) : post.mediaPending && activeMediaType ? (
        <div className="grid w-full place-items-center rounded-[16px] border border-cyan-300/20 bg-[#111827] text-xs text-slate-300"
          style={{ aspectRatio: mediaFrameRatio ?? (post.kind === "short" ? "9 / 16" : "4 / 5"), minHeight: "12rem", maxHeight: "78svh" }}>
          {post.thumbnailUrl ? <NexoraMediaThumbnail src={post.thumbnailUrl} cacheKey={`media-pending:${post.id}`} alt={post.caption || "Media preview"} fallbackLabel="Loading media…" loading="eager" className="h-full w-full object-contain" /> : "Loading media…"}
        </div>
      ) : activeMediaType ? (
        <div className="grid w-full place-items-center rounded-[16px] border border-white/10 bg-[#111827] text-xs text-slate-400"
          style={{ aspectRatio: mediaFrameRatio ?? (post.kind === "short" ? "9 / 16" : "4 / 5"), minHeight: "12rem", maxHeight: "78svh" }}>
          Media preview unavailable
        </div>
      ) : null}
      <div className={cn("space-y-2", isHomeFeed ? "px-3 py-3 sm:p-4 sm:pt-3" : "p-4 pt-3")}>
        {actions}
        <CaptionText caption={post.caption} className={cn("leading-relaxed", !post.image && "text-lg font-medium")} />
        {post.creatorId === "me" && (
          <p className="text-xs text-warning">
            {post.audience === "private"
              ? "Only me · excluded from discovery"
              : "Public · visible on NEXORA"}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {visibleTags(post.tags ?? []).map((t) => (
            <span key={t} className="text-xs text-accent">
              #{t}
            </span>
          ))}
        </div>
      </div>
      <Dialog open={photoInspectOpen} onOpenChange={setPhotoInspectOpen}>
        <DialogContent className="max-h-[94dvh] w-[calc(100%-1rem)] max-w-6xl overflow-hidden border-white/10 bg-black/95 p-2">
          <DialogTitle className="sr-only">Photo preview</DialogTitle>
          <img src={displayedMediaSource} alt={post.caption || "Uploaded photo"} className="max-h-[88dvh] w-full rounded-xl object-contain" />
          <div className="flex justify-end px-2 pb-1"><Button variant="outline" size="sm" onClick={() => { if (!navigator.clipboard?.writeText) { toast.error("Clipboard access is unavailable."); return; } void navigator.clipboard.writeText(post.caption || "").then(() => toast.success("Caption copied."), () => toast.error("Could not copy caption.")); }}><Copy className="mr-2 h-4 w-4" />Copy caption</Button></div>
        </DialogContent>
      </Dialog>
      <Dialog open={showComments} onOpenChange={setShowComments}>
        <DialogContent className="flex max-h-[88svh] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-0 overflow-hidden p-0">
          <div className="shrink-0 border-b px-5 py-4">
            <DialogTitle>Comments</DialogTitle>
            <p className="mt-1 text-xs text-muted-foreground">Join the conversation.</p>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4" role="region" aria-label="Post comments" aria-live="polite">
            {post.comments.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No comments yet — start the conversation.</p>
            ) : post.comments.map((k) => (
              <div key={k.id} className="flex items-start gap-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="break-words text-sm"><span className="font-semibold">@{k.author}</span> {k.text}</p>
                  {k.createdAt && <p className="text-xs text-muted-foreground">{new Date(k.createdAt).toLocaleString()}</p>}
                </div>
                {user && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k.id) && (
                  <button type="button" className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-destructive" aria-label="Report comment" title="Report comment"
                    onClick={async () => {
                      const { error } = await (supabase as any).from("reports").insert({ reporter_id: user.id, target_id: k.id, target_type: "comment", reason: "Other", details: "Comment reported from the Nexora feed." });
                      if (error) toast.error("Comment report could not be submitted."); else toast.success("Comment reported to moderators.");
                    }}><Flag className="h-3.5 w-3.5" /></button>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); if (!draft.trim()) return; addComment(post.id, draft.trim()); setDraft(""); }}
            className="flex shrink-0 items-center gap-2 border-t bg-background px-4 py-3">
            <label className="sr-only" htmlFor={`c-${post.id}`}>Add a comment</label>
            <input id={`c-${post.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a comment…"
              className="min-w-0 flex-1 rounded-full border bg-card px-4 py-2.5 text-sm" />
            <button type="submit" disabled={!draft.trim()} className="bg-brand grid h-10 w-10 shrink-0 place-items-center rounded-full text-primary-foreground disabled:opacity-50" aria-label="Post comment">
              <Send className="h-4 w-4" />
            </button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={showRecommendationInfo} onOpenChange={setShowRecommendationInfo}>
        <DialogContent>
          <DialogTitle>Why you’re seeing this</DialogTitle>
          {recommendationReasons.length > 0 ? (
            <ul className="space-y-2 text-sm leading-6 text-muted-foreground">
              {recommendationReasons.map((reason) => <li key={reason} className="flex items-start gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" />{reason}</li>)}
            </ul>
          ) : (
            <p className="text-sm leading-6 text-muted-foreground">We don’t have a specific personalization signal to show for this post. It is present in your current feed, but we won’t invent a reason.</p>
          )}
          <p className="text-xs leading-5 text-muted-foreground">These are the signals available for this post, not a promise of how much reach it will receive. You can change your interests or tell NEXORA what you want to see less of.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => {
              setShowRecommendationInfo(false);
              void markNotInterested();
            }}>
              Show me less like this
            </Button>
            <Button variant="outline" onClick={() => {
              setShowRecommendationInfo(false);
              setSafety(true);
            }}>
              Mute or block creator
            </Button>
            <Button asChild variant="ghost"><Link to="/profile-settings">Manage interests</Link></Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogTitle>Edit {post.kind === "short" ? "reel" : post.kind}</DialogTitle>
          <CaptionField value={editedCaption} onChange={setEditedCaption} rows={5} placeholder="Write your caption…" className="min-h-28 w-full rounded-xl border bg-background p-3" />
          <Button disabled={!isCaptionWithinLimit(editedCaption) || !isCaptionWithinHashtagLimit(editedCaption)} onClick={async () => { if (!user || !editedCaption.trim() || !isCaptionWithinLimit(editedCaption) || !isCaptionWithinHashtagLimit(editedCaption)) return; const { error } = await (supabase as any).from("user_media_posts")
            .update({ caption: editedCaption.trim() })
            .eq("id", post.id)
            .eq("user_id", user.id); if (error) toast.error("Could not save changes"); else { toast.success("Post updated"); setEditing(false); window.location.reload(); } }}>Save changes</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={safety} onOpenChange={setSafety}>
        <DialogContent>
          <DialogTitle>{c.name}</DialogTitle>
          <Button variant="outline" disabled={!user || socialGraph.loading} onClick={() => { void socialGraph.toggleFollow(); setSafety(false); }}>
            {!user ? "Sign in to follow" : socialGraph.isFollowing ? "Unfollow" : socialGraph.isPending ? "Requested · Cancel request" : "Follow"}
          </Button>
          <Button variant="outline" onClick={() => { toggleMute(post.creatorId); setSafety(false); }}>
            {muted.includes(post.creatorId) ? "Unmute" : "Mute creator"}
          </Button>
          <Button variant={creatorBlocked ? "outline" : "destructive"} disabled={blockBusy} onClick={() => void toggleCreatorBlock()}>
            <Ban className="mr-2 h-4 w-4" />
            {!user ? "Sign in to block" : creatorBlocked ? "Unblock account" : "Block account"}
          </Button>
          <p className="text-xs text-muted-foreground">Blocking hides this account from Home, Reels and Videos and prevents new direct messages. Profile and comment interactions are not all blocked yet; existing messages and content already downloaded may remain.</p>
          <label className="text-sm">
            Report reason
            <select aria-label="Report reason" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-2 w-full rounded-lg border bg-card p-2">
              {["Spam", "Harassment", "Unsafe content", "Other"].map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <Button
            variant="destructive"
            onClick={async () => {
              if (!user) {
                setSafety(false);
                toast.error("Sign in to submit a report to moderators.");
                return;
              }
              const { error } = await (supabase as any).from("reports").insert({
                reporter_id: user.id, target_id: post.id, target_type: "post", reason,
              });
              if (error) {
                toast.error("Report could not be submitted.");
                return;
              }
              setSafety(false);
              toast.success("Report submitted to moderators.");
            }}
          >
            Submit report
          </Button>
          <p className="text-xs text-muted-foreground">Reports are sent securely to the moderation queue.</p>
        </DialogContent>
      </Dialog>
      <ShareSheet
        open={shareOpen}
        onOpenChange={setShareOpen}
        postId={post.id}
        caption={post.caption}
        mediaUrl={displayedMediaSource && /^https?:/i.test(displayedMediaSource) ? displayedMediaSource : undefined}
        onShared={() => void countShare()}
      />
      <SceneToAction post={post} open={scene} onOpenChange={setScene} />
    </article>
  );
}

function DockAction({
  children, label, count, active, disabled, tone, onClick,
}: {
  children: React.ReactNode;
  label: string;
  count: number;
  active?: boolean;
  disabled?: boolean;
  tone: "like" | "cyan" | "violet" | "muted";
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={active}
      title={label}
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[11px] px-2 text-xs font-semibold tabular-nums transition",
        tone === "like" && "text-slate-200 hover:bg-rose-500/10 hover:text-rose-300",
        tone === "cyan" && "text-slate-200 hover:bg-cyan-400/10 hover:text-cyan-200",
        tone === "violet" && "text-slate-200 hover:bg-violet-500/10 hover:text-violet-200",
        tone === "muted" && "text-slate-300 hover:bg-white/5 hover:text-white",
        active && tone === "like" && "bg-rose-500/15 text-rose-300",
        active && tone === "cyan" && "bg-cyan-400/15 text-cyan-200",
        disabled && "cursor-default opacity-60",
      )}>
      <span className="grid h-7 w-7 shrink-0 place-items-center">{children}</span>
      <span>{compact(count)}</span>
    </button>
  );
}
