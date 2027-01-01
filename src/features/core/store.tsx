import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { validMessage, type Attachment } from "./tools";
import { useWorkspace } from "./workspace";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cleanupR2MediaObjects } from "@/lib/r2-media.functions";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";
import { firstPostMediaValue } from "@/lib/post-media-resolver";
import { getR2PostObjectKeys } from "@/lib/r2-post-cleanup";
import { collectFeedStorageSigningPaths, createSignedStorageUrlMap, resolveFeedMediaItems } from "@/lib/feed-media-signing";
import { appendUniqueFeedPosts, isFeedSessionCurrent, readFeedSessionCursor, shouldRefreshFeedSnapshot } from "@/lib/feed-session";
import { resolveMediaPostId } from "@/lib/media-post-id";
import { enqueueOfflineAction, getOfflineSnapshot, saveOfflineSnapshot, type OfflineActionBlob } from "@/lib/offline-storage";
import { syncNexoraOfflineActions } from "@/lib/offline-social-sync";
import { isRetryableOfflineSyncError } from "@/lib/offline-action-sync";
import { subscribeToNetworkStatus } from "@/lib/network-status";
import { useSession } from "@/lib/session";
import { getBlockedUserIds, getCachedBlockedUserIds } from "@/lib/user-blocks";
import {
  addCommentToPost,
  getMyRepostedPostIds,
  likePost,
  repostPost,
  sharePost,
  unrepostPost,
  unlikePost,
} from "@/lib/social-activity";
import {
  seedTxns,
  type Conversation,
  type Post,
  type Txn,
} from "./data";

type ProfileLookup = { display_name?: string | null; handle?: string | null; avatar_url?: string | null };

// ---------- Shared identity + permissions (Pulse Passport) ----------
export type Passport = {
  name: string;
  handle: string;
  bio: string;
  avatarUrl?: string | null;
  reputation: number;
  interests: string[];
  share: { interests: boolean; location: boolean; reputation: boolean; activity: boolean };
};

// ---------- Event layer ----------
export type AppEvent = { id: string; type: string; detail: string; at: number };

// ---------- Offline relay ----------
export type RelayItem = {
  id: string;
  kind: "message" | "post" | "draft";
  label: string;
  payload: unknown;
};

type State = {
  posts: Post[];
  postsLoading: boolean;
  hasMorePosts: boolean;
  loadingMorePosts: boolean;
  liked: Set<string>;
  saved: Set<string>;
  reposted: Set<string>;
  conversations: Conversation[];
  balance: number;
  txns: Txn[];
  passport: Passport;
  online: boolean;
  relay: RelayItem[];
  events: AppEvent[];
};

type Ctx = State & {
  loadMorePosts(): Promise<void>;
  toggleLike(id: string): void;
  toggleSave(id: string): void;
  addComment(id: string, text: string): void;
  share(id: string): void;
  repost(id: string): void;
  deletePost(id: string): Promise<boolean>;
    createPost(
    p: Omit<Post, "id" | "likes" | "comments" | "shares" | "createdAt" | "creatorId">,
    draftId?: string,
    persistedId?: string,
    offlinePayload?: { row: Record<string, unknown>; blobs: OfflineActionBlob[] },
  ): void;
  sendMessage(convId: string, text: string, attachments?: Attachment[], replyTo?: string): void;
  startConversation(creatorId: string): string;
  editMessage(convId: string, messageId: string, text: string): void;
  deleteMessage(convId: string, messageId: string): void;
  markConversationRead(convId: string): void;
  sendMoney(to: string, amount: number, note: string): void;
  creditWallet(amount: number, label: string): void;
  updatePassport(p: Partial<Passport>): void;
  setOnline(v: boolean): void;
  syncRelay(): void;
  emit(type: string, detail: string): void;
};

