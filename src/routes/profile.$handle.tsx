import { createFileRoute, Link, useNavigate, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Ban,
  BadgeCheck,
  Link2,
  Heart,
  LockKeyhole,
  MessageCircle,
  MoreHorizontal,
  Share2,
  Video,
  Pin,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/nexora/ui";
import { CreatorPaymentActions } from "@/components/nexora/CreatorPaymentActions";
import { MediaComments } from "@/components/nexora/MediaComments";
import { ProfilePostDetail } from "@/components/nexora/ProfilePostDetail";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";
import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import { PublicProfileTabs } from "@/components/nexora/PublicProfileTabs";
import { SuggestedAccounts } from "@/components/nexora/SuggestedAccounts";
import { ProfileIdentityHeader } from "@/components/nexora/ProfileIdentityHeader";
import { ProfileHighlightsRow } from "@/components/nexora/ProfileHighlightsRow";
import { ProfileChannelPill } from "@/components/nexora/ProfileChannelPill";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostMediaAsset } from "@/lib/post-media-resolver";
import { useSession } from "@/lib/session";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { formatRelativeTime, formatExactDateTime } from "@/lib/format-relative-time";
import { sortProfileGridPosts } from "@/lib/profile-grid-order";
import { getMediaPlaybackRoute, profileContentTypesForTab } from "@/lib/media-classification";
import { blockUser, getBlockedUserIds, unblockUser } from "@/lib/user-blocks";
import { getPublicPortfolioLinks } from "@/lib/creator-portfolio-links";

type ProfileRecord = {
  id: string;
  display_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  bio?: string | null;
  account_type?: string | null;
  profile_category?: string | null;
  bio_links?: { title: string; url: string }[] | null;
  settings?: Record<string, unknown> | null;
};
type ProfilePost = {
  id: string;
  user_id: string;
  caption: string | null;
  media_url: string | null;
  media_type: string | null;
  thumbnail_url: string | null;
  content_type: "post" | "reel" | "video" | "collab";
  aspect_ratio: string | null;
  duration_seconds: number | null;
  audience: string | null;
  tags: string[] | null;
  created_at: string;
  media_storage_provider?: "supabase" | "r2" | null;
  media_storage_key?: string | null;
  thumbnail_storage_provider?: "supabase" | "r2" | null;
  thumbnail_storage_key?: string | null;
  mediaSrc?: string;
  thumbnailSrc?: string;
  mediaAsset?: "media" | "thumbnail";
  likes: number;
  comments: number | null;
  shares: number;
  reposts: number;
  views: number | null;
  is_pinned?: boolean;
  hide_likes?: boolean;
  hide_shares?: boolean;
  comments_disabled?: boolean;
  downloads_disabled?: boolean;
  is_archived?: boolean;
  partnership_label_enabled?: boolean;
  product_tags?: { name: string; price?: string; currency?: "KES" | "USD"; url?: string }[];
  channel_id?: string | null;
};
type Tab = "posts" | "reels" | "videos" | "collabs" | "reposts";
type SocialTab = "followers" | "following" | "suggested";
type Presentation = "social" | "media" | "studio";

export const Route = createFileRoute("/profile/$handle")({
  validateSearch: (search: Record<string, unknown>) => ({
    post: typeof search.post === "string" ? search.post : "",
  }),
  head: () => ({
    meta: [
      { title: "Profile & Pulse Passport — NEXORA" },
      {
        name: "description",
        content: "Explore a NEXORA creator's public Pulse Passport and posts.",
      },
    ],
  }),
  errorComponent: PublicProfileErrorComponent,
  component: PublicProfileRouteComponent,
});

// Force a clean component lifecycle whenever navigation changes the requested account.
function PublicProfileRouteComponent() {
  const { handle } = Route.useParams();
  const { post } = Route.useSearch();
  return <PublicProfile key={handle.toLowerCase()} handle={handle} requestedPostId={post} />;
}

export function PublicProfileById({ userId, requestedPostId = "" }: { userId: string; requestedPostId?: string }) {
  return <PublicProfile key={userId} profileId={userId} handle="" requestedPostId={requestedPostId} />;
}

function PublicProfileErrorComponent({ reset }: ErrorComponentProps) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">We couldn't open this profile</h1>
      <p className="text-sm text-muted-foreground">
        The profile may be temporarily unavailable. Try again or return to your profile.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={reset}>Try again</Button>
        <Button asChild type="button" variant="outline">
          <Link to="/profile" search={{ handle: "", explore: false }}>Back to profile</Link>
        </Button>
      </div>
    </main>
  );
}

