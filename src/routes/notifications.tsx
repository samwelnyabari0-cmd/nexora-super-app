import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Bell, CheckCheck, ChevronRight, FileText, Heart, MessageCircle, PhoneCall, Package, Settings2, ShieldCheck, WalletCards, Trash2 } from "lucide-react";
import { useWorkspace } from "@/features/core/workspace";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { enablePushNotifications } from "@/lib/push";
import { toast } from "sonner";
import { PageHeader, DemoBadge } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { NexoraConfirmDialog } from "@/components/nexora/NexoraConfirmDialog";
import { resolvePostMediaPreview } from "@/lib/post-media-resolver";

export const Route = createFileRoute("/notifications")({
  head: () => ({ meta: [{ title: "Notifications — NEXORA" }, { name: "description", content: "Real-time activity, monetization, order, and security alerts." }] }),
  component: Notifications,
});

type Category = "monetization" | "orders" | "brand_deals" | "interactions" | "messages" | "ecosystem" | "account_safety" | "verification" | "calls";
type AccountType = "personal" | "creator" | "business";
type ActorProfile = { id: string; display_name: string | null; handle: string | null; avatar_url: string | null };
type Notice = { id: string; category: Category; event: string; title: string; detail: string; time: string; read: boolean; href: string; icon: typeof Bell; actorProfile?: ActorProfile; accounts?: AccountType[]; color?: string; eligible?: boolean };
const demoNotices: Notice[] = [
  { id: "tip-1", category: "monetization", event: "TIP RECEIVED", title: "You received a tip of $10.00 USD", detail: '≈ KSh 1,300 from @john_doe on “Vite Custom Config”', time: "2m ago", read: false, href: "/wallet", icon: WalletCards, accounts: ["creator", "business"], color: "text-emerald-400" },
  { id: "order-1", category: "orders", event: "ORDERS & DEALS", title: "New Order #NX-8821 for KSh 5,850", detail: "Buyer: Wanjiku Eats · Paid — Processing", time: "14m ago", read: false, href: "/messages", icon: Package, accounts: ["personal", "business"], color: "text-amber-400" },
  { id: "comment-1", category: "interactions", event: "INTERACTIONS", title: "@sarah_m commented on your Short", detail: '“Awesome tutorial!”', time: "1h ago", read: true, href: "/watch/p4?focus=comments", icon: MessageCircle, accounts: ["personal", "creator", "business"], color: "text-rose-400" },
  { id: "campaign-1", category: "orders", event: "CAMPAIGN BRIEFS", title: 'Brand Deal Approved: “Tech Gear Review”', detail: "Escrow locked. Upload post to claim.", time: "2d ago", read: true, href: "/campaigns", icon: FileText, accounts: ["creator", "business"], color: "text-violet-400" },
  { id: "security-1", category: "account_safety", event: "ACCOUNT & SAFETY", title: "Review your identity verification status", detail: "Keep your account eligible for payouts and marketplace deals.", time: "3d ago", read: true, href: "/profile/status/strikes", icon: ShieldCheck, accounts: ["personal", "creator", "business"], color: "text-red-400" },
  { id: "brand-1", category: "brand_deals", event: "BRAND DEALS", title: "Campaign brief approved", detail: "Escrow locked. Upload your deliverable to claim it.", time: "4h ago", read: false, href: "/campaigns", icon: FileText, accounts: ["creator", "business"], color: "text-violet-400", eligible: true },
  { id: "dm-1", category: "messages", event: "MESSAGES & DMS", title: "New customer inquiry", detail: "Wanjiku Eats sent an order chat message.", time: "28m ago", read: false, href: "/messages", icon: MessageCircle, accounts: ["personal", "creator", "business"], color: "text-cyan-400" },
  { id: "multiplier-1", category: "ecosystem", event: "ECOSYSTEM MULTIPLIER", title: "Your ES score increased", detail: "Keep publishing consistently to unlock lower platform fees.", time: "1d ago", read: true, href: "/profile/dashboard", icon: WalletCards, accounts: ["creator", "business"], color: "text-amber-400", eligible: true },
  { id: "verify-1", category: "verification", event: "VERIFICATION", title: "Payout verification approved", detail: "Your identity and payout method are ready for settlement.", time: "2d ago", read: true, href: "/profile/verification", icon: ShieldCheck, accounts: ["creator", "business"], color: "text-slate-300", eligible: true },
];
const tabs: Array<{ id: "all" | Category; label: string }> = [{ id: "all", label: "All" }, { id: "interactions", label: "Interactions" }, { id: "messages", label: "Messages & DMs" }, { id: "calls", label: "Calls" }, { id: "monetization", label: "Monetization" }, { id: "orders", label: "Orders & Sales" }, { id: "brand_deals", label: "Brand Deals" }, { id: "ecosystem", label: "Multiplier" }, { id: "account_safety", label: "Safety" }, { id: "verification", label: "Verification" }];