const AppCtx = createContext<Ctx | null>(null);
const uid = () => Math.random().toString(36).slice(2, 9);
const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function AppProvider({ children }: { children: ReactNode }) {
  const { notify, preferences, removeDraft } = useWorkspace();
  const { user } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const feedSessionRef = useRef<string | null>(null);
  const feedPositionRef = useRef(0);
  const feedLoadingRef = useRef(false);
  const blockedUserIdsRef = useRef<Set<string>>(new Set());
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [reposted, setReposted] = useState<Set<string>>(new Set());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [balance, setBalance] = useState(24680.5);
  const [txns, setTxns] = useState(seedTxns);
  const [online, setOnlineState] = useState(true);

  useEffect(() => subscribeToNetworkStatus(window, setOnlineState), []);

  useEffect(() => {
    const updateBlockedUsers = (event: Event) => {
      const detail = (event as CustomEvent<{ blockedUserIds?: string[] }>).detail;
      if (!Array.isArray(detail?.blockedUserIds)) return;
      const next = new Set(detail.blockedUserIds);
      blockedUserIdsRef.current = next;
      setPosts((current) => current.filter((post) => post.creatorId === "me" || !next.has(post.creatorId)));
    };
    window.addEventListener("nexora:user-blocks-updated", updateBlockedUsers);
    return () => window.removeEventListener("nexora:user-blocks-updated", updateBlockedUsers);
  }, []);

  useEffect(() => {
    const reconcile = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; actionId?: string; serverId?: string }>).detail;
      if (detail?.kind !== "post.comment" || !detail.actionId || !detail.serverId) return;
      setPosts((current) => current.map((post) => ({
        ...post,
        comments: post.comments.map((comment) => comment.id === "offline-" + detail.actionId
          ? { ...comment, id: detail.serverId! }
          : comment),
      })));
    };
    window.addEventListener("nexora:offline-action-synced", reconcile);
    return () => window.removeEventListener("nexora:offline-action-synced", reconcile);
  }, []);

  useEffect(() => {
    if (!user?.id || !online) return;
    let active = true;
    const flush = () => {
      void syncNexoraOfflineActions(user.id).then((summary) => {
        if (!active) return;
        if (summary.synced > 0) toast.success("Synced " + summary.synced + " offline action" + (summary.synced === 1 ? "" : "s") + ".");
        if (summary.conflicts > 0) toast.error(summary.conflicts + " offline action(s) need attention.");
      }).catch((error) => {
        console.error("Offline action sync failed:", error);
      });
    };
    window.addEventListener("nexora:offline-action-enqueued", flush);
    flush();
    return () => {
      active = false;
      window.removeEventListener("nexora:offline-action-enqueued", flush);
    };
  }, [online, user?.id]);
  const [relay, setRelay] = useState<RelayItem[]>([]);
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [passport, setPassport] = useState<Passport>({
  name: "NEXORA User",
  handle: "nexorauser",
  bio: "",
  avatarUrl: null,
  reputation: 0,
  interests: [],
  share: { interests: false, location: false, reputation: false, activity: false },
});

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void getBlockedUserIds(true).then((ids) => {
      if (!active) return;
      const next = new Set(ids);
      blockedUserIdsRef.current = next;
      setPosts((current) => current.filter((post) => post.creatorId === "me" || !next.has(post.creatorId)));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    setConversations([]);
    setPosts([]);
    if (!user) { setPosts([]); setPostsLoading(false); setHasMorePosts(false); feedSessionRef.current = null; feedPositionRef.current = 0; blockedUserIdsRef.current = new Set(); return; }
    blockedUserIdsRef.current = new Set(getCachedBlockedUserIds(user.id));
    feedSessionRef.current = null;
    feedPositionRef.current = 0;
    setHasMorePosts(true);
    setPostsLoading(true);
    void (async () => {
      let hasCachedHomeFeed = false;
      try {
        const cachedHomeFeed = await getOfflineSnapshot<Post[]>(`home-feed:${user.id}`).catch(() => null);
        if (cachedHomeFeed?.length) {
          setPosts(cachedHomeFeed.filter((post) => post.creatorId === "me" || !blockedUserIdsRef.current.has(post.creatorId)));
          setPostsLoading(false);
          hasCachedHomeFeed = true;
        }
            const { data: ownProfile, error: ownProfileError } = await (supabase as any)
  .from("profiles")
  .select("display_name, handle, bio, interests, settings, avatar_url")
  .eq("id", user.id)
  .maybeSingle();

if (ownProfileError) {
  console.error("Could not load your profile:", ownProfileError.message);
}

if (ownProfile) {
  const emailName = user.email?.split("@")[0] ?? "";

  setPassport((current) => ({
    ...current,
    name:
      ownProfile.display_name ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      emailName ||
      "NEXORA User",
    handle:
      ownProfile.handle ||
      user.user_metadata?.handle ||
      emailName.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() ||
      user.id.slice(0, 8),
    bio: ownProfile.bio || "",
    avatarUrl: ownProfile.avatar_url ?? null,
    interests: ownProfile.interests ?? current.interests,
    share: ownProfile.settings?.share ?? current.share,
  }));
}
      const { data: feedSessionId, error: feedSessionError } = await (supabase as any)
        .rpc("create_nexora_feed_session");
      if (feedSessionError) throw feedSessionError;
      if (!feedSessionId) throw new Error("Could not create a Home feed session.");
      feedSessionRef.current = feedSessionId;
      const { data: savedPosts, error: feedError } = await (supabase as any).rpc(
        "get_nexora_feed_session_page",
        { p_session_id: feedSessionId, p_after_position: 0, p_limit: 40 },
      );
      if (feedError) throw feedError;
      const initialFeedCursor = readFeedSessionCursor(savedPosts ?? [], 0);
      feedPositionRef.current = initialFeedCursor.position;
      setHasMorePosts(initialFeedCursor.hasMore);

      // Publish lightweight post cards as soon as the feed query returns.
      // Profile, reaction and signed-media hydration must not make a real feed
      // appear empty while secondary requests are still completing.
      const visibleSavedPosts = (savedPosts ?? []).filter((row: any) => !blockedUserIdsRef.current.has(row.user_id));
      const basicPosts = visibleSavedPosts.map((row: any) => ({
        id: row.id,
        mediaPostId: row.id,
        mediaStorageProvider: row.media_storage_provider ?? "supabase",
        creatorId: row.user_id === user.id ? "me" : (row.user_id ?? "me"),
        creatorName: row.user_id === user.id ? (ownProfile?.display_name ?? passport.name) : "NEXORA member",
        creatorHandle: row.user_id === user.id ? (ownProfile?.handle ?? passport.handle) : "",
        creatorAvatarUrl: row.user_id === user.id ? (ownProfile?.avatar_url ?? null) : null,
        caption: row.caption ?? "",
        image: /^https?:\/\//i.test(row.media_url ?? "") ? row.media_url : undefined,
        mediaType: row.media_type ?? undefined,
        mediaItems: Array.isArray(row.media_items) ? row.media_items : [],
        mediaPending: true,
        kind: row.content_type === "reel" ? "short" : row.content_type === "video" ? "video" : "post",
        duration: row.duration_seconds == null ? undefined : `${Math.floor(row.duration_seconds / 60)}:${String(row.duration_seconds % 60).padStart(2, "0")}`,
        audience: row.audience ?? "public",
        tags: row.tags ?? [],
        filter: "original",
        format: "landscape",
        aspectRatio: row.aspect_ratio ?? null,
        frameRatio: row.framing_aspect_ratio ?? "original",
        focalX: Number(row.focal_x ?? 50),
        focalY: Number(row.focal_y ?? 50),
        zoom: Number(row.zoom ?? 1),
        dominantColor: row.dominant_color ?? null,
        likes: Number(row.like_count ?? 0),
        comments: [],
        shares: Number(row.share_count ?? 0),
        reposts: Number(row.repost_count ?? 0),
        views: Number(row.view_count ?? 0),
        createdAt: row.created_at,
      } as unknown as Post));
      setPosts(basicPosts);
      hasCachedHomeFeed = basicPosts.length > 0;
      void saveOfflineSnapshot(`home-feed:${user.id}`, basicPosts).catch(() => undefined);

      const [
        { data: savedMessages },
        { data: myLikedPostIds },
        myRepostedPostIds,
        { data: savedComments },
      ] = await Promise.all([
        (supabase as any)
          .from("message_threads")
          .select("id, conversation_key, body, metadata, created_at")
          .eq("sender_id", user.id)
          .order("created_at", { ascending: false })
          .limit(500),
        supabase.rpc("get_my_liked_user_media_posts"),
        getMyRepostedPostIds().catch(() => []),
        (supabase as any)
          .from("user_media_post_comments")
          .select("id, post_id, user_id, text, created_at")
          .in("post_id", visibleSavedPosts.map((post: any) => post.id))
          .order("created_at", { ascending: true })
          .limit(1000),
      ]);

      setLiked(
        new Set(
          (myLikedPostIds ?? []).map((id: string) => id),
        ),
      );
            setReposted(new Set(myRepostedPostIds ?? []));
      const postAuthorIds = [...new Set(visibleSavedPosts.map((post: any) => post.user_id).filter(Boolean))];
      const { data: postAuthorProfiles, error: postAuthorError } = await (supabase as any)
        .rpc("get_post_author_profiles", { target_user_ids: postAuthorIds });
      if (postAuthorError) console.error("Could not load post authors:", postAuthorError.message);
      const postAuthorById = new Map<string, ProfileLookup>((postAuthorProfiles ?? []).map((profile: any) => [profile.id, profile as ProfileLookup]));
      const commentUserIds = [
  ...new Set((savedComments ?? []).map((comment: any) => comment.user_id)),
];

const { data: commentProfiles, error: commentProfilesError } = await (supabase as any)
  .rpc("get_public_comment_profiles", {
    target_user_ids: commentUserIds,
  });

if (commentProfilesError) {
  console.error("Could not load comment profiles:", commentProfilesError.message);
}

const commentProfileById = new Map<string, ProfileLookup>(
  (commentProfiles ?? []).map((profile: any) => [profile.id, profile as ProfileLookup]),
);
      const { data: myBookmarks, error: bookmarkError } = await (supabase as any)
  .from("user_media_post_bookmarks")
  .select("post_id")
  .eq("user_id", user.id)
  .in("post_id", visibleSavedPosts.map((post: any) => post.id));

if (bookmarkError) {
  console.error("Could not load bookmarks:", bookmarkError.message);
} else {
  setSaved(new Set((myBookmarks ?? []).map((item: any) => item.post_id)));
}
      const { mediaPaths: initialMediaPaths, thumbnailPaths: initialThumbnailPaths } =
        collectFeedStorageSigningPaths(visibleSavedPosts);
      const [initialMediaSigned, initialThumbnailSigned] = await Promise.all([
        initialMediaPaths.length
          ? supabase.storage.from("post-media").createSignedUrls(initialMediaPaths, 3600)
          : Promise.resolve({ data: [] }),
        initialThumbnailPaths.length
          ? supabase.storage.from("post-media").createSignedUrls(initialThumbnailPaths, 3600)
          : Promise.resolve({ data: [] }),
      ]);
      const initialMediaUrlByPath = createSignedStorageUrlMap(initialMediaSigned.data);
      const initialThumbnailUrlByPath = createSignedStorageUrlMap(initialThumbnailSigned.data);
      if (visibleSavedPosts.length) {
        const hydratedPosts = await Promise.all(
          visibleSavedPosts.map(async (row: any) => {
            let image: string | undefined;
            let thumbnailUrl: string | undefined;
            const media = firstPostMediaValue(row.media_url);
            if (row.media_storage_provider === "r2") {
              image = await getFreshR2MediaPlaybackUrl(row.id, "media");
            } else if (media) {
              if (/^https?:\/\//i.test(media)) {
                image = media;
              } else {
                image = initialMediaUrlByPath.get(row.media_storage_key || media);
              }
            }
            if (row.thumbnail_storage_provider === "r2") {
              thumbnailUrl = await getFreshR2MediaPlaybackUrl(row.id, "thumbnail");
            } else if (row.thumbnail_url) {
              const thumbnailValue = firstPostMediaValue(row.thumbnail_url);
              if (thumbnailValue && /^https?:\/\//i.test(thumbnailValue)) thumbnailUrl = thumbnailValue;
              else if (thumbnailValue) {
                thumbnailUrl = initialThumbnailUrlByPath.get(row.thumbnail_storage_key || thumbnailValue);
              }
            }
            return {
              id: row.id,
              mediaPostId: row.id,
              mediaStorageProvider: row.media_storage_provider ?? "supabase",
              mediaStorageKey: row.media_storage_key ?? null,
              creatorId: row.user_id === user.id ? "me" : (row.user_id ?? "me"),
              creatorName: row.user_id === user.id ? (ownProfile?.display_name ?? passport.name) : (postAuthorById.get(row.user_id)?.display_name ?? "NEXORA member"),
              creatorHandle: row.user_id === user.id ? (ownProfile?.handle ?? passport.handle) : (postAuthorById.get(row.user_id)?.handle ?? ""),
              creatorAvatarUrl: row.user_id === user.id ? (ownProfile?.avatar_url ?? null) : (postAuthorById.get(row.user_id)?.avatar_url ?? null),
              caption: row.caption ?? "",
              image,
              thumbnailUrl,
              mediaType: row.media_type ?? undefined,
            mediaItems: resolveFeedMediaItems(row.media_items, row.media_url, row.media_type, initialMediaUrlByPath, image, row.media_storage_provider),
              mediaPending: false,
              kind: row.content_type === "reel" ? "short" : row.content_type === "video" ? "video" : "post",
              duration: row.duration_seconds == null ? undefined : `${Math.floor(row.duration_seconds / 60)}:${String(row.duration_seconds % 60).padStart(2, "0")}`,
              audience: row.audience ?? "public",
              tags: row.tags ?? [],
              filter: "original",
              format: "landscape",
              aspectRatio: row.aspect_ratio ?? null,
              frameRatio: row.framing_aspect_ratio ?? "original",
              focalX: Number(row.focal_x ?? 50),
              focalY: Number(row.focal_y ?? 50),
              zoom: Number(row.zoom ?? 1),
              dominantColor: row.dominant_color ?? null,
              likes: Number(row.like_count ?? 0),
                            comments: (savedComments ?? [])
                .filter((comment: any) => comment.post_id === row.id)
                .map((comment: any) => ({
  id: comment.id,
  author:
  comment.user_id === user.id
    ? passport.handle
    : commentProfileById.get(comment.user_id)?.handle ??
      commentProfileById.get(comment.user_id)?.display_name ??
      "member",
  text: comment.text,
  createdAt: comment.created_at,
})),
                  shares: Number(row.share_count ?? 0),
              reposts: Number(row.repost_count ?? 0),
              views: Number(row.view_count ?? 0),
              createdAt: row.created_at,
            } as unknown as Post;
          }),
        );
        setPosts(hydratedPosts);
        void saveOfflineSnapshot(`home-feed:${user.id}`, hydratedPosts).catch(() => undefined);
      } else {
        setPosts([]);
      }
      if (savedMessages?.length) {
        const grouped = savedMessages.slice().reverse().reduce((groups: Record<string, any[]>, row: any) => {
          (groups[row.conversation_key] ??= []).push(row);
          return groups;
        }, {});
        setConversations(Object.entries(grouped).map(([id, rows]) => ({
          id,
          creatorId: id,
          ownerId: user.id,
          unread: 0,
          messages: (rows as any[]).map((row: any) => ({
            id: row.id,
            from: "me" as const,
            text: row.body,
            attachments: row.metadata?.attachments ?? [],
            replyTo: row.metadata?.replyTo,
            at: new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            status: "sent" as const,
          })),
        })));
      }
      } catch (error) {
        feedSessionRef.current = null;
        feedPositionRef.current = 0;
        setHasMorePosts(false);
        console.error("NEXORA feed hydration failed:", error);
        if (!hasCachedHomeFeed) {
          const cachedHomeFeed = await getOfflineSnapshot<Post[]>(`home-feed:${user.id}`).catch(() => null);
          if (cachedHomeFeed?.length) {
            setPosts(cachedHomeFeed);
            toast("Showing your saved Home feed offline.");
          } else {
            toast.error("Your Home feed is unavailable offline. Reconnect to refresh it.");
          }
        } else {
          toast("You're offline. Showing your saved Home feed.");
        }
      } finally {
        setPostsLoading(false);
      }
    })();
  }, [user]);

  // Keep the Home feed live after the initial hydration. Realtime handles
  // normal publish/edit/delete events; a quiet 30s catch-up covers mobile drops.
  useEffect(() => {
    if (!user?.id) return;
    let disposed = false;
    let refreshing = false;
    let refreshAgain = false;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;

    const refreshFeed = async () => {
      if (refreshing) { refreshAgain = true; return; }
      refreshing = true;
      try {
        const sessionId = feedSessionRef.current;
        if (!sessionId) return;
        const { data: rows, error } = await (supabase as any).rpc("get_nexora_feed_session_page", {
          p_session_id: sessionId,
          p_after_position: 0,
          p_limit: 40,
        });
        if (error) throw error;
        const allFeedRows = rows ?? [];
        const feedRows = allFeedRows.filter((row: any) => !blockedUserIdsRef.current.has(row.user_id));
        const authorIds = [...new Set(feedRows.map((row: any) => row.user_id).filter(Boolean))];
        const { mediaPaths, thumbnailPaths } = collectFeedStorageSigningPaths(feedRows);
        const [profilesResult, mediaSigned, thumbnailSigned] = await Promise.all([
          (supabase as any).rpc("get_post_author_profiles", { target_user_ids: authorIds }),
          mediaPaths.length
            ? supabase.storage.from("post-media").createSignedUrls(mediaPaths, 3600)
            : Promise.resolve({ data: [] }),
          thumbnailPaths.length
            ? supabase.storage.from("post-media").createSignedUrls(thumbnailPaths, 3600)
            : Promise.resolve({ data: [] }),
        ]);
        if (profilesResult.error) console.error("Could not refresh Home feed authors:", profilesResult.error.message);
        const profileById = new Map<string, ProfileLookup>((profilesResult.data ?? []).map((profile: any) => [profile.id, profile as ProfileLookup]));
        const mediaUrlByPath = createSignedStorageUrlMap(mediaSigned.data);
        const thumbnailUrlByPath = createSignedStorageUrlMap(thumbnailSigned.data);
        const hydrated = await Promise.all(feedRows.map(async (row: any) => {
          let image: string | undefined;
          let thumbnailUrl: string | undefined;
          const mediaValue = firstPostMediaValue(row.media_url);
          if (row.media_storage_provider === "r2") {
            image = await getFreshR2MediaPlaybackUrl(row.id, "media");
          } else if (mediaValue) {
            image = /^https?:\/\//i.test(mediaValue)
              ? mediaValue
              : mediaUrlByPath.get(row.media_storage_key || mediaValue);
          }
          if (row.thumbnail_storage_provider === "r2") {
            thumbnailUrl = await getFreshR2MediaPlaybackUrl(row.id, "thumbnail");
          } else if (row.thumbnail_url) {
            thumbnailUrl = /^https?:\/\//i.test(row.thumbnail_url)
              ? row.thumbnail_url
              : thumbnailUrlByPath.get(row.thumbnail_storage_key || row.thumbnail_url);
          }
          const author = profileById.get(row.user_id);
          return {
            id: row.id,
            mediaPostId: row.id,
            mediaStorageProvider: row.media_storage_provider ?? "supabase",
            creatorId: row.user_id === user.id ? "me" : row.user_id,
            creatorName: author?.display_name ?? "NEXORA member",
            creatorHandle: author?.handle ?? "",
            creatorAvatarUrl: author?.avatar_url ?? null,
            caption: row.caption ?? "",
            image,
            thumbnailUrl,
            mediaType: row.media_type ?? undefined,
            mediaItems: resolveFeedMediaItems(row.media_items, row.media_url, row.media_type, mediaUrlByPath, image, row.media_storage_provider),
            mediaPending: false,
            kind: row.content_type === "reel" ? "short" : row.content_type === "video" ? "video" : "post",
            duration: row.duration_seconds == null ? undefined : `${Math.floor(row.duration_seconds / 60)}:${String(row.duration_seconds % 60).padStart(2, "0")}`,
            audience: row.audience ?? "public",
            tags: row.tags ?? [],
            filter: "original",
            format: "landscape",
            aspectRatio: row.aspect_ratio ?? null,
            frameRatio: row.framing_aspect_ratio ?? "original",
            focalX: Number(row.focal_x ?? 50),
            focalY: Number(row.focal_y ?? 50),
            zoom: Number(row.zoom ?? 1),
            dominantColor: row.dominant_color ?? null,
            likes: Number(row.like_count ?? 0),
            comments: [],
            shares: Number(row.share_count ?? 0),
            reposts: Number(row.repost_count ?? 0),
            views: Number(row.view_count ?? 0),
            createdAt: row.created_at,
          } as unknown as Post;
        }));
        if (!disposed && feedSessionRef.current === sessionId) {
          const refreshedCursor = readFeedSessionCursor(allFeedRows, 0);
          feedPositionRef.current = Math.max(feedPositionRef.current, refreshedCursor.position);
          setHasMorePosts(refreshedCursor.hasMore);
          setPosts((current) => {
            const freshIds = new Set(hydrated.map((post) => post.id));
            const refreshed = hydrated.map((post) => ({
              ...post,
              comments: current.find((old) => old.id === post.id)?.comments ?? [],
            }));
            const visibleRefreshed = refreshed.filter((post) => post.creatorId === "me" || !blockedUserIdsRef.current.has(post.creatorId));
            return [...visibleRefreshed, ...current.filter((post) => !freshIds.has(post.id))].filter((post) => post.creatorId === "me" || !blockedUserIdsRef.current.has(post.creatorId));
          });
        }
      } catch (error) {
        console.error("Live Home feed refresh failed:", error);
      } finally {
        refreshing = false;
        if (refreshAgain && !disposed) {
          refreshAgain = false;
          void refreshFeed();
        }
      }
    };

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => void refreshFeed(), 350);
    };

    window.addEventListener("nexora:user-blocks-updated", scheduleRefresh);


    const channel = supabase
      .channel(`home-feed-live-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "user_media_posts" }, (payload: any) => {
        if (payload.eventType === "DELETE" && payload.old?.id) {
          setPosts((current) => current.filter((post) => post.id !== payload.old.id));
        }
        if (shouldRefreshFeedSnapshot(payload.eventType)) scheduleRefresh();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void refreshFeed();
      });
    const catchUp = setInterval(() => void refreshFeed(), 30000);

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener("nexora:user-blocks-updated", scheduleRefresh);
      clearInterval(catchUp);
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const loadMorePosts = useCallback(async () => {
    const sessionId = feedSessionRef.current;
    if (!user?.id || !sessionId || feedLoadingRef.current || !hasMorePosts) return;
    feedLoadingRef.current = true;
    setLoadingMorePosts(true);
    try {
      // Continue from the last committed snapshot position. A failed request
      // leaves this cursor untouched so retrying cannot skip older posts.
      const afterPosition = feedPositionRef.current;
      const { data: rows, error } = await (supabase as any).rpc("get_nexora_feed_session_page", {
        p_session_id: sessionId,
        p_after_position: afterPosition,
        p_limit: 40,
      });
      if (error) throw error;
      if (!isFeedSessionCurrent(sessionId, feedSessionRef.current)) return;
      const page = rows ?? [];
      if (!page.length) {
        setHasMorePosts(false);
        return;
      }
      const nextFeedCursor = readFeedSessionCursor(page, afterPosition);
      const visiblePage = page.filter((row: any) => !blockedUserIdsRef.current.has(row.user_id));
      if (!visiblePage.length) {
        feedPositionRef.current = nextFeedCursor.position;
        setHasMorePosts(nextFeedCursor.hasMore);
        return;
      }
      const authorIds = [...new Set(visiblePage.map((row: any) => row.user_id).filter(Boolean))];
      const { mediaPaths, thumbnailPaths } = collectFeedStorageSigningPaths(visiblePage);
      const [{ data: profiles }, { data: likedRows }, { data: repostRows }, { data: bookmarks }, mediaSigned, thumbnailSigned] = await Promise.all([
        (supabase as any).rpc("get_post_author_profiles", { target_user_ids: authorIds }),
        (supabase as any).from("user_media_post_likes").select("post_id")
          .eq("user_id", user.id).in("post_id", visiblePage.map((row: any) => row.id)),
        (supabase as any).from("user_media_post_reposts").select("post_id")
          .eq("user_id", user.id).in("post_id", visiblePage.map((row: any) => row.id)),
        (supabase as any).from("user_media_post_bookmarks").select("post_id")
          .eq("user_id", user.id).in("post_id", visiblePage.map((row: any) => row.id)),
        mediaPaths.length ? supabase.storage.from("post-media").createSignedUrls(mediaPaths, 3600) : Promise.resolve({ data: [] }),
        thumbnailPaths.length ? supabase.storage.from("post-media").createSignedUrls(thumbnailPaths, 3600) : Promise.resolve({ data: [] }),
      ]);
      const profileById = new Map<string, ProfileLookup>((profiles ?? []).map((profile: any) => [profile.id, profile as ProfileLookup]));
      const mediaUrlByPath = createSignedStorageUrlMap(mediaSigned.data);
      const thumbnailUrlByPath = createSignedStorageUrlMap(thumbnailSigned.data);
      const hydrated = await Promise.all(visiblePage.map(async (row: any) => {
        let image: string | undefined;
        let thumbnailUrl: string | undefined;
        const mediaValue = firstPostMediaValue(row.media_url);
        if (row.media_storage_provider === "r2") image = await getFreshR2MediaPlaybackUrl(row.id, "media");
        else if (mediaValue) {
          image = /^https?:\/\//i.test(mediaValue)
            ? mediaValue
            : mediaUrlByPath.get(row.media_storage_key || mediaValue);
        }
        if (row.thumbnail_storage_provider === "r2") thumbnailUrl = await getFreshR2MediaPlaybackUrl(row.id, "thumbnail");
        else if (row.thumbnail_url) {
          thumbnailUrl = (row.thumbnail_url.startsWith("http://") || row.thumbnail_url.startsWith("https://"))
            ? row.thumbnail_url
            : thumbnailUrlByPath.get(row.thumbnail_storage_key || row.thumbnail_url);
        }
        const author = profileById.get(row.user_id);
        return {
          id: row.id,
          mediaPostId: row.id,
          mediaStorageProvider: row.media_storage_provider ?? "supabase",
          creatorId: row.user_id === user.id ? "me" : row.user_id,
          creatorName: author?.display_name ?? "NEXORA member",
          creatorHandle: author?.handle ?? "",
          creatorAvatarUrl: author?.avatar_url ?? null,
          caption: row.caption ?? "",
          image,
          thumbnailUrl,
          mediaType: row.media_type ?? undefined,
          mediaItems: resolveFeedMediaItems(row.media_items, row.media_url, row.media_type, mediaUrlByPath, image, row.media_storage_provider),
          mediaPending: false,
          kind: row.content_type === "reel" ? "short" : row.content_type === "video" ? "video" : "post",
          duration: row.duration_seconds == null ? undefined : `${Math.floor(row.duration_seconds / 60)}:${String(row.duration_seconds % 60).padStart(2, "0")}`,
          audience: row.audience ?? "public",
          tags: row.tags ?? [],
          filter: "original",
          format: "landscape",
          aspectRatio: row.aspect_ratio ?? null,
          frameRatio: row.framing_aspect_ratio ?? "original",
          focalX: Number(row.focal_x ?? 50),
          focalY: Number(row.focal_y ?? 50),
          zoom: Number(row.zoom ?? 1),
          dominantColor: row.dominant_color ?? null,
          likes: Number(row.like_count ?? 0),
          comments: [],
          shares: Number(row.share_count ?? 0),
          reposts: Number(row.repost_count ?? 0),
          views: Number(row.view_count ?? 0),
          createdAt: row.created_at,
        } as unknown as Post;
      }));
      if (!isFeedSessionCurrent(sessionId, feedSessionRef.current)) return;
      const pageIds = new Set(visiblePage.map((row: any) => row.id));
      setLiked((current) => new Set([...current, ...(likedRows ?? []).map((row: any) => row.post_id).filter((id: string) => pageIds.has(id))]));
      setReposted((current) => new Set([...current, ...(repostRows ?? []).map((row: any) => row.post_id).filter((id: string) => pageIds.has(id))]));
      setSaved((current) => new Set([...current, ...(bookmarks ?? []).map((row: any) => row.post_id)]));
      setPosts((current) => appendUniqueFeedPosts(current, hydrated.filter((post) => post.creatorId === "me" || !blockedUserIdsRef.current.has(post.creatorId))));
      feedPositionRef.current = nextFeedCursor.position;
      setHasMorePosts(nextFeedCursor.hasMore);
    } catch (error) {
      if (!isFeedSessionCurrent(sessionId, feedSessionRef.current)) return;
      console.error("Could not load older Home posts:", error);
      const message = error instanceof Error ? error.message : String((error as any)?.message ?? "");
      if (message.includes("Feed session expired or unavailable")) {
        setHasMorePosts(false);
        toast.error("Your Home feed session expired. Refresh the page to start a new one.");
      } else {
        toast.error("Older posts could not be loaded. Please try again.");
      }
    } finally {
      feedLoadingRef.current = false;
      setLoadingMorePosts(false);
    }
  }, [user?.id, hasMorePosts]);

  const emit = useCallback((type: string, detail: string) => {
    setEvents((e) => [{ id: uid(), type, detail, at: Date.now() }, ...e].slice(0, 30));
  }, []);

  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    set((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const value: Ctx = useMemo(
    () => ({
      posts,
      postsLoading,
      hasMorePosts,
      loadingMorePosts,
      liked,
      saved,
      reposted,
      conversations,
      balance,
      txns,
      passport,
      online,
      relay,
      events,
      emit,
      loadMorePosts,
            toggleLike: (id) => {
        const isCurrentlyLiked = liked.has(id);
        toggle(setLiked, id);
        emit("post.like", id);

        if (!user) return;
        if (!online) {
          void enqueueOfflineAction({
            id: crypto.randomUUID(),
            ownerId: user.id,
            kind: isCurrentlyLiked ? "post.unlike" : "post.like",
            payload: { postId: id },
          }).then(() => toast.info("Reaction saved on this device. It will sync when you reconnect."))
            .catch(() => { toggle(setLiked, id); toast.error("Reaction could not be saved offline."); });
          return;
        }

        void (async () => {
          try {
            const updatedCount = await (
              isCurrentlyLiked ? unlikePost(id) : likePost(id)
            );
            if (!isCurrentlyLiked) {
              void (supabase as any).rpc("bump_nexora_pillar_affinity", {
                p_post_id: id,
                p_delta: 0.05,
              });
            }

            setPosts((currentPosts) =>
              currentPosts.map((post) =>
                post.id === id
                  ? { ...post, likes: updatedCount }
                  : post,
              ),
            );
          } catch (error) {
            toggle(setLiked, id);
            toast.error("Could not update like state.");
          }
        })();
      },
      toggleSave: async (id) => {
  if (!user) {
    toast.error("Sign in to bookmark posts.");
    return;
  }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
  toast.error("This sample post cannot be bookmarked yet.");
  return;
  }

  const wasSaved = saved.has(id);
  toggle(setSaved, id);

  if (!online) {
    void enqueueOfflineAction({
      id: crypto.randomUUID(),
      ownerId: user.id,
      kind: wasSaved ? "post.unbookmark" : "post.bookmark",
      payload: { postId: id },
    }).then(() => toast.info("Bookmark saved on this device. It will sync when you reconnect."))
      .catch(() => { toggle(setSaved, id); toast.error("Bookmark could not be saved offline."); });
    return;
  }

  try {
    if (wasSaved) {
      const { error } = await (supabase as any)
        .from("user_media_post_bookmarks")
        .delete()
        .eq("user_id", user.id)
        .eq("post_id", id);

      if (error) throw error;
      toast("Removed bookmark");
    } else {
      const { error } = await (supabase as any)
        .from("user_media_post_bookmarks")
        .insert({ user_id: user.id, post_id: id });

      if (error) throw error;
      void (supabase as any).rpc("bump_nexora_pillar_affinity", {
        p_post_id: id,
        p_delta: 0.15,
      });
      toast("Bookmarked");
    }
  } catch (error) {
  toggle(setSaved, id);
  console.error("Bookmark error:", error);

  const message = (error as any)?.message ?? String(error);
  toast.error(`Bookmark error: ${message}`);
  }
},
            addComment: async (id, text) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        if (!user) {
          toast.error("Sign in to comment.");
          return;
        }

        if (!online) {
          const requestId = crypto.randomUUID();
          void enqueueOfflineAction({
            id: requestId,
            ownerId: user.id,
            kind: "post.comment",
            payload: { postId: id, text: trimmed },
          }).then(() => {
            setPosts((current) => current.map((post) => post.id === id ? {
              ...post,
              comments: [...post.comments, {
                id: "offline-" + requestId,
                author: passport.handle,
                text: trimmed,
                createdAt: new Date().toISOString(),
              }],
            } : post));
            emit("post.comment", id);
            toast.info("Comment saved on this device. It will sync when you reconnect.");
          }).catch(() => toast.error("Comment could not be saved offline."));
          return;
        }

        try {
          const savedCommentId = await addCommentToPost(id, trimmed);

          if (!savedCommentId) {
            throw new Error("Comment was not saved.");
          }

          setPosts((ps) =>
            ps.map((p) =>
              p.id === id
                ? {
                    ...p,
                    comments: [
                      ...p.comments,
{
  id: String(savedCommentId),
  author: passport.handle,
  text: trimmed,
  createdAt: new Date().toISOString(),
},
                    ],
                  }
                : p,
            ),
          );

          emit("post.comment", id);
        } catch (error) {
  console.error("Comment save error:", error);
  const message = (error as any)?.message ?? String(error);
  toast.error(`Comment error: ${message}`);
        }
      },
            share: async (id) => {
        const url =
          typeof window !== "undefined"
            ? `${window.location.origin}/?post=${id}`
            : "";

        if (!navigator.clipboard) {
          toast.error("Clipboard unavailable. Copy the page address from your browser.");
          return;
        }

        try {
          await navigator.clipboard.writeText(url);

          if (user) {
            const updatedCount = await sharePost(id);
            setPosts((ps) =>
              ps.map((p) =>
                p.id === id ? { ...p, shares: updatedCount } : p,
              ),
            );
          }

          toast.success("Link copied to clipboard");
        } catch {
          toast.error("Share could not be completed. Please try again.");
        }
      },

      repost: async (id) => {
        if (!user) {
          toast.error("Sign in to repost.");
          return;
        }

        const wasReposted = reposted.has(id);
        const actionId = crypto.randomUUID();
        const actionKind = wasReposted ? "post.unrepost" : "post.repost";
        setReposted((current) => {
          const next = new Set(current);
          if (wasReposted) next.delete(id);
          else next.add(id);
          return next;
        });

        const queueRepost = async () => {
          await enqueueOfflineAction({
            id: actionId,
            ownerId: user.id,
            kind: actionKind,
            payload: { postId: id },
          });
          toast.info("Repost saved on this device. It will sync when you reconnect.");
        };

        if (!online) {
          void queueRepost().catch(() => {
            setReposted((current) => {
              const next = new Set(current);
              if (wasReposted) next.add(id);
              else next.delete(id);
              return next;
            });
            toast.error("Repost could not be saved offline.");
          });
          return;
        }

        try {
          const updatedCount = wasReposted ? await unrepostPost(id) : await repostPost(id);
          setPosts((ps) =>
            ps.map((p) =>
              p.id === id ? { ...p, reposts: updatedCount } : p,
            ),
          );
          toast.success(wasReposted ? "Repost removed" : "Reposted to your followers");
          emit(wasReposted ? "post.unrepost" : "post.repost", id);
        } catch (error) {
          if (isRetryableOfflineSyncError(error, online)) {
            void queueRepost().catch(() => {
              setReposted((current) => {
                const next = new Set(current);
                if (wasReposted) next.add(id);
                else next.delete(id);
                return next;
              });
              toast.error("Repost could not be saved for retry.");
            });
            return;
          }
          setReposted((current) => {
            const next = new Set(current);
            if (wasReposted) next.add(id);
            else next.delete(id);
            return next;
          });
          toast.error("Repost could not be saved. Please try again.");
        }
      },
      deletePost: async (id) => {
        if (!user) {
          toast.error("Sign in to delete this post.");
          return false;
        }
        // Resolve presentation/feed ids to the canonical persisted media row id.
        // Without this, a non-UUID card id could remove only the local feed card
        // while leaving its user_media_posts row visible in Creator Studio.
        const mediaPostId = resolveMediaPostId(posts, id);
        const isDbId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mediaPostId);
        let r2Keys: string[] = [];
        let supabaseKeys: string[] = [];
        if (isDbId) {
          // Read storage references before deleting the row; RLS scopes this to the owner.
          const { data: post, error: lookupError } = await (supabase as any)
            .from("user_media_posts")
            .select("id, media_url, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key")
            .eq("id", mediaPostId)
            .eq("user_id", user.id)
            .maybeSingle();
          if (lookupError) {
            toast.error(`Could not delete the post: ${lookupError.message}`);
            return false;
          }
          if (!post) {
            toast.error("Could not delete: this post was not found on your account.");
            return false;
          }
          r2Keys = getR2PostObjectKeys(post);
          const supabaseKeySet = new Set<string>();
          const collectSupabaseKeys = (value: unknown) => {
            if (typeof value !== "string" || !value) return;
            let candidates: string[] = [value];
            try {
              const parsed = JSON.parse(value);
              if (Array.isArray(parsed)) candidates = parsed.filter((item): item is string => typeof item === "string");
            } catch { /* A single URL or storage path is expected. */ }
            for (const candidate of candidates) {
              const publicMarker = "/storage/v1/object/public/post-media/";
              const signedMarker = "/storage/v1/object/sign/post-media/";
              const marker = candidate.includes(publicMarker) ? publicMarker : candidate.includes(signedMarker) ? signedMarker : null;
              const rawPath = marker ? candidate.slice(candidate.indexOf(marker) + marker.length).split("?")[0] : candidate;
              const decodedPath = (() => { try { return decodeURIComponent(rawPath); } catch { return rawPath; } })();
              if (decodedPath.startsWith(`${user.id}/`) && !decodedPath.includes("..")) supabaseKeySet.add(decodedPath);
            }
          };
          if (post.media_storage_provider === "supabase") {
            if (post.media_storage_key) supabaseKeySet.add(post.media_storage_key);
            collectSupabaseKeys(post.media_url);
          }
          if (post.thumbnail_storage_provider === "supabase") {
            if (post.thumbnail_storage_key) supabaseKeySet.add(post.thumbnail_storage_key);
            collectSupabaseKeys(post.thumbnail_url);
          }
          supabaseKeys = [...supabaseKeySet];

          const { data, error } = await (supabase as any)
            .from("user_media_posts")
            .delete()
            .eq("id", mediaPostId)
            .eq("user_id", user.id)
            .select("id");
          if (error) {
            toast.error(`Could not delete the post: ${error.message}`);
            return false;
          }
          if (!data?.length) {
            toast.error("Could not delete: this post was not found on your account.");
            return false;
          }
        }

        setPosts((current) => current.filter((post) => post.id !== id && post.mediaPostId !== mediaPostId));
        emit("post.delete", id);

        if (r2Keys.length) {
          try {
            await cleanupR2MediaObjects({ data: { keys: r2Keys } });
          } catch (cleanupError) {
            console.error("Post deleted but R2 media cleanup failed:", cleanupError);
            toast.error("Post deleted, but its media cleanup failed. Please contact support.");
            return true;
          }
        }

        if (supabaseKeys.length) {
          const { error: storageDeleteError } = await supabase.storage.from("post-media").remove(supabaseKeys);
          if (storageDeleteError) {
            console.error("Post deleted but Supabase media cleanup failed:", storageDeleteError);
            toast.error("Post deleted, but some stored media could not be removed.");
          } else {
            await Promise.all(supabaseKeys.map((objectKey) =>
              (supabase as any).rpc("release_account_storage_object", {
                p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey,
              })
            ));
          }
        }

        toast.success("Post deleted");
        return true;
      },
            createPost: (p, draftId, persistedId, offlinePayload) => {
        const post: Post = {
          ...p,
             id: persistedId ?? (online ? uid() : crypto.randomUUID()),
          creatorId: "me",
          likes: 0,
          comments: [],
          shares: 0,
          createdAt: "now",
        };
        if (!online || offlinePayload) {
          if (!user?.id || (!post.mediaStorageKey && !offlinePayload)) {
            toast.error("This post needs a signed-in account and uploaded media before it can be queued safely.");
            return;
          }
          const row = offlinePayload?.row ?? {
            media_type: post.mediaType ?? "image",
            media_url: post.image ?? null,
            thumbnail_url: post.thumbnailUrl ?? null,
            caption: post.caption,
            audience: post.audience === "private" ? "private" : "public",
            tags: post.tags,
            content_type: post.kind === "short" ? "reel" : post.kind,
            aspect_ratio: post.aspectRatio ?? post.frameRatio ?? null,
            media_storage_provider: post.mediaStorageProvider ?? "supabase",
            media_storage_key: post.mediaStorageKey,
          };
          void enqueueOfflineAction({
            id: post.id,
            ownerId: user.id,
            kind: "post.create",
            payload: { row, draftId: draftId ?? null },
            blobs: offlinePayload?.blobs,
          }).then(() => {
            setPosts((ps) => [post, ...ps]);
            toast.info("Post saved to the offline queue. It will publish when connected.");
          }).catch(() => toast.error("Post could not be saved to the offline queue."));
          return;
        }
        setPosts((ps) => [post, ...ps]);
        if (draftId) removeDraft(draftId);
        emit("post.create", post.id);
        toast.success("Published locally to your feed");
      },
      startConversation: (creatorId) => {
        const existing = conversations.find((c) => c.creatorId === creatorId);
        if (existing) return existing.id;
        const id = uid();
        setConversations((cs) => [...cs, { id, creatorId, ownerId: user?.id, unread: 0, messages: [] }]);
        return id;
      },
      editMessage: (convId, messageId, text) => {
        if (!text.trim()) return;
        setConversations((cs) =>
          cs.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === messageId && m.from === "me"
                      ? { ...m, text: text.trim(), edited: true }
                      : m,
                  ),
                }
              : c,
          ),
        );
      },
      deleteMessage: (convId, messageId) => {
        setConversations((cs) =>
          cs.map((c) =>
            c.id === convId
              ? { ...c, messages: c.messages.filter((m) => m.id !== messageId || m.from !== "me") }
              : c,
          ),
        );
        setRelay((r) => r.filter((item) => item.id !== messageId));
      },
      markConversationRead: (convId) =>
        setConversations((cs) =>
          cs.some((c) => c.id === convId && c.unread > 0)
            ? cs.map((c) => (c.id === convId ? { ...c, unread: 0 } : c))
            : cs,
        ),
      sendMessage: (convId, text, attachments = [], replyTo) => {
        if (!preferences.allowMessages)
          throw new Error("Messaging is disabled in your privacy settings.");
        const conversation = conversations.find((item) => item.id === convId);
        if (!conversation || !validMessage(text, attachments))
          throw new Error("Message could not be saved. Check the message and attachments, then try again.");
        const msg = {
          id: uid(),
          from: "me" as const,
          text,
          attachments,
          replyTo,
          at: now(),
          status: online ? ("sending" as const) : ("queued" as const),
        };
        setConversations((cs) =>
          cs.map((c) =>
            c.id === convId ? { ...c, unread: 0, messages: [...c.messages, msg] } : c,
          ),
        );
        if (!online) {
          if (!user?.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversation.creatorId)) {
            toast.error("This conversation cannot be queued for server delivery yet.");
            setConversations((cs) => cs.map((c) => c.id === convId
              ? { ...c, messages: c.messages.filter((item) => item.id !== msg.id) }
              : c));
            return;
          }
          if (attachments.length > 1) {
            toast.error("Send one attachment at a time while offline. The server message record supports one media attachment.");
            setConversations((cs) => cs.map((c) => c.id === convId
              ? { ...c, messages: c.messages.filter((item) => item.id !== msg.id) }
              : c));
            return;
          }
          const attachment = attachments[0];
          const blobId = attachment?.file ? attachment.id : undefined;
          const storagePath = blobId ? user.id + "/" + msg.id + "/" + blobId : attachment?.url ?? null;
          if (attachment?.url.startsWith("blob:") && !attachment.file) {
            toast.error("This attachment is no longer available for durable offline delivery.");
            setConversations((cs) => cs.map((c) => c.id === convId
              ? { ...c, messages: c.messages.filter((item) => item.id !== msg.id) }
              : c));
            return;
          }
          void enqueueOfflineAction({
            id: crypto.randomUUID(),
            ownerId: user.id,
            kind: "message.direct",
            payload: {
              row: {
                recipient_id: conversation.creatorId,
                body: text.trim(),
                media_path: storagePath,
                media_type: attachment ? (attachment.type.startsWith("image/") ? "image" : attachment.type.startsWith("video/") ? "video" : attachment.type.startsWith("audio/") ? "audio" : "document") : null,
                attachment_name: attachment?.name ?? null,
                attachment_mime_type: attachment?.type ?? null,
                attachment_size_bytes: attachment?.size ?? null,
                reply_to_message_id: replyTo ?? null,
              },
            },
            blobs: attachment?.file ? [{
              id: blobId!,
              ownerId: user.id,
              blob: attachment.file,
              name: attachment.name,
              mimeType: attachment.type,
              size: attachment.size,
              bucket: "chat-media",
              path: storagePath!,
            }] : [],
          }).then(() => toast.info("Message saved offline. It will send when connected."))
            .catch(() => {
              setConversations((cs) => cs.map((c) => c.id === convId
                ? { ...c, messages: c.messages.map((item) => item.id === msg.id ? { ...item, status: "failed" as const } : item) }
                : c));
              toast.error("Message could not be saved offline.");
            });
          return;
        }
        if (user) {
          void (supabase as any)
            .from("message_threads")
            .insert({
              conversation_key: convId,
              sender_id: user.id,
              body: text.trim(),
              metadata: { attachments, replyTo, owner_id: user.id },
            })
            .then(({ error }: { error: unknown }) => {
              if (error) toast.error("Message could not be saved to your account.");
            });
        }
        emit("message.send", convId);
        setTimeout(() => {
          setConversations((cs) =>
            cs.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === msg.id ? { ...m, status: "sent" as const } : m,
                    ),
                  }
                : c,
            ),
          );
        }, 450);
      },
      sendMoney: (to, amount, note) => {
        setBalance((b) => b - amount);
        setTxns((t) => [
          {
            id: uid(),
            label: `Sent to ${to}${note ? ` — ${note}` : ""}`,
            amount: -amount,
            at: `Today, ${now()}`,
            kind: "out",
          },
          ...t,
        ]);
        emit("wallet.send", `${amount}`);
      },
      creditWallet: (amount, label) => {
        setBalance((b) => b + amount);
        setTxns((t) => [
          {
            id: uid(),
            label,
            amount,
            at: `Today, ${now()}`,
            kind: "in" as const,
          },
          ...t,
        ]);
        emit("wallet.topup", `${amount}`);
      },
      updatePassport: (p) => setPassport((x) => ({ ...x, ...p })),
      setOnline: (v) => {
        const actualOnline = typeof navigator === "undefined" ? v : navigator.onLine;
        setOnlineState(actualOnline);
        toast(actualOnline ? "Back online" : "No internet connection");
      },
      syncRelay: () => {
        if (!online || !user?.id) return;
        void syncNexoraOfflineActions(user.id).then((summary) => {
          if (summary.synced) toast.success("Synced " + summary.synced + " action(s) with NEXORA.");
          if (summary.conflicts) toast.error(summary.conflicts + " queued action(s) need attention.");
          if (!summary.synced && !summary.conflicts && !summary.deferred) toast("No server actions are waiting to sync.");
        }).catch((error) => {
          console.error("Offline action sync failed:", error);
          toast.error("Offline actions could not be synchronized.");
        });
      },
    }),
    [
      posts,
      postsLoading,
      hasMorePosts,
      loadingMorePosts,
      loadMorePosts,
      liked,
      saved,
      reposted,
      conversations,
      balance,
      txns,
      passport,
      online,
      relay,
      events,
      emit,
      preferences.allowMessages,
      notify,
      removeDraft,
      user,
    ],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp must be inside AppProvider");
  return c;
}
