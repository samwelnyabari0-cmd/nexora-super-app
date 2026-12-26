import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, RefreshCw, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { getOfflineActions, updateOfflineAction, type OfflineAction } from "@/lib/offline-storage";

const actionLabels: Record<OfflineAction["kind"], string> = {
  "post.create": "Post", "post.like": "Like", "post.unlike": "Unlike",
  "post.bookmark": "Save post", "post.unbookmark": "Unsave post",
  "post.comment": "Comment", "draft.upsert": "Save draft", "draft.delete": "Delete draft",
  "message.direct": "Direct message", "message.group": "Group message",
};

export function OfflineActivityPanel() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OfflineAction[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!user?.id) { setItems([]); return; }
    setLoading(true);
    try { setItems(await getOfflineActions(user.id)); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load offline activity."); }
    finally { setLoading(false); }
  }, [user?.id]);

  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  useEffect(() => {
    const update = () => { if (open) void refresh(); };
    window.addEventListener("nexora:offline-action-enqueued", update);
    window.addEventListener("nexora:offline-action-synced", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("nexora:offline-action-enqueued", update);
      window.removeEventListener("nexora:offline-action-synced", update);
      window.removeEventListener("online", update);
    };
  }, [open, refresh]);

  const counts = useMemo(() => ({
    pending: items.filter((item) => item.status === "pending").length,
    syncing: items.filter((item) => item.status === "syncing").length,
    conflicts: items.filter((item) => item.status === "conflict").length,
  }), [items]);

  async function retry(item: OfflineAction) {
    setBusyId(item.id);
    try {
      await updateOfflineAction(item.id, { status: "pending", attempts: 0, nextAttemptAt: 0, lastError: undefined });
      await refresh();
      window.dispatchEvent(new Event("nexora:offline-action-enqueued"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not retry this action.");
    } finally { setBusyId(""); }
  }

  return <>
    <Button type="button" size="icon" variant="ghost" className="relative h-9 w-9 rounded-full"
      onClick={() => setOpen(true)} aria-label={`Offline activity: ${counts.pending} pending, ${counts.conflicts} need attention`}
      title="Offline activity">
      <Activity className="h-4 w-4" />
      {items.length > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-[9px] font-bold leading-4 text-primary-foreground">{items.length > 9 ? "9+" : items.length}</span>}
    </Button>
    {open && <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-2 sm:items-center sm:p-4"
      role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="offline-activity-title"
        className="max-h-[82dvh] w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-background shadow-2xl">
        <header className="flex items-center gap-3 border-b p-4">
          <div className="min-w-0 flex-1">
            <h2 id="offline-activity-title" className="font-semibold">Offline activity</h2>
            <p className="text-xs text-muted-foreground">Actions are stored on this device and synced when you reconnect.</p>
          </div>
          <Button type="button" size="icon" variant="ghost" onClick={() => setOpen(false)} aria-label="Close offline activity"><X className="h-4 w-4" /></Button>
        </header>
        <div className="grid grid-cols-3 gap-2 p-3">
          <div className="rounded-xl border bg-muted/30 p-2"><Clock3 className="mb-1 h-4 w-4 text-muted-foreground" /><p className="text-lg font-semibold tabular-nums">{counts.pending}</p><p className="text-[11px] text-muted-foreground">Pending</p></div>
          <div className="rounded-xl border bg-muted/30 p-2"><RefreshCw className="mb-1 h-4 w-4 text-primary" /><p className="text-lg font-semibold tabular-nums">{counts.syncing}</p><p className="text-[11px] text-muted-foreground">Syncing</p></div>
          <div className="rounded-xl border bg-muted/30 p-2"><AlertTriangle className="mb-1 h-4 w-4 text-destructive" /><p className="text-lg font-semibold tabular-nums">{counts.conflicts}</p><p className="text-[11px] text-muted-foreground">Needs attention</p></div>
        </div>
        <div className="max-h-[calc(82dvh-150px)] space-y-2 overflow-y-auto px-3 pb-4">
          {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading activity…</p> :
            items.length === 0 ? <div className="py-10 text-center"><CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-success" /><p className="text-sm font-medium">All caught up</p><p className="text-xs text-muted-foreground">No queued actions need syncing.</p></div> :
            items.map((item) => <article key={item.id} className="flex items-start gap-3 rounded-xl border p-3">
              <div className="mt-0.5 rounded-lg bg-muted p-2">{item.status === "conflict" ? <AlertTriangle className="h-4 w-4 text-destructive" /> : item.status === "syncing" ? <RefreshCw className="h-4 w-4 animate-spin text-primary" /> : <WifiOff className="h-4 w-4 text-muted-foreground" />}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{actionLabels[item.kind]}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(item.createdAt).toLocaleString()} · {item.status === "conflict" ? "Needs attention" : item.status === "syncing" ? "Syncing" : "Waiting to sync"}</p>
                {item.lastError && <p className="mt-1 break-words text-xs text-destructive">{item.lastError}</p>}
              </div>
              {item.status === "conflict" && <Button type="button" size="sm" variant="outline" disabled={busyId !== ""} onClick={() => void retry(item)}>{busyId === item.id ? "Retrying…" : "Retry"}</Button>}
            </article>)}
        </div>
      </section>
    </div>}
  </>;
}