function Notifications() {
  const { notices: localNotices, markRead } = useWorkspace();
  const { user } = useSession();
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]["id"]>("all");
  const [pendingDelete, setPendingDelete] = useState<{ kind: "one"; id: string } | { kind: "all" } | null>(null);
  const accountType: AccountType = (user?.user_metadata?.account_type as AccountType) ?? "personal";
  const [remoteNotices, setRemoteNotices] = useState<{ id: string; actor_id: string | null; post_id: string | null; media_post_id: string | null; body: string; kind: string; read_at: string | null; created_at: string }[]>([]);
  const [actorProfiles, setActorProfiles] = useState<Record<string, ActorProfile>>({});
  const [collabPreviews, setCollabPreviews] = useState<Record<string, { mediaSrc?: string; thumbnailSrc?: string }>>({});
  const [pendingCollabPostIds, setPendingCollabPostIds] = useState<string[]>([]);
  const [remoteUnreadCount, setRemoteUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const PAGE_SIZE = 50;
  useEffect(() => {
    if (!user) {
      setRemoteNotices([]);
      setRemoteUnreadCount(0);
      setHasMore(false);
      return;
    }

    let active = true;
    const refreshUnreadCount = async () => {
      const { count, error } = await (supabase as any).from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", user.id).is("read_at", null);
      if (active && !error) setRemoteUnreadCount(count ?? 0);
    };
    const loadNotifications = async () => {
      const { data, error } = await (supabase as any)
        .from("notifications")
        .select("id, actor_id, post_id, media_post_id, body, kind, read_at, created_at")
        .eq("recipient_id", user.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE);
      if (!active) return;
      if (error) {
        console.error("Could not load notifications:", error.message);
        return;
      }
      setRemoteNotices(data ?? []);
      setHasMore((data ?? []).length === PAGE_SIZE);
    };

    void loadNotifications();
    void refreshUnreadCount();
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${user.id}`,
        },
        (payload) => {
          if (!active) return;
          void refreshUnreadCount();
          if (payload.eventType === "INSERT") {
            const notice = payload.new as { id: string; actor_id: string | null; post_id: string | null; media_post_id: string | null; body: string; kind: string; read_at: string | null; created_at: string };
            setRemoteNotices((items) => [notice, ...items.filter((item) => item.id !== notice.id)].slice(0, 50));
            toast("New notification", { description: notice.body });
          } else if (payload.eventType === "UPDATE") {
            const notice = payload.new as { id: string; actor_id: string | null; post_id: string | null; media_post_id: string | null; body: string; kind: string; read_at: string | null; created_at: string };
            setRemoteNotices((items) => items.map((item) => item.id === notice.id ? notice : item));
          } else if (payload.eventType === "DELETE") {
            const removed = payload.old as { id?: string };
            if (removed.id) setRemoteNotices((items) => items.filter((item) => item.id !== removed.id));
          }
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("Notification live updates unavailable:", status);
        }
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);
  useEffect(() => {
    const actorIds = [...new Set([...remoteNotices.map((item) => item.actor_id).filter((id): id is string => Boolean(id)), ...(user?.id ? [user.id] : [])])];
    const missingIds = actorIds.filter((id) => !actorProfiles[id]);
    if (!missingIds.length) return;
    let active = true;
    void (async () => {
      const { data, error } = await (supabase as any)
        .rpc("get_public_profiles", { profile_ids: missingIds });
      if (!active) return;
      if (error) {
        console.error("Could not load notification actor profiles:", error.message);
        return;
      }
      setActorProfiles((current) => ({
        ...current,
        ...Object.fromEntries((data ?? []).map((profile: ActorProfile) => [profile.id, profile])),
      }));
    })();
    return () => { active = false; };
  }, [remoteNotices, actorProfiles, user?.id]);
  useEffect(() => {
    let active = true;
    if (!user?.id) { setPendingCollabPostIds([]); return; }
    void (supabase as any).from("user_media_post_collaborators").select("post_id")
      .eq("collaborator_id", user.id).eq("status", "pending")
      .then(({ data, error }: { data: Array<{ post_id: string }> | null; error: unknown }) => {
        if (!active) return;
        if (error) { console.warn("Pending collaboration invitations could not be loaded:", error); return; }
        setPendingCollabPostIds([...new Set((data ?? []).map((row) => row.post_id))]);
      });
    return () => { active = false; };
  }, [user?.id]);

  const collabPreviewIds = [...new Set(remoteNotices.filter((item) => item.kind === "collab_invite" && item.media_post_id).map((item) => item.media_post_id as string))];
  const collabPreviewKey = collabPreviewIds.join(",");
  useEffect(() => {
    let active = true;
    const ids = collabPreviewKey ? collabPreviewKey.split(",") : [];
    if (!ids.length) { setCollabPreviews({}); return; }
    void (async () => {
      const { data, error } = await (supabase as any).from("user_media_posts")
        .select("id, media_url, media_storage_provider, media_storage_key, thumbnail_url, thumbnail_storage_provider, thumbnail_storage_key")
        .in("id", ids);
      if (error) { console.warn("Collaboration invitation previews unavailable:", error); return; }
      const previews = await Promise.all((data ?? []).map(async (post: any) => {
        const resolved = await resolvePostMediaPreview({
          postId: post.id, mediaUrl: post.media_url, mediaStorageProvider: post.media_storage_provider,
          mediaStorageKey: post.media_storage_key, thumbnailUrl: post.thumbnail_url,
          thumbnailStorageProvider: post.thumbnail_storage_provider, thumbnailStorageKey: post.thumbnail_storage_key,
        });
        return [post.id, resolved] as const;
      }));
      if (active) setCollabPreviews(Object.fromEntries(previews));
    })();
    return () => { active = false; };
  }, [collabPreviewKey]);

  const notices = useMemo(() => {
    const remote: Notice[] = remoteNotices.map((item) => {
      const kind = item.kind?.toLowerCase() ?? "activity";
      const isMessage = kind.includes("message");
      const isCall = kind.includes("call");
      const isComment = kind.includes("comment");
      const isLike = kind.includes("like");
      const isFollow = kind.includes("follow");
      const isAnnouncement = kind === "system";
      const isCollabInvite = kind === "collab_invite";
      return {
        id: item.id,
        category: isAnnouncement ? "ecosystem" : isCall ? "calls" : isMessage ? "messages" : "interactions",
        event: isAnnouncement ? "PLATFORM ANNOUNCEMENT" : isCall ? "CALLS" : isMessage ? "MESSAGE" : "INTERACTION",
        title: isAnnouncement ? "Nexora announcement" : isCollabInvite ? "Collaboration invitation" : isCall ? item.body : isFollow ? "New follower" : isLike ? "New like" : isComment ? "New comment" : isMessage ? "New message" : "Activity update",
        detail: item.body,
        actorProfile: item.actor_id ? actorProfiles[item.actor_id] : undefined,
        time: new Date(item.created_at).toLocaleString(),
        read: Boolean(item.read_at),
        href: isAnnouncement ? "/notifications" : isCollabInvite && item.media_post_id && item.actor_id ? `/u/${encodeURIComponent(item.actor_id)}?post=${encodeURIComponent(item.media_post_id)}` : isCall ? "/calls" : isMessage && item.actor_id ? `/messages?recipient=${encodeURIComponent(item.actor_id)}` : isMessage ? "/messages" : item.post_id && item.actor_id ? `/u/${encodeURIComponent(item.actor_id)}?post=${encodeURIComponent(item.post_id)}` : item.actor_id ? `/u/${encodeURIComponent(item.actor_id)}` : "/notifications",
        icon: isCall ? PhoneCall : isMessage ? MessageCircle : isComment ? MessageCircle : isLike ? Heart : isFollow ? Bell : Bell,
      };
    });
    const local: Notice[] = localNotices.map((item) => ({ id: item.id, category: item.kind === "safety" ? "account_safety" : "interactions", event: item.kind === "safety" ? "SECURITY" : "INTERACTIONS", title: item.title, detail: item.detail, time: "Just now", read: item.read, href: "/notifications", icon: item.kind === "safety" ? ShieldCheck : Heart }));
    return user ? [...remote, ...local] : [...demoNotices, ...local];
  }, [localNotices, remoteNotices, actorProfiles, user]);
  const eligibleNotices = notices.filter((item) => !item.accounts || item.accounts.includes(accountType));
  const visible = (activeTab === "all" ? eligibleNotices : eligibleNotices.filter((item) => item.category === activeTab));
  const unreadCount = user ? remoteUnreadCount + localNotices.filter((item) => !item.read).length : eligibleNotices.filter((item) => !item.read).length;
  async function respondToCollabInvite(postId: string, status: "accepted" | "declined") {
    if (!user?.id) return;
    const { data: invite, error: lookupError } = await (supabase as any)
      .from("user_media_post_collaborators")
      .select("id")
      .eq("post_id", postId)
      .eq("collaborator_id", user.id)
      .eq("status", "pending")
      .maybeSingle();
    if (lookupError || !invite?.id) {
      toast.error("This collaboration invitation is no longer available.");
      return;
    }
    const { data: updatedInvite, error: updateError } = await (supabase as any)
      .from("user_media_post_collaborators")
      .update({ status, responded_at: new Date().toISOString() })
      .eq("id", invite.id)
      .eq("collaborator_id", user.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (updateError || !updatedInvite?.id) {
      toast.error("This invitation has already been answered or is no longer available.");
      return;
    }
    const readAt = new Date().toISOString();
    const unreadForPost = remoteNotices.filter((item) => item.media_post_id === postId && item.kind === "collab_invite" && !item.read_at).length;
    const { error: noticeError } = await (supabase as any).from("notifications").update({ read_at: readAt }).eq("recipient_id", user.id).eq("media_post_id", postId).eq("kind", "collab_invite").is("read_at", null);
    if (noticeError) console.warn("Collaboration response saved, but notification could not be marked read:", noticeError);
    setPendingCollabPostIds((ids) => ids.filter((id) => id !== postId));
    setRemoteNotices((items) => items.map((item) => item.media_post_id === postId && item.kind === "collab_invite" ? { ...item, read_at: readAt } : item));
    if (!noticeError) setRemoteUnreadCount((count) => Math.max(0, count - unreadForPost));
    toast.success(status === "accepted" ? "You joined the collaboration." : "Invitation declined.");
  }
  async function markAllRead() {
    markRead();
    if (user) {
      const readAt = new Date().toISOString();
      const { error } = await (supabase as any).from("notifications").update({ read_at: readAt }).eq("recipient_id", user.id).is("read_at", null);
      if (error) { toast.error("Could not mark all notifications as read."); return; }
      setRemoteUnreadCount(0);
      setRemoteNotices((items) => items.map((item) => ({ ...item, read_at: readAt })));
    }
  }
  async function markOneRead(id: string) {
    if (remoteNotices.some((item) => item.id === id)) {
      const readAt = new Date().toISOString();
      setRemoteNotices((items) => items.map((item) => item.id === id ? { ...item, read_at: readAt } : item));
      const { error } = await (supabase as any).from("notifications").update({ read_at: readAt }).eq("id", id).eq("recipient_id", user?.id);
      if (error) toast.error("Could not mark notification as read.");
      else setRemoteUnreadCount((count) => Math.max(0, count - 1));
    } else markRead(id);
  }
  async function performDeleteOne(id: string) {
    if (!user) return;
    const { error } = await (supabase as any).from("notifications").delete().eq("id", id).eq("recipient_id", user.id);
    if (error) { toast.error("Could not delete notification. Check notification delete permissions."); return; }
    const wasUnread = remoteNotices.some((item) => item.id === id && !item.read_at);
    setRemoteNotices((items) => items.filter((item) => item.id !== id));
    if (wasUnread) setRemoteUnreadCount((count) => Math.max(0, count - 1));
    toast.success("Notification deleted.");
  }
  function deleteOne(id: string) { setPendingDelete({ kind: "one", id }); }
  function deleteAll() { setPendingDelete({ kind: "all" }); }
  function confirmPendingDelete() {
    const pending = pendingDelete;
    setPendingDelete(null);
    if (pending?.kind === "one") void performDeleteOne(pending.id);
    if (pending?.kind === "all") void performDeleteAll();
  }
  async function performDeleteAll() {
    if (!user) return;
    const { error } = await (supabase as any).from("notifications").delete().eq("recipient_id", user.id);
    if (error) { toast.error("Could not delete notifications. Check notification delete permissions."); return; }
    setRemoteNotices([]);
    setRemoteUnreadCount(0);
    setHasMore(false);
    toast.success("All notifications deleted.");
  }
  async function loadMore() {
    if (!user || loadingMore || !hasMore) return;
    setLoadingMore(true);
    const last = remoteNotices[remoteNotices.length - 1];
    if (!last) { setLoadingMore(false); return; }
    const { data, error } = await (supabase as any).from("notifications").select("id, actor_id, post_id, media_post_id, body, kind, read_at, created_at").eq("recipient_id", user.id).or(`created_at.lt.${last.created_at},and(created_at.eq.${last.created_at},id.lt.${last.id})`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE_SIZE);
    setLoadingMore(false);
    if (error) { toast.error("Could not load more notifications."); return; }
    const next = data ?? [];
    setRemoteNotices((items) => [...items, ...next.filter((item: { id: string }) => !items.some((existing) => existing.id === item.id))]);
    setHasMore(next.length === PAGE_SIZE);
  }
  return <div className="space-y-4"><NexoraConfirmDialog open={pendingDelete !== null} onOpenChange={(open) => { if (!open) setPendingDelete(null); }} title={pendingDelete?.kind === "all" ? "Clear all notifications?" : "Delete this notification?"} description={pendingDelete?.kind === "all" ? "This permanently removes all notifications from your inbox. This action cannot be undone." : "This permanently removes this notification from your inbox."} confirmLabel={pendingDelete?.kind === "all" ? "Clear all" : "Delete"} onConfirm={confirmPendingDelete} /><PageHeader title="Notifications" action={<DemoBadge>Synced activity</DemoBadge>} /><p className="text-sm text-muted-foreground">{unreadCount} unread {unreadCount === 1 ? "notification" : "notifications"}</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void markAllRead()} disabled={unreadCount === 0}><CheckCheck /> Mark all read</Button>{user && remoteNotices.length > 0 && <Button variant="outline" onClick={() => void deleteAll()}><Trash2 /> Clear all</Button>}<Button variant="outline" onClick={async () => { try { if (!user?.id) throw new Error("Sign in to enable notifications."); await enablePushNotifications(user.id); toast.success("Push notifications enabled on this device."); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not enable notifications."); } }}><Bell /> Push settings</Button><Button variant="ghost" size="icon" aria-label="Notification preferences" title="Notification preferences"><Settings2 /></Button></div><div className="flex gap-1 overflow-x-auto rounded-xl border bg-muted/30 p-1">{tabs.map((tab) => <button type="button" key={tab.id} onClick={() => setActiveTab(tab.id)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${activeTab === tab.id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{tab.label}</button>)}</div><section aria-label="Notification feed" className="space-y-3"><p className="px-1 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Today</p>{visible.map((notice) => { const Icon = notice.icon; const collabInvite = remoteNotices.find((item) => item.id === notice.id && item.kind === "collab_invite"); return <article key={notice.id} className={`rounded-2xl border p-4 transition-colors ${notice.read ? "bg-card" : "border-primary/40 bg-primary/5"}`}><div className="flex gap-3"><div className="mt-0.5 rounded-xl bg-muted p-2"><Icon className={`h-4 w-4 ${notice.color ?? "text-primary"}`} /></div><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-400">{notice.event}</p><time className="text-xs text-muted-foreground">{notice.time}</time></div><p className="mt-1 font-semibold">{notice.title}</p>{notice.actorProfile && <a href={`/profile?handle=${encodeURIComponent(notice.actorProfile.handle ?? "")}`} className="mt-2 inline-flex items-center gap-2 text-sm font-medium hover:underline"><span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-muted">{notice.actorProfile.avatar_url ? <img src={notice.actorProfile.avatar_url} alt="" className="h-full w-full object-cover" /> : <span>{(notice.actorProfile.display_name ?? notice.actorProfile.handle ?? "?").slice(0, 1).toUpperCase()}</span>}</span><span>{notice.actorProfile.display_name || (notice.actorProfile.handle ? `@${notice.actorProfile.handle}` : "NEXORA user")}{notice.actorProfile.handle ? <span className="ml-1 text-muted-foreground">@{notice.actorProfile.handle}</span> : null}</span></a>}<p className="mt-1 text-sm text-muted-foreground">{notice.detail}</p>{collabInvite?.media_post_id && (collabPreviews[collabInvite.media_post_id]?.thumbnailSrc || collabPreviews[collabInvite.media_post_id]?.mediaSrc) && <img src={collabPreviews[collabInvite.media_post_id]?.thumbnailSrc ?? collabPreviews[collabInvite.media_post_id]?.mediaSrc} alt="Collaboration post preview" className="mt-3 h-24 w-24 rounded-xl border object-cover" loading="lazy" />}{collabInvite?.media_post_id && pendingCollabPostIds.includes(collabInvite.media_post_id) && <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => void respondToCollabInvite(collabInvite.media_post_id!, "accepted")}>Accept</Button><Button size="sm" variant="outline" onClick={() => void respondToCollabInvite(collabInvite.media_post_id!, "declined")}>Decline</Button></div>}<div className="mt-3 flex flex-wrap items-center gap-2"><a href={notice.href} onClick={() => markOneRead(notice.id)} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">Open details <ChevronRight className="h-3.5 w-3.5" /></a>{!notice.read && <button type="button" onClick={() => markOneRead(notice.id)} className="text-xs text-muted-foreground hover:text-foreground">Mark read</button>}{user && remoteNotices.some((item) => item.id === notice.id) && <button type="button" onClick={() => void deleteOne(notice.id)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /> Delete</button>}</div></div></div></article>})}</section>{user && hasMore && <div className="flex justify-center"><Button variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading..." : "Load more"}</Button></div>}{!visible.length && <p className="py-16 text-center text-muted-foreground">You&apos;re all caught up.</p>}</div>;
}
