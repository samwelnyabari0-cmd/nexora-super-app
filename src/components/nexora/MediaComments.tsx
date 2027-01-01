import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { Avatar } from "@/components/nexora/ui";
import { getBlockedUserIds } from "@/lib/user-blocks";

type MediaComment = {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  timestamp_seconds?: number | null;
  display_name?: string | null;
  handle?: string | null;
  avatar_url?: string | null;
};

export function MediaComments({
  postId,
  open,
  onClose,
  variant = "panel",
  onCountChange,
  initialTimestamp = null,
  onTimestampClick,
}: {
  postId: string;
  open: boolean;
  onClose: () => void;
  variant?: "panel" | "sheet";
  onCountChange?: (count: number) => void;
  initialTimestamp?: number | null;
  onTimestampClick?: (seconds: number) => void;
}) {
  const { user } = useSession();
  const [comments, setComments] = useState<MediaComment[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [timestamp, setTimestamp] = useState<number | null>(initialTimestamp);
  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;

  useEffect(() => { setTimestamp(initialTimestamp); }, [initialTimestamp, open]);

  const loadComments = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("user_media_post_comments")
      .select("id, user_id, text, created_at, timestamp_seconds")
      .eq("post_id", postId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("Could not load media comments:", error);
      toast.error("Could not load comments.");
      setLoading(false);
      return;
    }

    const blockedIds = new Set(await getBlockedUserIds().catch(() => []));
    const rows = (data ?? [])
      .map((row: any) => ({ ...row, content: row.text, timestamp_seconds: row.timestamp_seconds ?? null }))
      .filter((comment: MediaComment) => !blockedIds.has(comment.user_id)) as MediaComment[];
    const userIds = [...new Set(rows.map((comment) => comment.user_id).filter(Boolean))];
    let profileById: Record<string, { display_name: string | null; handle: string | null; avatar_url: string | null }> = {};
    if (userIds.length) {
      const { data: profiles, error: profilesError } = await (supabase as any)
        .rpc("get_public_comment_profiles", { target_user_ids: userIds });
      if (!profilesError) profileById = Object.fromEntries((profiles ?? []).map((profile: any) => [profile.id, profile]));
    }
    const hydrated = rows.map((comment) => ({
      ...comment,
      display_name: profileById[comment.user_id]?.display_name ?? null,
      handle: profileById[comment.user_id]?.handle ?? null,
      avatar_url: profileById[comment.user_id]?.avatar_url ?? null,
    }));
    setComments(hydrated);
    onCountChangeRef.current?.(hydrated.length);
    setLoading(false);
  }, [postId]);

  useEffect(() => {
    if (open) void loadComments();
  }, [open, loadComments]);

  useEffect(() => {
    if (!open) return;
    const refreshAfterBlockChange = () => { void loadComments(); };
    window.addEventListener("nexora:user-blocks-updated", refreshAfterBlockChange);
    return () => window.removeEventListener("nexora:user-blocks-updated", refreshAfterBlockChange);
  }, [open, loadComments]);

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const plainText = draft.trim();
    const content = plainText.slice(0, 2000);
    if (!content || sending) return;
    if (!user) {
      toast.error("Sign in to comment.");
      return;
    }
    setSending(true);
    const { error } = await (supabase as any).rpc("add_user_media_post_comment_with_timestamp", {
      target_post_id: postId,
      comment_text: content,
      comment_timestamp_seconds: timestamp,
    });
    if (error) {
      console.error("Could not add media comment:", error);
      toast.error("Could not add your comment.");
      setSending(false);
      return;
    }
    setDraft("");
    toast.success("Comment added.");
    await loadComments();
    setSending(false);
  }

  if (!open) return null;

  const content = (
    <section aria-label="Comments" className={variant === "sheet"
      ? "flex h-[min(88dvh,760px)] max-h-[calc(100dvh-env(safe-area-inset-top)-12px)] min-h-[360px] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#090a12] text-white shadow-2xl"
      : "flex max-h-[min(70vh,560px)] min-h-64 flex-col overflow-hidden rounded-xl border bg-card"}>
      <header className="flex items-center justify-between border-b p-4">
        <div className="flex items-center gap-2 font-semibold"><MessageCircle className="h-5 w-5" /> Comments <span className="text-xs font-normal text-muted-foreground">{comments.length}</span></div>
        <button type="button" onClick={onClose} aria-label="Close comments" className="grid h-9 w-9 place-items-center rounded-full hover:bg-muted/20"><X className="h-5 w-5" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
        {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading comments…</p>
          : comments.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No comments yet. Start the conversation.</p>
          : comments.map((comment) => {
            const name = comment.display_name || comment.handle || "NEXORA User";
            const legacyAnchor = comment.content.match(/^\[(\d{1,2}):(\d{2})\]\s*/);
            const body = legacyAnchor ? comment.content.slice(legacyAnchor[0].length) : comment.content;
            const anchorSeconds = comment.timestamp_seconds ?? (legacyAnchor ? Number(legacyAnchor[1]) * 60 + Number(legacyAnchor[2]) : null);
            const anchorLabel = anchorSeconds === null ? null : Math.floor(anchorSeconds / 60) + ":" + String(Math.floor(anchorSeconds % 60)).padStart(2, "0");
            return <article key={comment.id} className="flex items-start gap-3">
              <Avatar name={name} src={comment.avatar_url} size={36} storyUserId={comment.user_id} />
              <div className="min-w-0 flex-1">
                <p className="text-sm"><span className="mr-2 font-semibold">{name}</span>{anchorSeconds !== null && <button type="button" onClick={() => onTimestampClick?.(anchorSeconds)} className="mr-2 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">[{anchorLabel}]</button>}{body}</p>
                <time className="mt-1 block text-[11px] text-muted-foreground">{new Date(comment.created_at).toLocaleString()}</time>
              </div>
            </article>;
          })}
      </div>
      {timestamp !== null && <div className="flex items-center justify-between border-t border-white/10 px-3 pt-2 text-[10px] text-cyan-200"><span>Chapter anchor · {Math.floor(timestamp / 60)}:{String(Math.floor(timestamp % 60)).padStart(2, "0")}</span><button type="button" onClick={() => setTimestamp(null)} className="text-slate-400">Remove</button></div>}
      <form onSubmit={submitComment} className="sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#090a12] p-3 pb-[max(env(safe-area-inset-bottom),12px)] shadow-[0_-10px_24px_rgba(0,0,0,0.24)]">
        <label className="sr-only" htmlFor={`media-comment-${postId}`}>Write a comment</label>
        <input id={`media-comment-${postId}`} value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder={user ? "Add a comment…" : "Sign in to comment…"}
          className="min-h-11 min-w-0 flex-1 rounded-full border border-white/15 bg-white/[0.07] px-4 py-2.5 text-sm text-white outline-none placeholder:text-white/45 focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-300/20" maxLength={2000} />
        <button type="submit" disabled={!draft.trim() || sending} aria-label="Post comment" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 text-white shadow-[0_0_16px_rgba(168,85,247,.25)] disabled:opacity-40">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );

  if (variant === "sheet") return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full max-w-xl" onClick={(event) => event.stopPropagation()}>{content}</div>
    </div>
  );

  return content;
}
