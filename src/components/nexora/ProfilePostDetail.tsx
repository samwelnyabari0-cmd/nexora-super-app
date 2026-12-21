import { useRef, useState, type ReactNode } from "react";
import {
  Archive, BarChart2, Bookmark, Crop, Download, Eye, EyeOff, Flag, Heart,
  Link2, MessageCircle, MessageSquareOff, MoreHorizontal, Music2, Pencil,
  Pin, Play, QrCode, Repeat2, RotateCcw, Send, Trash2, TrendingUp,
  UserCheck, Volume2, VolumeX, Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/nexora/ui";
import { supabase } from "@/integrations/supabase/client";
import { NexoraVideoPlayer } from "@/components/nexora/NexoraVideoPlayer";

export type ProfilePostDetailRecord = {
  id: string;
  user_id: string;
  caption: string | null;
  media_type: string | null;
  mediaSrc?: string;
  thumbnail_url?: string | null;
  likes: number;
  comments: number | null;
  shares: number;
  reposts: number;
  views: number | null;
  created_at: string;
  is_pinned?: boolean;
  hide_likes?: boolean;
  hide_shares?: boolean;
  comments_disabled?: boolean;
  downloads_disabled?: boolean;
  is_archived?: boolean;
  partnership_label_enabled?: boolean;
  content_type: string;
};
type SettingKey = "is_pinned" | "hide_likes" | "hide_shares" | "comments_disabled" | "downloads_disabled" | "is_archived" | "partnership_label_enabled";

export function ProfilePostDetail({
  post, author, isOwner, isFollowing, onFollow, onLike, onComment, onShare,
  onSave, onRepost, saved, liked, reposted, onSettingChange, onDelete,
  onBoost, onInsights, onEdit, onAdjustPreview, onPlaybackError, children,
}: {
  post: ProfilePostDetailRecord;
  author: { handle: string | null; display_name: string | null; avatar_url: string | null; account_type?: string | null };
  isOwner: boolean;
  isFollowing: boolean;
  onFollow: () => void;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onRepost: () => void;
  saved: boolean;
  liked: boolean;
  reposted: boolean;
  onSettingChange: (postId: string, key: SettingKey, value: boolean) => Promise<void>;
  onDelete: (postId: string) => Promise<void>;
  onBoost: () => void;
  onInsights: () => void;
  onEdit: (postId: string, caption: string) => Promise<void>;
  onAdjustPreview: () => void;
  onPlaybackError: (failedUrl: string) => void;
  children?: ReactNode;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [ended, setEnded] = useState(false);
  const [detailTab, setDetailTab] = useState<"post" | "insights">("post");

  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editedCaption, setEditedCaption] = useState(post.caption ?? "");
  const video = Boolean(post.media_type?.startsWith("video/"));
  const handle = author.handle ? `@${author.handle}` : author.display_name || "NEXORA creator";

  const changeSetting = async (key: SettingKey) => {
    if (!isOwner || busy) return;
    setBusy(true);
    try {
      await onSettingChange(post.id, key, !Boolean(post[key]));
    } catch {
      toast.error("That post setting could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  const watchAgain = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    void videoRef.current.play().catch(() => toast.info("Tap play to restart this video."));
    setEnded(false);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Post link copied.");
    } catch {
      toast.error("Could not copy the post link on this device.");
    }
    setMenuOpen(false);
  };
  const reportPost = async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      toast.error("Sign in to report this post.");
      return;
    }
    const { error } = await (supabase as any).from("reports").insert({
      reporter_id: auth.user.id, target_id: post.id, target_type: "post", reason: "Other",
      details: "Post reported from the profile post viewer.",
    });
    if (error) toast.error("Report could not be submitted.");
    else toast.success("Report submitted to moderators.");
    setMenuOpen(false);
  };

  return (
    <article ref={articleRef} className="relative flex min-h-[100dvh] snap-start snap-always flex-col items-center justify-center gap-3 px-3 pb-8 pt-20">
      <div className="absolute inset-x-0 top-0 z-20 flex items-start justify-between bg-gradient-to-b from-black/80 via-black/30 to-transparent px-3 pb-8 pt-[calc(env(safe-area-inset-top)+14px)]">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar name={author.display_name ?? author.handle} src={author.avatar_url} size={38} storyUserId={post.user_id} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="max-w-[45vw] truncate text-sm font-bold">{handle}</span>
              {!isOwner && (
                <button type="button" onClick={onFollow} className="rounded-md border border-white/60 bg-black/30 px-2.5 py-1 text-[11px] font-semibold">
                  {isFollowing ? "Following" : "Follow"}
                </button>
              )}
            </div>
            {author.account_type === "creator" && <p className="text-[10px] text-white/75">Creator</p>}
          </div>
        </div>
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Post options" className="rounded-full p-1.5 text-white hover:bg-white/15">
          <MoreHorizontal className="h-6 w-6" />
        </button>
      </div>
      <div className="absolute left-3 right-3 top-[66px] z-30 flex justify-center gap-1 rounded-xl border border-white/10 bg-black/75 p-1 backdrop-blur">
        <button type="button" aria-pressed={detailTab === "post"} onClick={() => setDetailTab("post")} className={"flex-1 rounded-lg px-3 py-2 text-[11px] font-semibold " + (detailTab === "post" ? "bg-white/15 text-white" : "text-white/55")}>Post</button>
        {isOwner && <button type="button" aria-pressed={detailTab === "insights"} onClick={() => setDetailTab("insights")} className={"flex-1 rounded-lg px-3 py-2 text-[11px] font-semibold " + (detailTab === "insights" ? "bg-violet-500/25 text-violet-100" : "text-white/55")}>Insights</button>}
      </div>

      <div className="relative flex max-h-[70dvh] min-h-[35dvh] w-full max-w-4xl items-center justify-center overflow-hidden rounded-xl bg-zinc-950"
        onDoubleClick={() => { if (!liked) onLike(); }}>
        {post.mediaSrc ? video ? (
          <NexoraVideoPlayer
            ref={videoRef}
            videoUrl={post.mediaSrc}
            posterUrl={post.thumbnail_url}
            isActive
            autoPlay
            muted={muted}
            showMuteButton={false}
            showEndOverlay={false}
            controls
            preload="metadata"
            controlsList={post.downloads_disabled ? "nodownload" : undefined}
            onEnded={() => setEnded(true)}
            onPlaybackError={onPlaybackError}
            onContextMenu={(event) => { if (post.downloads_disabled) event.preventDefault(); }}
            className="max-h-[70dvh] w-full bg-black object-contain"
          />
        ) : (
          <img src={post.mediaSrc} alt={post.caption || "Profile post"} draggable={!post.downloads_disabled}
            onContextMenu={(event) => { if (post.downloads_disabled) event.preventDefault(); }}
            onError={(event) => onPlaybackError(event.currentTarget.currentSrc)}
            className="max-h-[70dvh] max-w-full object-contain" />
        ) : <div className="p-8 text-center text-sm text-white/80">{post.caption || "This post has no media attached."}</div>}

        {ended && video && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-black/65 text-white backdrop-blur-sm">
            <button type="button" onClick={() => { window.location.href = "/reels"; }} className="flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black">
              <Play className="h-4 w-4 fill-current" /> Watch more reels
            </button>
            <button type="button" onClick={watchAgain} className="flex items-center gap-2 text-sm font-medium">
              <RotateCcw className="h-4 w-4" /> Watch Again
            </button>
          </div>
        )}
        <div className="absolute bottom-3 right-3">
          {video && <button type="button" onClick={() => { const next = !muted; setMuted(next); if (videoRef.current) videoRef.current.muted = next; }}
            aria-label={muted ? "Unmute video" : "Mute video"} className="grid h-9 w-9 place-items-center rounded-full bg-black/70 text-white">
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>}
        </div>
        {!isOwner && (
          <button type="button" onClick={onFollow} className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur">
            <Avatar name={author.display_name ?? author.handle} src={author.avatar_url} size={24} storyUserId={post.user_id} />
            {isFollowing ? "Following" : "Like and follow"}
          </button>
        )}
      </div>

      {detailTab === "insights" && isOwner && (
        <section className="absolute inset-0 z-20 overflow-y-auto bg-[#08080d] px-4 pb-10 pt-28" aria-label="Post insights">
          <div className="mx-auto w-full max-w-3xl space-y-4">
            <div><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-violet-300">Post performance</p><h2 className="mt-1 text-xl font-extrabold">Your content insights</h2><p className="mt-1 text-xs text-white/50">Recorded performance for this post.</p></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Views", value: post.views ?? 0 },
                { label: "Likes", value: post.likes ?? 0 },
                { label: "Comments", value: post.comments ?? 0 },
                { label: "Shares", value: post.shares ?? 0 },
              ].map((metric) => <div key={metric.label} className="rounded-xl border border-white/10 bg-white/[0.04] p-3"><span className="text-[10px] text-white/50">{metric.label}</span><strong className="mt-1 block text-xl font-extrabold tabular-nums">{compact(metric.value)}</strong></div>)}
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
              <h3 className="text-xs font-bold">Engagement overview</h3>
              <div className="mt-4 flex h-36 items-end justify-around gap-4">
                {[
                  { label: "Likes", value: post.likes ?? 0 },
                  { label: "Comments", value: post.comments ?? 0 },
                  { label: "Shares", value: post.shares ?? 0 },
                  { label: "Reposts", value: post.reposts ?? 0 },
                ].map((metric) => {
                  const maxValue = Math.max(1, post.likes ?? 0, post.comments ?? 0, post.shares ?? 0, post.reposts ?? 0);
                  const height = Math.max(4, metric.value / maxValue * 100);
                  return <div key={metric.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"><span className="text-[9px] font-semibold text-cyan-200">{compact(metric.value)}</span><div className="flex h-24 w-full items-end justify-center rounded-t-md bg-white/[0.05]"><div className="w-full max-w-10 rounded-t-md bg-gradient-to-t from-violet-600 to-cyan-300" style={{ height: height + "%" }} /></div><span className="text-[9px] text-white/50">{metric.label}</span></div>;
                })}
              </div>
            </div>
            <button type="button" onClick={onInsights} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 px-4 py-3 text-xs font-bold text-white">Open full Creator Dashboard</button>
          </div>
        </section>
      )}

      {post.partnership_label_enabled && (
        <div className="w-full max-w-3xl px-2 text-[11px] font-medium text-white/65">Partnership</div>
      )}
      {isOwner && (
        <div className="flex w-full max-w-3xl items-center justify-between border-b border-white/10 px-2 py-2.5">
          <button type="button" onClick={() => setDetailTab("insights")} className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Eye className="h-4 w-4 text-white/70" /> {compact(post.views ?? 0)} <span className="text-white/45">·</span> View Insights
          </button>
          <button type="button" onClick={onBoost} className="rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white">Boost Post</button>
        </div>
      )}

      <div data-testid="nexora-creator-dock" aria-label="Post interactions" className="flex w-full max-w-3xl items-center gap-1 overflow-x-auto rounded-[15px] border border-white/15 bg-[#0f1428]/95 px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ProfileDockAction label="Resonate" count={post.hide_likes && !isOwner ? null : post.likes} active={liked} onClick={onLike} tone="like"><Heart className={`h-[17px] w-[17px] ${liked ? "fill-current" : ""}`} /></ProfileDockAction>
        {!post.comments_disabled && <ProfileDockAction label="Echo" count={post.comments ?? 0} onClick={onComment} tone="cyan"><MessageCircle className="h-[17px] w-[17px]" /></ProfileDockAction>}
        <ProfileDockAction label="Amplify" count={post.reposts} active={reposted} onClick={onRepost} tone="cyan"><Repeat2 className="h-[17px] w-[17px]" /></ProfileDockAction>
        <ProfileDockAction label="Beam" count={post.hide_shares && !isOwner ? null : post.shares} onClick={onShare} tone="violet"><Send className="h-[17px] w-[17px]" /></ProfileDockAction>
        <ProfileDockAction label="Scan" count={post.views ?? 0} onClick={() => { if (isOwner) setDetailTab("insights"); else toast.message(compact(post.views ?? 0) + " views"); }} tone="muted"><Eye className="h-[17px] w-[17px]" /></ProfileDockAction>
        <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-white/15" />
        <button type="button" onClick={onSave} aria-pressed={saved} aria-label={saved ? "Remove from Vault" : "Save to Vault"} title="Vault" className={`grid h-9 w-9 shrink-0 place-items-center rounded-[11px] transition hover:bg-amber-400/10 hover:text-amber-300 ${saved ? "bg-amber-400/15 text-amber-300" : "text-white/80"}`}><Bookmark className={`h-[17px] w-[17px] ${saved ? "fill-current" : ""}`} /></button>
        <button type="button" onClick={() => { const target = videoRef.current ?? articleRef.current; if (target?.requestFullscreen) void target.requestFullscreen().catch(() => toast.error("Full-screen viewing is unavailable.")); else toast.error("Full-screen viewing is not supported by this browser."); }} aria-label="Expand media" title="Expand" className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-white/80 transition hover:bg-cyan-400/10 hover:text-cyan-200"><Maximize2 className="h-[17px] w-[17px]" /></button>
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open Lens Tray" title="Lens Tray" className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-white/80 transition hover:bg-white/10"><MoreHorizontal className="h-[19px] w-[19px]" /></button>
      </div>

      <div className="w-full max-w-3xl space-y-1 px-2 pb-2">
        {post.caption && <p className="whitespace-pre-wrap text-sm leading-relaxed"><strong className="mr-1.5">{handle}</strong>{post.caption}</p>}
        <p className="text-[11px] text-white/45">{new Date(post.created_at).toLocaleDateString()}</p>
        {!post.comments_disabled && children}
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/70" onClick={() => setMenuOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Post options" onClick={(event) => event.stopPropagation()}
            className="max-h-[84dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border-t border-white/10 bg-[#17171f] pb-[calc(env(safe-area-inset-bottom)+18px)] text-white">
            <div className="flex justify-center py-3"><span className="h-1 w-10 rounded-full bg-white/25" /></div>
            <div className="grid grid-cols-3 gap-2 px-4 pb-3">
              <QuickTile icon={<Bookmark className="h-5 w-5" />} label={saved ? "Saved" : "Save"} onClick={() => { onSave(); setMenuOpen(false); }} />
              <QuickTile icon={<Repeat2 className="h-5 w-5" />} label="Remix" onClick={() => { toast.info("Remix tools are available from the Create workflow."); setMenuOpen(false); }} />
              <QuickTile icon={<QrCode className="h-5 w-5" />} label="QR code" onClick={() => { toast.info("QR sharing will be available in a future update."); setMenuOpen(false); }} />
            </div>
            <div className="flex items-center gap-3 border-y border-white/10 px-4 py-3">
              <Avatar name={author.display_name ?? author.handle} src={author.avatar_url} size={36} storyUserId={post.user_id} />
              <div><p className="flex items-center gap-1 text-xs font-semibold"><Music2 className="h-3.5 w-3.5 text-white/60" /> Original audio · {handle}</p><p className="text-[11px] text-white/45">Audio</p></div>
            </div>
            {isOwner ? (
              <div className="divide-y divide-white/5 text-sm">
                <MenuAction icon={<TrendingUp />} label="Boost Post" onClick={() => { setMenuOpen(false); onBoost(); }} accent />
                <MenuAction icon={<Archive />} label={post.is_archived ? "Restore from archive" : "Archive"} onClick={() => void changeSetting("is_archived")} disabled={busy} />
                <MenuAction icon={<Heart />} label={post.hide_likes ? "Show like count to others" : "Hide like count to others"} onClick={() => void changeSetting("hide_likes")} disabled={busy} />
                <MenuAction icon={<Send />} label={post.hide_shares ? "Show share count" : "Hide share count"} onClick={() => void changeSetting("hide_shares")} disabled={busy} />
                <MenuAction icon={<MessageSquareOff />} label={post.comments_disabled ? "Turn on commenting" : "Turn off commenting"} onClick={() => void changeSetting("comments_disabled")} disabled={busy} />
                <MenuAction icon={<Download />} label={post.downloads_disabled ? "Turn on downloading" : "Turn off downloading"} onClick={() => void changeSetting("downloads_disabled")} disabled={busy} />
                <MenuAction icon={<Pencil />} label="Edit" onClick={() => { setMenuOpen(false); setEditedCaption(post.caption ?? ""); setEditing(true); }} />
                <MenuAction icon={<Crop />} label="Adjust preview" onClick={() => { setMenuOpen(false); onAdjustPreview(); }} />
                <MenuAction icon={<BarChart2 />} label="View Insights" onClick={() => { setMenuOpen(false); onInsights(); }} />
                <MenuAction icon={<UserCheck />} label={post.partnership_label_enabled ? "Remove partnership label" : "Partnership label and ads"} onClick={() => void changeSetting("partnership_label_enabled")} disabled={busy} />
                <MenuAction icon={<Pin />} label={post.is_pinned ? "Unpin from main grid" : "Pin to main grid"} onClick={() => void changeSetting("is_pinned")} disabled={busy} />
                <MenuAction icon={<Trash2 />} label="Delete" destructive onClick={() => { setMenuOpen(false); void onDelete(post.id); }} />
              </div>
            ) : (
              <div className="divide-y divide-white/5 text-sm">
                <MenuAction icon={<EyeOff />} label="Not interested" onClick={() => { toast.success("We’ll show you less content like this."); setMenuOpen(false); }} />
                <MenuAction icon={<Link2 />} label="Copy link" onClick={() => void copyLink()} />
                <MenuAction icon={<UserCheck />} label="About this account" onClick={() => { toast.info(handle); setMenuOpen(false); }} />
                <MenuAction icon={<Flag />} label="Report" destructive onClick={() => void reportPost()} />
              </div>
            )}
          </section>
        </div>
      )}
      {editing && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Edit post">
          <section className="w-full max-w-md space-y-3 rounded-2xl border border-white/10 bg-[#17171f] p-4 text-white">
            <h2 className="text-sm font-semibold">Edit post caption</h2>
            <textarea value={editedCaption} onChange={(event) => setEditedCaption(event.target.value)} maxLength={2200}
              className="min-h-32 w-full rounded-xl border border-white/15 bg-black/30 p-3 text-sm outline-none focus:border-indigo-400"
              aria-label="Post caption" />
            <p className="text-right text-[10px] text-white/45">{editedCaption.length}/2,200</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-white/15 px-4 py-2 text-xs">Cancel</button>
              <button type="button" disabled={busy || editedCaption.length > 2200} onClick={async () => {
                setBusy(true);
                try { await onEdit(post.id, editedCaption); setEditing(false); toast.success("Post updated."); }
                catch { toast.error("Post could not be updated."); }
                finally { setBusy(false); }
              }} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold disabled:opacity-50">Save changes</button>
            </div>
          </section>
        </div>
      )}
    </article>
  );
}