function PublicProfile({
  handle,
  profileId,
  requestedPostId,
}: {
  handle: string;
  profileId?: string;
  requestedPostId: string;
}) {
  const confirm = useNexoraConfirm();
  const navigate = useNavigate();
  const { user } = useSession();
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [posts, setPosts] = useState<ProfilePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("posts");
  const [profileTab, setProfileTab] = useState<"grid" | "reels" | "videos" | "collabs" | "store" | "communities">("grid");
  const [bioExpanded, setBioExpanded] = useState(false);
  const [dmAccess, setDmAccess] = useState<"message" | "request" | "sent" | "off">("request");
  const [profileBlocked, setProfileBlocked] = useState(false);
  const [blockActionBusy, setBlockActionBusy] = useState(false);
  const [presentation, setPresentation] = useState<Presentation>("media");
  const [socialTab, setSocialTab] = useState<SocialTab | null>(null);
  const [selectedPost, setSelectedPost] = useState<ProfilePost | null>(null);
  const [likedPostIds, setLikedPostIds] = useState<string[]>([]);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [repostedPostIds, setRepostedPostIds] = useState<string[]>([]);
  const [collaboratorsByPost, setCollaboratorsByPost] = useState<Record<string, Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }>>>({});
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const [engagementBusyIds, setEngagementBusyIds] = useState<string[]>([]);
  const postViewerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const channel = supabase
      .channel(`profile-engagement-counts-${profile?.id ?? handle}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "user_media_posts" }, (payload: any) => {
        const row = payload.new;
        if (!row?.id) return;
        const counts = {
          likes: Number(row.like_count ?? 0),
          comments: Number(row.comment_count ?? 0),
          shares: Number(row.share_count ?? 0),
          reposts: Number(row.repost_count ?? 0),
          views: Number(row.view_count ?? 0),
        };
        setPosts((current) => current.map((post) => post.id === row.id ? { ...post, ...counts } : post));
        setSelectedPost((current) => current?.id === row.id ? { ...current, ...counts } : current);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [profile?.id, handle]);

  const [connections, setConnections] = useState<
    Array<{
      id: string;
      display_name: string | null;
      handle: string | null;
      avatar_url: string | null;
    }>
  >([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectionsReload, setConnectionsReload] = useState(0);

  const owner = Boolean(user && profile && user.id === profile.id);

  useEffect(() => {
    if (!user?.id || !profile?.id || owner) {
      setProfileBlocked(false);
      return;
    }
    let active = true;
    void getBlockedUserIds().then((ids) => {
      if (active) setProfileBlocked(ids.includes(profile.id));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.id, profile?.id, owner]);

  const toggleProfileBlock = async () => {
    if (!user?.id || !profile?.id || owner) {
      toast.error("Sign in to block another account.");
      return;
    }
    const shouldBlock = !profileBlocked;
    if (shouldBlock && !(await confirm({
      title: "Block this account?",
      description: "Their posts will be hidden from your Home, Reels and Videos feeds, and new direct messages will be blocked. Existing messages and downloaded copies may remain.",
      confirmLabel: "Block account",
    }))) return;
    setBlockActionBusy(true);
    try {
      if (shouldBlock) {
        await blockUser(profile.id);
        toast.success("Account blocked.");
        await navigate({ to: "/blocked-accounts" });
      } else {
        await unblockUser(profile.id);
        setProfileBlocked(false);
        toast.success("Account unblocked.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update blocked accounts.");
    } finally {
      setBlockActionBusy(false);
    }
  };
  const privateProfile = Boolean(
    profile?.settings?.privateProfile === true || profile?.settings?.private_profile === true,
  );
  const graph = useSocialGraph(profile?.id);
  const attemptedMediaRefresh = useRef(new Set<string>());
  const postIdsKey = posts.map((post) => post.id).join("|");
  useEffect(() => {
    let active = true;
    const postIds = posts.filter((post) => post.content_type === "post" || post.content_type === "reel").map((post) => post.id);
    if (!postIds.length) {
      setCollaboratorsByPost({});
      return;
    }
    void (async () => {
      const { data: memberships, error } = await (supabase as any)
        .from("user_media_post_collaborators")
        .select("post_id, collaborator_id, invited_by")
        .in("post_id", postIds)
        .eq("status", "accepted");
      if (error) {
        console.warn("Could not load Collabs co-authors:", error.message);
        return;
      }
      const ids = [...new Set((memberships ?? []).flatMap((row: { collaborator_id: string; invited_by: string }) => [row.invited_by, row.collaborator_id]))];
      const { data: profiles, error: profilesError } = ids.length
        ? await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: ids })
        : { data: [], error: null };
      if (!active) return;
      if (profilesError) {
        console.warn("Could not resolve Collabs co-author profiles:", profilesError.message);
        return;
      }
      const byId = new Map((profiles ?? []).map((person: { id: string }) => [person.id, person]));
      const next: Record<string, Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }>> = {};
      for (const membership of memberships ?? []) {
        const people = [membership.invited_by, membership.collaborator_id]
          .map((id: string) => byId.get(id))
          .filter(Boolean) as Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }>;
        next[membership.post_id] = [...new Map([...(next[membership.post_id] ?? []), ...people].map((person) => [person.id, person])).values()];
      }
      setCollaboratorsByPost(next);
    })();
    return () => { active = false; };
  }, [postIdsKey]);


  useEffect(() => {
    let active = true;
    if (!user?.id || !postIdsKey) {
      setLikedPostIds([]);
      setSavedPostIds([]);
      setRepostedPostIds([]);
      return;
    }

    const postIds = postIdsKey.split("|");
    void Promise.all([
      supabase.rpc("get_my_liked_user_media_posts"),
      (supabase as any).from("user_media_post_saves").select("post_id").eq("user_id", user.id),
      supabase.rpc("get_my_reposted_user_media_posts"),
    ]).then(([likes, saves, reposts]) => {
      if (!active) return;
      if (!likes.error) setLikedPostIds(((likes.data ?? []) as string[]).filter((id) => postIds.includes(id)));
      if (!saves.error) setSavedPostIds((saves.data ?? []).map((row: { post_id: string }) => row.post_id).filter((id: string) => postIds.includes(id)));
      if (!reposts.error) setRepostedPostIds(((reposts.data ?? []) as string[]).filter((id) => postIds.includes(id)));
    }).catch(() => {
      if (active) toast.error("Could not load your post engagement.");
    });

    return () => { active = false; };
  }, [postIdsKey, user?.id]);

  const refreshProfileMedia = async (post: ProfilePost, failedUrl: string, assetOverride?: "media" | "thumbnail") => {
    const asset = assetOverride ?? post.mediaAsset;
    if (!asset || !failedUrl) return;
    const provider =
      asset === "media" ? post.media_storage_provider : post.thumbnail_storage_provider;
    const attemptKey = `${post.id}:${asset}:${failedUrl}`;
    if (attemptedMediaRefresh.current.has(attemptKey)) return;
    attemptedMediaRefresh.current.add(attemptKey);
    const freshUrl = await resolvePostMediaAsset({ postId: post.id, asset, value: asset === "media" ? post.media_url : post.thumbnail_url, storageKey: asset === "media" ? post.media_storage_key : post.thumbnail_storage_key, provider, expiresIn: 3600 });
    if (!freshUrl || freshUrl === failedUrl) return;
    const updatePost = (entry: ProfilePost) =>
      entry.id === post.id
        ? asset === "thumbnail"
          ? { ...entry, thumbnailSrc: freshUrl }
          : { ...entry, mediaSrc: freshUrl }
        : entry;
    setPosts((current) => current.map(updatePost));
    setSelectedPost((current) => (current?.id === post.id ? updatePost(current) : current));
  };

  useEffect(() => {
    if (!requestedPostId || loading) return;
    const match = posts.find((post) => post.id === requestedPostId);
    if (match) setSelectedPost(match);
  }, [loading, posts, requestedPostId]);

  useEffect(() => {
    if (!selectedPost) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedPost(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedPost?.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(page === 0);
    setLoadingMorePosts(page > 0);
    setError("");
    if (page === 0) {
      setProfile(null);
      setPosts([]);
      setHasMorePosts(true);
    }

    void (async () => {
      try {
        const normalizedHandle = handle.trim().replace(/^@+/, "");
        const { data: profileRows, error: profileError } = profileId
          ? await (supabase as any).rpc("get_public_profile_by_id", { p_user_id: profileId })
          : await (supabase as any).rpc("get_public_profile", { p_handle: normalizedHandle });

        if (cancelled) return;

        // Resolve by the exact UUID on canonical routes and by exact handle only for
        // legacy links. Never substitute the current user's profile on lookup failure.
        const normalize = (value: unknown) =>
          String(value ?? "").trim().replace(/^@+/, "").toLowerCase();
        if (profileError) throw profileError;
        const rpcRows = Array.isArray(profileRows)
          ? profileRows
          : profileRows
            ? [profileRows]
            : [];
        const row = rpcRows.find((candidate: Record<string, unknown>) => {
          if (typeof candidate.id !== "string" || candidate.id.length === 0) return false;
          return profileId
            ? candidate.id.toLowerCase() === profileId.toLowerCase()
            : normalize(candidate.handle) === normalize(normalizedHandle);
        }) ?? null;

        if (!row || (profileId
          ? row.id.toLowerCase() !== profileId.toLowerCase()
          : normalize(row.handle) !== normalize(normalizedHandle))) {
          setError("This profile could not be found or is not available.");
          setLoading(false);
          return;
        }

        const found = {
          ...row,
          settings: {
            ...(row.settings ?? {}),
            privateProfile: row.private_profile,
          },
        } as ProfileRecord;
        setProfile(found);
        const isOwner = user?.id === found.id;
        const isPrivate =
          found.settings?.privateProfile === true || found.settings?.private_profile === true;

        // Avoid requesting private posts or media for non-owners. RLS remains authoritative.
        if (isPrivate && !isOwner) {
          setLoading(false);
          setLoadingMorePosts(false);
          return;
        }

        if (tab === "reposts") {
          setPosts([]);
          setLoading(false);
          setLoadingMorePosts(false);
          return;
        }
        let rows: any[] | null = null;
        let postsError: any = null;
        if (tab === "collabs") {
          const { data: memberships, error: membershipError } = await (supabase as any)
            .from("user_media_post_collaborators")
            .select("post_id")
            .eq("status", "accepted")
            .or(`collaborator_id.eq.${found.id},invited_by.eq.${found.id}`)
            .order("created_at", { ascending: false });
          if (membershipError) postsError = membershipError;
          else {
            const postIds = [...new Set((memberships ?? []).map((item: { post_id: string }) => item.post_id))];
            if (postIds.length) {
              const result = await (supabase as any).from("user_media_posts")
                .select("id, user_id, caption, media_url, media_type, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key, content_type, aspect_ratio, duration_seconds, audience, tags, created_at, like_count, comment_count, share_count, repost_count, view_count, is_pinned, hide_likes, hide_shares, comments_disabled, downloads_disabled, is_archived, partnership_label_enabled, product_tags, channel_id")
                .in("id", postIds).in("content_type", profileContentTypesForTab("collabs"))
                .order("created_at", { ascending: false }).range(page * 60, page * 60 + 59);
              rows = result.data;
              postsError = result.error;
            } else rows = [];
          }
        } else {
          const result = (supabase as any)
            .from("user_media_posts")
            .select("id, user_id, caption, media_url, media_type, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key, content_type, aspect_ratio, duration_seconds, audience, tags, created_at, like_count, comment_count, share_count, repost_count, view_count, is_pinned, hide_likes, hide_shares, comments_disabled, downloads_disabled, is_archived, partnership_label_enabled, product_tags, channel_id")
            .eq("user_id", found.id)
            .in("content_type", profileContentTypesForTab(tab));
          const orderedResult = await (tab === "posts" ? result.order("is_pinned", { ascending: false }) : result)
            .order("created_at", { ascending: false }).range(page * 60, page * 60 + 59);
          rows = orderedResult.data;
          postsError = orderedResult.error;
        }
        if (cancelled) return;
        if (postsError) {
          setError("Posts are temporarily unavailable.");
          setLoading(false);
          setLoadingMorePosts(false);
          return;
        }

        let queryRows = rows ?? [];
        if (!isOwner)
          queryRows = queryRows.filter((post: ProfilePost) => post.audience === "public");

        const hydrated = await Promise.all(
          queryRows.map(async (post: ProfilePost) => {
            const resolveUrl = async (
              value: string | null,
              provider: "supabase" | "r2" | null | undefined,
              storageKey: string | null | undefined,
              asset: "media" | "thumbnail",
            ) => {
              return resolvePostMediaAsset({ postId: post.id, asset, value, storageKey, provider, expiresIn: 3600 });
            };
            const [mediaSrc, thumbnailSrc] = await Promise.all([
              resolveUrl(
                post.media_url,
                post.media_storage_provider,
                post.media_storage_key,
                "media",
              ),
              resolveUrl(
                post.thumbnail_url,
                post.thumbnail_storage_provider,
                post.thumbnail_storage_key,
                "thumbnail",
              ),
            ]);
            return {
              ...post,
              mediaSrc: mediaSrc ?? thumbnailSrc,
              thumbnailSrc: thumbnailSrc ?? undefined,
              mediaAsset: mediaSrc
                ? ("media" as const)
                : thumbnailSrc
                  ? ("thumbnail" as const)
                  : undefined,
              likes: Number((post as any).like_count ?? 0),
              comments: Number((post as any).comment_count ?? 0),
              shares: Number((post as any).share_count ?? 0),
              reposts: Number((post as any).repost_count ?? 0),
              views: Number((post as any).view_count ?? 0),
              is_pinned: Boolean((post as any).is_pinned),
              hide_likes: Boolean((post as any).hide_likes),
              hide_shares: Boolean((post as any).hide_shares),
              comments_disabled: Boolean((post as any).comments_disabled),
              downloads_disabled: Boolean((post as any).downloads_disabled),
              is_archived: Boolean((post as any).is_archived),
              partnership_label_enabled: Boolean((post as any).partnership_label_enabled),
              product_tags: Array.isArray((post as any).product_tags) ? (post as any).product_tags : [],
              channel_id: typeof (post as any).channel_id === "string" ? (post as any).channel_id : null,
            };
          }),
        );

        if (!cancelled) {
          setPosts((current) => {
            if (page === 0) return hydrated;
            const existingIds = new Set(current.map((post) => post.id));
            return [...current, ...hydrated.filter((post) => !existingIds.has(post.id))];
          });
          setHasMorePosts((rows ?? []).length === 60);
          setLoading(false);
          setLoadingMorePosts(false);
        }
      } catch {
        if (!cancelled) {
          setError("The profile could not be loaded. Please try again.");
          setLoading(false);
          setLoadingMorePosts(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [handle, profileId, user?.id, tab, page]);

  useEffect(() => {
    let cancelled = false;
    const canViewConnections = owner || !privateProfile || graph.isFollowing;
    if (socialTab === "suggested") {
      setConnections([]);
      setConnectionsError("");
      setConnectionsLoading(false);
      return;
    }
    if (!profile || !socialTab || !canViewConnections) {
      setConnections([]);
      setConnectionsError("");
      setConnectionsLoading(false);
      return;
    }

    void (async () => {
      setConnectionsLoading(true);
      setConnectionsError("");
      setConnections([]);
      try {
        const column = socialTab === "followers" ? "follower_id" : "following_id";
        const relationColumn = socialTab === "followers" ? "following_id" : "follower_id";
        const { data: rows, error: followsError } = await (supabase as any)
          .from("follows")
          .select(column)
          .eq(relationColumn, profile.id)
          .limit(100);
        if (followsError) throw followsError;
        const ids = [
          ...new Set(
            (rows ?? []).map((row: Record<string, string>) => row[column]).filter(Boolean),
          ),
        ];
        if (!ids.length) return;

        // Reuse the approved identity RPC; direct profiles SELECT is restricted by profile RLS.
        const { data, error } = await (supabase as any).rpc("get_post_author_profiles", {
          target_user_ids: ids,
        });
        if (error) throw error;
        if (!cancelled) setConnections(data ?? []);
      } catch (reason) {
        console.error(`Could not load profile ${socialTab}:`, reason);
        if (!cancelled)
          setConnectionsError(
            reason instanceof Error ? reason.message : "Could not load accounts.",
          );
      } finally {
        if (!cancelled) setConnectionsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [profile, socialTab, owner, privateProfile, graph.isFollowing, connectionsReload]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || loading || loadingMorePosts || !hasMorePosts || tab === "reposts") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setPage((current) => current + 1);
      }
    }, { rootMargin: "700px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, loadingMorePosts, hasMorePosts, tab, posts.length]);

  const visiblePosts = useMemo(() => {
    const activePosts = posts.filter((post) => !post.is_archived);
    let selected: ProfilePost[];
    switch (tab) {
      case "posts":
        selected = activePosts.filter((post) =>
          ["post", "reel", "video", "collab"].includes(post.content_type),
        );
        break;
      case "reels":
        selected = activePosts.filter(
          (post) => post.content_type === "reel" || post.content_type === "video",
        );
        break;
      case "videos":
        selected = activePosts.filter((post) => post.content_type === "video");
        break;
      case "collabs":
        selected = activePosts.filter((post) => Boolean(collaboratorsByPost[post.id]?.length));
        break;
      case "reposts":
        selected = [];
        break;
      default:
        selected = activePosts;
    }
    return sortProfileGridPosts(selected, tab === "posts");
  }, [posts, tab, collaboratorsByPost]);

  useEffect(() => {
    if (!profile || !user || owner) { setDmAccess("request"); return; }
    let active = true;
    void (async () => {
      const a = [user.id, profile.id].sort()[0];
      const b = [user.id, profile.id].sort()[1];
      const { data: conversation } = await (supabase as any).from("dm_conversations")
        .select("status, initiator_id").eq("participant_a", a).eq("participant_b", b).maybeSingle();
      if (!active) return;
      // Existing accepted chats remain available even if the creator later turns new DMs off.
      if (conversation?.status === "accepted") { setDmAccess("message"); return; }
      if (conversation?.status === "pending" && conversation.initiator_id === user.id) { setDmAccess("sent"); return; }

      const privacy = profile.settings?.dm_privacy;
      if (privacy === "off") { setDmAccess("off"); return; }
      if (privacy === "everyone") { setDmAccess("message"); return; }
      if (privacy === "followers" && graph.isFollowing) { setDmAccess("message"); return; }
      if (privacy === "mutuals" && graph.isFollowing) {
        const { data: reverseFollow } = await (supabase as any).from("follows")
          .select("follower_id").eq("follower_id", profile.id).eq("following_id", user.id).maybeSingle();
        if (active) setDmAccess(reverseFollow ? "message" : "request");
        return;
      }
      setDmAccess("request");
    })();
    return () => { active = false; };
  }, [profile?.id, user?.id, owner, graph.isFollowing, profile?.settings?.dm_privacy]);

  const totalLikes = posts.reduce((total, post) => total + post.likes, 0);
  const totalShares = posts.reduce((total, post) => total + post.shares, 0);
  const totalCollabs = Object.keys(collaboratorsByPost).length; 
if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-2 p-4 text-sm text-muted-foreground" role="status">
        
        <div>Loading Pulse Passport…</div>
      </div>
    );
  }
  if (error || !profile) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-4">
        
        <Button asChild variant="ghost">
          <Link to="/profile">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to profile
          </Link>
        </Button>
        <p className="mt-6 text-sm text-muted-foreground">{error || "Profile unavailable."}</p>
      </div>
    );
  }

  const displayName = profile.display_name || profile.handle || "NEXORA member";
  const setSocial = (value: SocialTab) =>
    setSocialTab((current) => (current === value ? null : value));

  async function shareProfile() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: `${displayName} on NEXORA`, url });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        toast.success("Profile link copied");
      }
    } catch (reason) {
      if ((reason as DOMException).name !== "AbortError")
        toast.error("Unable to share this profile.");
    }
  }

  async function togglePostLike(post: ProfilePost) {
    if (!user) return toast.error("Sign in to like posts.");
    if (engagementBusyIds.includes(post.id)) return;
    setEngagementBusyIds((current) => [...current, post.id]);
    const wasLiked = likedPostIds.includes(post.id);
    const previousCount = Number(post.likes ?? 0);
    const optimisticCount = Math.max(0, previousCount + (wasLiked ? -1 : 1));
    setLikedPostIds((current) => wasLiked ? current.filter((id) => id !== post.id) : [...current, post.id]);
    setPosts((current) => current.map((item) => item.id === post.id ? { ...item, likes: optimisticCount } : item));
    setSelectedPost((current) => current?.id === post.id ? { ...current, likes: optimisticCount } : current);
    try {
      const { data, error: actionError } = await (supabase as any).rpc(
        wasLiked ? "unlike_user_media_post" : "like_user_media_post",
        { target_post_id: post.id },
      );
      if (actionError) throw actionError;
      const finalCount = typeof data === "number" ? data : optimisticCount;
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, likes: finalCount } : item));
      setSelectedPost((current) => current?.id === post.id ? { ...current, likes: finalCount } : current);
    } catch {
      setLikedPostIds((current) => wasLiked ? [...current, post.id] : current.filter((id) => id !== post.id));
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, likes: previousCount } : item));
      setSelectedPost((current) => current?.id === post.id ? { ...current, likes: previousCount } : current);
      toast.error("Could not update your like.");
    } finally {
      setEngagementBusyIds((current) => current.filter((id) => id !== post.id));
    }
  }

  async function togglePostSave(post: ProfilePost) {
    if (!user) return toast.error("Sign in to save posts.");
    if (engagementBusyIds.includes(post.id)) return;
    setEngagementBusyIds((current) => [...current, post.id]);
    const wasSaved = savedPostIds.includes(post.id);
    try {
      const result = wasSaved
        ? await (supabase as any).from("user_media_post_saves").delete().eq("post_id", post.id).eq("user_id", user.id)
        : await (supabase as any).from("user_media_post_saves").insert({ post_id: post.id, user_id: user.id });
      if (result.error) throw result.error;
      setSavedPostIds((current) => wasSaved ? current.filter((id) => id !== post.id) : [...current, post.id]);
      toast.success(wasSaved ? "Removed from saved posts." : "Saved to your collection.");
    } catch {
      toast.error("Could not update your saved posts.");
    } finally {
      setEngagementBusyIds((current) => current.filter((id) => id !== post.id));
    }
  }

  async function togglePostRepost(post: ProfilePost) {
    if (!user) return toast.error("Sign in to repost.");
    if (engagementBusyIds.includes(post.id)) return;
    setEngagementBusyIds((current) => [...current, post.id]);
    const wasReposted = repostedPostIds.includes(post.id);
    try {
      const { data, error: actionError } = await (supabase as any).rpc(
        wasReposted ? "unrepost_user_media_post" : "repost_user_media_post",
        { target_post_id: post.id },
      );
      if (actionError) throw actionError;
      setRepostedPostIds((current) => wasReposted ? current.filter((id) => id !== post.id) : [...current, post.id]);
      if (typeof data === "number") {
        setPosts((current) => current.map((item) => item.id === post.id ? { ...item, reposts: data } : item));
        setSelectedPost((current) => current?.id === post.id ? { ...current, reposts: data } : current);
      }
      toast.success(wasReposted ? "Repost removed." : "Reposted to your profile.");
    } catch {
      toast.error("Could not update your repost.");
    } finally {
      setEngagementBusyIds((current) => current.filter((id) => id !== post.id));
    }
  }

  async function shareProfilePost(post: ProfilePost) {
    const url = `${window.location.origin}/u/${profile.id}?post=${encodeURIComponent(post.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Post by @${profile.handle}`, text: post.caption || "View this post on NEXORA", url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success("Post link copied.");
      } else {
        toast.error("Sharing is not available on this device.");
        return;
      }
      if (user) {
        const { data, error: shareError } = await (supabase as any).rpc(
          "increment_user_media_post_shares",
          { target_post_id: post.id },
        );
        if (!shareError && typeof data === "number") {
          setPosts((current) => current.map((item) => item.id === post.id ? { ...item, shares: data } : item));
          setSelectedPost((current) => current?.id === post.id ? { ...current, shares: data } : current);
        }
      }
    } catch (reason) {
      if ((reason as DOMException).name !== "AbortError") toast.error("Could not share this post.");
    }
  }

  async function updateProfilePostSetting(
    postId: string,
    key: "is_pinned" | "hide_likes" | "hide_shares" | "comments_disabled" | "downloads_disabled" | "is_archived" | "partnership_label_enabled",
    value: boolean,
  ) {
    if (!user?.id) throw new Error("Sign in required.");
    const { error: updateError } = await (supabase as any)
      .from("user_media_posts")
      .update({ [key]: value })
      .eq("id", postId)
      .eq("user_id", user.id);
    if (updateError) throw updateError;
    const apply = (post: ProfilePost) => post.id === postId ? { ...post, [key]: value } : post;
    setPosts((current) => current.map(apply));
    setSelectedPost((current) => current?.id === postId ? apply(current) : current);
    toast.success(value
      ? key === "is_pinned" ? "Post pinned to your main grid." : key === "is_archived" ? "Post archived." : "Post setting updated."
      : key === "is_pinned" ? "Post unpinned." : key === "is_archived" ? "Post restored." : "Post setting updated.");
  }

  async function editProfilePost(postId: string, caption: string) {
    if (!user?.id) throw new Error("Sign in required.");
    if (caption.length > 2200) throw new Error("Caption is too long.");
    const { error: updateError } = await (supabase as any)
      .from("user_media_posts")
      .update({ caption: caption.trim() })
      .eq("id", postId)
      .eq("user_id", user.id);
    if (updateError) throw updateError;
    const apply = (post: ProfilePost) => post.id === postId ? { ...post, caption: caption.trim() } : post;
    setPosts((current) => current.map(apply));
    setSelectedPost((current) => current?.id === postId ? apply(current) : current);
  }

  async function deleteProfilePost(postId: string) {
    if (!user?.id || !(await confirm({ title: "Delete this post permanently?", description: "This permanently removes the post from this profile. This action cannot be undone.", confirmLabel: "Delete post" }))) return;
    const { error: deleteError } = await (supabase as any)
      .from("user_media_posts")
      .delete()
      .eq("id", postId)
      .eq("user_id", user.id);
    if (deleteError) {
      toast.error("Post could not be deleted.");
      return;
    }
    setPosts((current) => current.filter((post) => post.id !== postId));
    setSelectedPost(null);
    toast.success("Post deleted.");
  }

  const handleCommentCountChange = (postId: string, count: number) => {
    setPosts((current) => current.map((item) => item.id === postId ? { ...item, comments: count } : item));
    setSelectedPost((current) => current?.id === postId ? { ...current, comments: count } : current);
  };

  if (profileBlocked && profile && !owner) {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-xl flex-col items-center justify-center gap-4 bg-slate-950 px-6 py-10 text-center text-slate-100">
        <span className="grid h-16 w-16 place-items-center rounded-full border border-red-400/20 bg-red-500/10 text-red-300"><Ban className="h-7 w-7" /></span>
        <h1 className="text-xl font-semibold">You blocked this account</h1>
        <p className="max-w-sm text-sm leading-6 text-slate-400">Posts and new direct messages from this account are hidden from your main feeds. You can unblock the account whenever you choose.</p>
        <Button disabled={blockActionBusy} onClick={() => void toggleProfileBlock()} className="bg-indigo-600 hover:bg-indigo-500">
          {blockActionBusy ? "Updating…" : "Unblock account"}
        </Button>
        <Button variant="ghost" onClick={() => void navigate({ to: "/blocked-accounts" })} className="text-slate-400">
          Manage blocked accounts
        </Button>
      </main>
    );
  }

  return (
    <main
      className="mx-auto min-h-screen max-w-3xl space-y-3 bg-slate-950 pb-20 text-slate-100"
      aria-label={`${displayName}'s profile`}
    >
      
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-slate-800 bg-slate-950/95 px-3 backdrop-blur">
        <button
          type="button"
          onClick={() => {
            if (window.history.length > 1) window.history.back();
            else void navigate({ to: "/explore" });
          }}
          aria-label="Back to previous page"
          className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-800"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="max-w-[min(65vw,18rem)] truncate text-sm font-semibold">
            @{profile.handle || handle}
          </span>
          {(profile.settings?.verified === true || profile.settings?.is_verified === true) && (
            <BadgeCheck className="h-4 w-4 shrink-0 text-sky-400" aria-label="Verified" />
          )}
          {(profile.account_type === "creator" || profile.account_type === "business") && (
            <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-300">
              {profile.account_type === "creator" ? "CREATOR" : "BUSINESS"}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
        <details className="group relative">
          <summary
            aria-label="Profile menu"
            className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-full hover:bg-slate-800"
          >
            <MoreHorizontal className="h-5 w-5" />
          </summary>
          <div className="absolute right-0 top-10 z-50 w-44 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => void shareProfile()}
              className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-800"
            >
              Share profile
            </button>
            {!owner && <button
              type="button"
              disabled={!user || blockActionBusy}
              onClick={() => void toggleProfileBlock()}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-red-300 hover:bg-slate-800 disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              {blockActionBusy ? "Updating…" : profileBlocked ? "Unblock account" : user ? "Block account" : "Sign in to block"}
            </button>}
          </div>
        </details>
        </div>
      </header>

      <section className="space-y-3 border-b border-slate-800 px-4 pb-3 pt-4">
        <ProfileIdentityHeader
          profile={{ displayName, handle: profile.handle, avatarUrl: profile.avatar_url, userId: profile.id }}
          counts={{ posts: posts.length, followers: graph.followers, following: graph.following }}
          isOwner={owner}
          onFollowersClick={() => setSocial("followers")}
          onFollowingClick={() => setSocial("following")}
          meta={profile.profile_category ? <span className="inline-flex rounded-full border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300">{profile.profile_category}</span> : null}
          bio={profile.bio ? (
            <div className="text-[13px] leading-[1.35] text-slate-300">
              <p className={bioExpanded ? "whitespace-pre-wrap" : "line-clamp-3 whitespace-pre-wrap"}>{profile.bio}</p>
              {profile.bio.length > 120 && (
                <button type="button" onClick={() => setBioExpanded((value) => !value)} className="mt-0.5 text-xs font-semibold text-slate-100">
                  {bioExpanded ? "less" : "more"}
                </button>
              )}
            </div>
          ) : null}
        />
          {getPublicPortfolioLinks(profile.bio_links).length > 0 && (
            <section aria-label="Creator portfolio and links" className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                Portfolio & links
              </p>
              <div className="flex flex-wrap gap-2">
                {getPublicPortfolioLinks(profile.bio_links).map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-sky-300/15 bg-slate-800/80 px-3 py-1.5 text-xs text-sky-200 transition-colors hover:border-sky-300/40 hover:bg-slate-700"
                  >
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[14rem] truncate">{link.title}</span>
                  </a>
                ))}
              </div>
            </section>
          )}
        {!owner && (
          <div className={`grid ${dmAccess === "off" ? "grid-cols-[1fr_40px]" : "grid-cols-[1fr_1fr_40px]"} gap-2`}>
            <Button
              size="sm"
              className="h-9 bg-indigo-600 text-xs hover:bg-indigo-500"
              onClick={() => void graph.toggleFollow()}
              disabled={graph.loading || !user}
            >
              {!user ? "Sign in to follow" : graph.isFollowing ? "Following" : graph.isPending ? "Requested · Cancel request" : "Follow"}
            </Button>
            {dmAccess !== "off" && <Button
              asChild
              size="sm"
              variant="outline"
              className="h-9 border-slate-700 bg-slate-900 text-xs"
            >
              <Link
                to="/messages"
                search={{
                  recipient: profile.id,
                  returnTo: `/u/${profile.id}`,
                  prompt: "",
                  intent: "dm",
                }}
              >
                <MessageCircle className="mr-1.5 h-4 w-4" />
                {dmAccess === "message" ? "Message" : dmAccess === "sent" ? "Request sent" : "Request"}
              </Link>
            </Button>}
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="h-9 w-10 border-slate-700 bg-slate-900"
              aria-label="Support creator"
              onClick={() => setProfileTab("store")}
            >
              <Heart className="h-4 w-4" />
            </Button>
          </div>
        )}
        {owner && (
          <div className="flex gap-2">
            <Button asChild size="sm" className="h-9 flex-1 bg-indigo-600">
              <Link to="/profile">Edit profile</Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-9 flex-1 border-slate-700"
              onClick={() => void shareProfile()}
            >
              Share profile
            </Button>
          </div>
        )}
        {!owner && dmAccess !== "off" && profile.settings?.dm_privacy !== "off" && (profile.account_type === "creator" || profile.account_type === "business") && (
          <div className="flex flex-wrap gap-2" aria-label="Quick message prompts">
            {([{ label: "Ask about rates", intent: "rates" as const }, { label: "Get more details", intent: "details" as const }, { label: "Collaboration", intent: "collab" as const }]).map(({ label, intent }) => (
              <Link
                key={intent}
                to="/messages"
                search={{
                  recipient: profile.id,
                  returnTo: `/u/${profile.id}`,
                  prompt: "",
                  intent,
                }}
                className="rounded-full border border-slate-700 px-3 py-1.5 text-[10px] text-slate-300 hover:border-indigo-500"
              >
                {label}
              </Link>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setSocial("suggested")}
          className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20"
        >
          <span aria-hidden="true">✦</span> Suggested accounts
        </button>
        <div className="flex gap-3 overflow-x-auto pb-1 pt-1" aria-label="Creator shortcuts">
          {[
            { label: "Courses", tab: "store" as const, mark: "✦" },
            { label: "Products", tab: "store" as const, mark: "▣" },
            { label: "Squads", tab: "communities" as const, mark: "◎" },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                if (item.label === "Studio") setPresentation("studio");
                else {
                  setPresentation("media");
                  setProfileTab(item.tab);
                }
              }}
              className="flex w-16 shrink-0 flex-col items-center gap-1 text-[10px] text-slate-300"
            >
              <span className="grid h-14 w-14 place-items-center rounded-full border border-slate-700 bg-slate-900 text-lg text-indigo-300">
                {item.mark}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="px-4 pt-3"><ProfileChannelPill profileId={profile.id} /></div>
      <ProfileHighlightsRow profileId={profile.id} handle={profile.handle} isOwner={owner} />
      <div className="px-4 pt-3"><SuggestedAccounts variant="strip" /></div>

      {socialTab && (
        <section className="mx-4 rounded-xl border border-slate-800 bg-slate-900 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold">
              {socialTab === "followers" ? "Followers" : socialTab === "following" ? "Following" : "Suggested accounts"}
            </h2>
            <button
              type="button"
              onClick={() => setSocialTab(null)}
              className="text-xs text-slate-400"
            >
              Close
            </button>
          </div>
          {socialTab === "suggested" ? (
            <SuggestedAccounts variant="list" />
          ) : user && (owner || !privateProfile || graph.isFollowing) ? (
            connectionsLoading ? (
              <p className="text-xs text-slate-400">Loading…</p>
            ) : connectionsError ? (
              <div className="space-y-2 text-center">
                <p className="text-xs text-rose-400">Could not load accounts.</p>
                <button
                  type="button"
                  onClick={() => setConnectionsReload((value) => value + 1)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs"
                >
                  Try again
                </button>
              </div>
            ) : connections.length ? (
              <ul className="max-h-60 space-y-2 overflow-y-auto">
                {connections.map((person) => (
                  <li key={person.id} className="flex items-center gap-2">
                    {person.id ? (
                      <Link
                        to="/u/$userId" reloadDocument
                        params={{ userId: person.id }}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-xs hover:bg-slate-800"
                      >
                        <Avatar name={person.display_name ?? person.handle} src={person.avatar_url} size={36} storyUserId={person.id} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-100">{person.display_name ?? person.handle}</span>
                          <span className="block truncate text-slate-500">@{person.handle}</span>
                        </span>
                      </Link>
                    ) : (
                      <span className="text-xs">{person.display_name ?? "NEXORA member"}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">No {socialTab} accounts to show yet.</p>
            )
          ) : (
            <p className="text-xs text-slate-400">
              {!user
                ? "Sign in to view these connections."
                : "Follow this private account to view its connections."}
            </p>
          )}
        </section>
      )}

      {/* Analytics dashboard is private to the owner and uses only persisted metrics. */}
      {owner && presentation === "studio" && (
        <section
          className="mx-4 rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-3"
          aria-label="Creator dashboard analytics"
        >
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-semibold">Creator dashboard</h2>
              <p className="text-[10px] text-slate-400">Recorded engagement</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setPresentation("studio")}>
              Full analytics
            </Button>
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <SummaryMetric label="Posts" value={posts.length} />
            <SummaryMetric label="Followers" value={graph.followers} />
            <SummaryMetric label="Likes" value={totalLikes} />
            <SummaryMetric label="Shares" value={totalShares} />
          </div>
          <p className="mt-2 text-center text-[10px] text-slate-500">
            Views and comments are not tracked in the current data source.
          </p>
        </section>
      )}

      {privateProfile && !owner ? (
        <section className="mx-4 rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">
          <LockKeyhole className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 font-semibold">This profile is private</h2>
          <p className="mt-1 text-sm text-slate-400">
            Only the profile owner can view posts and saved items.
          </p>
        </section>
      ) : (
        <>
          <PublicProfileTabs
            activeTab={profileTab}
            onChange={(nextTab) => {
              setProfileTab(nextTab);
              setPage(0);
              setTab(nextTab === "reels" ? "reels" : nextTab === "videos" ? "videos" : nextTab === "collabs" ? "collabs" : "posts");
            }}
          />

          {presentation === "studio" && owner && (
            <section className="mx-4 rounded-2xl border border-slate-800 bg-slate-900 p-3">
              <h2 className="mb-3 text-xs font-semibold">Creator analytics overview</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric label="Published posts" value={posts.length} />
                <Metric label="Followers" value={graph.followers} />
                <Metric label="Following" value={graph.following} />
                <Metric label="Collabs" value={totalCollabs} />
                <Metric label="Recorded likes" value={totalLikes} />
                <Metric label="Recorded shares" value={totalShares} />
                <Metric label="Views" value={null} />
                <Metric label="Comments" value={null} />
              </div>
              <p className="mt-3 text-center text-[10px] text-slate-400">
                Only recorded metrics are shown. Unavailable metrics are marked —.
              </p>
            </section>
          )}

          {profileTab === "store" ? (
            <section className="space-y-3 px-4 py-5">
              <div>
                <h2 className="text-sm font-semibold">Creator storefront</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Tip or subscribe to this creator through Nexora’s secure checkout.
                </p>
              </div>
              {profile.account_type === "creator" || profile.account_type === "business" ? (
                <CreatorPaymentActions creatorId={profile.id} />
              ) : (
                <p className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs text-slate-400">
                  This account has not enabled creator payments yet.
                </p>
              )}
            </section>
          ) : profileTab === "communities" ? (
            <section className="space-y-3 px-4 py-5">
              <div>
                <h2 className="text-sm font-semibold">Communities & channels</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Find Nexora clubs and public groups to join.
                </p>
              </div>
              <Button asChild className="w-full bg-indigo-600">
                <Link to="/clubs">Explore Nexora communities</Link>
              </Button>
            </section>
          ) : tab === "reposts" ? (
            <section className="p-8 text-center text-sm text-slate-400">
              No public reposts to show.
            </section>
          ) : presentation === "social" ? (
            <section className="space-y-2 px-4 py-2" aria-label={`${tab} timeline`}>
              {visiblePosts.map((post) => (
                <article
                  key={post.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900 p-3"
                >
                  <p className="mb-2 text-[10px] text-slate-400">
                    @{profile.handle} · <time dateTime={post.created_at} title={formatExactDateTime(post.created_at)}>{formatRelativeTime(post.created_at)}</time>
                  </p>
                  {post.caption && (
                    <p className="mb-3 whitespace-pre-wrap text-sm">{post.caption}</p>
                  )}
                  {post.product_tags?.length ? <div className="mb-3 space-y-2" aria-label="Tagged products">{post.product_tags.map((product, index) => <div key={`${product.name}-${index}`} className="rounded-xl border border-violet-400/20 bg-violet-500/[.06] p-3"><p className="text-[9px] font-bold uppercase tracking-wide text-violet-300">Product details</p><p className="mt-1 text-sm font-semibold">{product.name}</p>{product.price && <p className="mt-0.5 text-xs text-white/65">{product.currency ?? "KES"} {product.price}</p>}{product.url?.startsWith("https://") && <a href={product.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-semibold text-cyan-300 underline">View product</a>}</div>)}</div> : null}
                  {post.channel_id && <p className="mb-2 text-[10px] text-cyan-300">Shared to a broadcast channel</p>}
                  {post.mediaSrc &&
                    (post.media_type?.startsWith("video/") ? (
                      <NexoraVideoPlayer
                        videoUrl={post.mediaSrc}
                        posterUrl={post.thumbnailSrc}
                        isActive
                        autoPlay={false}
                        defaultMuted
                        controls
                        onPlaybackError={(failedUrl) => void refreshProfileMedia(post, failedUrl)}
                        className="max-h-96 w-full rounded-xl bg-black object-contain"
                      />
                    ) : (
                      <NexoraMediaThumbnail
                        src={post.mediaSrc}
                        cacheKey={`media-image:${(post.mediaSrc || "").split("?")[0]}`}
                        alt="Profile post"
                        onError={() => void refreshProfileMedia(post, post.mediaSrc || "", "media")}
                        loading="lazy"
                        className="max-h-96 w-full rounded-xl object-contain"
                      />
                    ))}
                  <div className="mt-3 flex justify-between text-xs text-slate-400">
                    <span>
                      <Heart className="mr-1 inline h-3.5 w-3.5 text-pink-400" />
                      {compactCount(post.likes)}
                    </span>
                    <span>
                      <MessageCircle className="mr-1 inline h-3.5 w-3.5 text-emerald-400" />
                      {post.comments === null ? "—" : compactCount(post.comments)}
                    </span>
                    <span>
                      <Share2 className="mr-1 inline h-3.5 w-3.5 text-amber-400" />
                      {compactCount(post.shares)}
                    </span>
                  </div>
                </article>
              ))}
              {!visiblePosts.length && (
                <p className="p-8 text-center text-sm text-slate-400">No posts in this tab yet.</p>
              )}
            </section>
          ) : (
            <section
              aria-label={`${tab} media grid`}
              className="grid grid-cols-3 gap-0.5 bg-slate-900 p-0.5"
            >
              {visiblePosts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => {
                    const playbackRoute = getMediaPlaybackRoute(post.content_type);
                    if (playbackRoute === "/reels") {
                      void navigate({ to: "/reels", search: { post: post.id } });
                    } else if (playbackRoute === "/videos") {
                      void navigate({ to: "/videos", search: { post: post.id, libraryFilter: "All", returnTo: window.location.pathname + window.location.search } });
                    } else {
                      setSelectedPost(post);
                    }
                  }}
                  aria-label={`Open ${post.caption || "profile media"}`}
                  className={`group relative overflow-hidden bg-slate-900 text-left ${presentation === "media" ? "aspect-[3/4]" : "aspect-[3/4]"}`}
                >
                  {post.media_type?.startsWith("video/") ? (
                    post.thumbnailSrc ? (
                      <NexoraMediaThumbnail
                        src={post.thumbnailSrc}
                        cacheKey={`media-poster:${(post.thumbnailSrc || "").split("?")[0]}`}
                        alt={post.caption || "Profile video"}
                        onError={() => void refreshProfileMedia(post, post.thumbnailSrc || "", "thumbnail")}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center text-xs">
                        <Video className="h-7 w-7 text-white/70" />
                        {post.caption || "Video preview unavailable"}
                      </div>
                    )
                  ) : post.mediaSrc ? (
                    <NexoraMediaThumbnail
                      src={post.mediaSrc}
                      cacheKey={`profile:${post.id}:media`}
                      alt={post.caption || "Profile media"}
                      onError={() => void refreshProfileMedia(post, post.mediaSrc || "", "media")}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center p-2 text-center text-xs">
                      {post.caption || "Text post"}
                    </div>
                  )}
                  {post.is_pinned && (
                    <span aria-label="Pinned post" title="Pinned to profile" className="absolute left-2 top-2 rounded-full bg-black/75 p-1.5 text-white shadow">
                      <Pin className="h-3.5 w-3.5 fill-current" />
                    </span>
                  )}
                  {post.media_type?.startsWith("video/") && (
                    <Video className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />
                  )}
                  {collaboratorsByPost[post.id]?.length ? (
                    <span className="absolute left-1.5 top-1.5 max-w-[90%] truncate rounded-full bg-black/75 px-2 py-1 text-[9px] font-semibold text-white backdrop-blur">
                      Collab · {collaboratorsByPost[post.id].map((person) => "@" + (person.handle ?? "creator")).join(" & ")}
                    </span>
                  ) : null}\n                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent p-1.5 text-[10px] text-slate-100">
                    <span>
                      <Heart className="mr-0.5 inline h-3 w-3 text-pink-400" />
                      {compactCount(post.likes)}
                    </span>
                    <span>
                      <MessageCircle className="mr-0.5 inline h-3 w-3 text-emerald-400" />
                      {post.comments === null ? "—" : compactCount(post.comments)}
                    </span>
                    <span>
                      <Share2 className="mr-0.5 inline h-3 w-3 text-amber-400" />
                      {compactCount(post.shares)}
                    </span>
                  </div>
                </button>
              ))}
              {!visiblePosts.length && (
                <div className="col-span-3 p-8 text-center text-sm text-slate-400">
                  {tab === "collabs"
                    ? "No public collaborations yet."
                    : "No posts to show in this tab yet."}
                </div>
              )}
            </section>
          )}
          {tab !== "reposts" && (
            <div ref={loadMoreSentinelRef} className="flex min-h-12 items-center justify-center px-4 py-4" aria-live="polite">
              {loadingMorePosts ? <span className="text-xs text-slate-400">Loading older posts…</span> : null}
              {!hasMorePosts && visiblePosts.length > 0 ? <span className="text-xs text-slate-500">You’re all caught up.</span> : null}
            </div>
          )}
        </>
      )}

      {selectedPost && (
        <div
          ref={postViewerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Viewing this creator's posts, reels and videos"
          className="fixed inset-0 z-[100] h-[100dvh] snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black text-white"
        >
          <div className="pointer-events-none fixed inset-x-0 top-0 z-[110] flex items-center justify-between bg-gradient-to-b from-black/90 to-transparent px-4 pb-8 pt-[calc(env(safe-area-inset-top)+12px)]">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">@{profile.handle}</p>
              <p className="text-[11px] text-white/60">Scroll to watch more from this profile</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPost(null)}
              aria-label="Close profile media viewer"
              className="pointer-events-auto rounded-full bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur"
            >
              Close ✕
            </button>
          </div>
          {visiblePosts.map((post) => (
            <ProfilePostDetail
              key={post.id}
              post={post}
              author={profile}
              isOwner={Boolean(user?.id && post.user_id === user.id)}
              isFollowing={graph.isFollowing}
              onFollow={() => { void graph.toggleFollow(); }}
              liked={likedPostIds.includes(post.id)}
              saved={savedPostIds.includes(post.id)}
              reposted={repostedPostIds.includes(post.id)}
              onLike={() => void togglePostLike(post)}
              onComment={() => setCommentsPostId(post.id)}
              onShare={() => void shareProfilePost(post)}
              onSave={() => void togglePostSave(post)}
              onRepost={() => void togglePostRepost(post)}
              onSettingChange={updateProfilePostSetting}
              onDelete={deleteProfilePost}
              onBoost={() => { void navigate({ to: "/promote-content" }); }}
              onInsights={() => { setPresentation("studio"); setSelectedPost(null); }}
              onEdit={editProfilePost}
              onAdjustPreview={() => { void navigate({ to: "/create" }); }}
              onPlaybackError={(failedUrl) => void refreshProfileMedia(post, failedUrl)}
            >
              <MediaComments
                postId={post.id}
                open={commentsPostId === post.id}
                variant="sheet"
                onClose={() => setCommentsPostId(null)}
                onCountChange={(count) => handleCommentCountChange(post.id, count)}
              />
            </ProfilePostDetail>
          ))}
        </div>
      )}

      <footer className="mx-4 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-400">
        ☁️ Offline Relay: Queue empty
      </footer>
    </main>
  );
}

function SummaryMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
      <span className="block text-[9px] text-slate-400">{label}</span>
      <span className="text-xs font-bold">{compactCount(value)}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
      <span className="block text-[10px] text-slate-400">{label}</span>
      <span className="text-sm font-bold">{value === null ? "—" : compactCount(value)}</span>
    </div>
  );
}

function compactCount(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}