function QuickTile({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 rounded-xl bg-white/5 py-3 text-xs font-medium hover:bg-white/10">{icon}{label}</button>;
}
function MenuAction({ icon, label, onClick, accent, destructive, disabled }: { icon: ReactNode; label: string; onClick: () => void; accent?: boolean; destructive?: boolean; disabled?: boolean }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={`flex w-full items-center gap-3.5 px-4 py-3 text-left hover:bg-white/5 disabled:opacity-50 ${accent ? "font-semibold text-indigo-300" : destructive ? "font-semibold text-rose-400" : ""}`}>
    <span className="h-5 w-5">{icon}</span>{label}
  </button>;
}
function compact(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0);
}


function ProfileDockAction({ children, label, count, active, onClick, tone }: { children: ReactNode; label: string; count: number | null; active?: boolean; onClick: () => void; tone: "like" | "cyan" | "violet" | "muted" }) {
  return <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} title={label} className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[11px] px-2 text-xs font-semibold tabular-nums transition ${tone === "like" ? "text-white hover:bg-rose-500/10 hover:text-rose-300" : tone === "cyan" ? "text-white hover:bg-cyan-400/10 hover:text-cyan-200" : tone === "violet" ? "text-white hover:bg-violet-500/10 hover:text-violet-200" : "text-white/75 hover:bg-white/5"} ${active && tone === "like" ? "bg-rose-500/15 text-rose-300" : ""}`}><span className="grid h-7 w-7 shrink-0 place-items-center">{children}</span>{count !== null && <span>{compact(count)}</span>}</button>;
}
