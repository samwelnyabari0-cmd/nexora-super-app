import { useCallback, useEffect, useState } from "react";
import { Download, Trash2, X, WifiOff, ChevronRight, Pin, PinOff, ShieldCheck, Sparkles, Pause, Play, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import {
  COMMUTE_CACHE,
  clearCommutePack,
  clearUnpinnedCommuteMedia,
  formatOfflineBytes,
  getCommutePackUsage,
  requestPersistentStorage,
  listCommutePack,
  type CommutePackUsage,
  removeCommuteMedia,
  setCommuteMediaPinned,
  type CommuteMediaItem,
  cancelCommuteDownload,
  listCommuteDownloadJobs,
  pauseCommuteDownload,
  resumeCommuteDownload,
} from "@/lib/offline-storage";
import { isResumableDownloadActive, type ResumableDownloadJob } from "@/lib/resumable-downloads";

type PreviewItem = CommuteMediaItem & { previewUrl?: string; thumbnailPreviewUrl?: string };

export function OfflinePackManager() {
  const confirm = useNexoraConfirm();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [usage, setUsage] = useState<CommutePackUsage | null>(null);
  const [downloadJobs, setDownloadJobs] = useState<ResumableDownloadJob[]>([]);
  const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes + item.thumbnailSizeBytes, 0);

  const refreshJobs = useCallback(async () => {
    try { setDownloadJobs(await listCommuteDownloadJobs()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load the download queue."); }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    const createdUrls: string[] = [];
    try {
      const stored = await listCommutePack();
      const currentUsage = await getCommutePackUsage();
      const currentJobs = await listCommuteDownloadJobs();
      setUsage(currentUsage);
      setDownloadJobs(currentJobs);
      const cache = await caches.open(COMMUTE_CACHE);
      const hydrated = await Promise.all(stored.map(async (item) => {
        const response = await cache.match(item.offlineUrl);
        const thumbnailResponse = item.offlineThumbnailUrl
          ? await cache.match(item.offlineThumbnailUrl)
          : undefined;
        const previewUrl = response ? URL.createObjectURL(await response.blob()) : undefined;
        const thumbnailPreviewUrl = thumbnailResponse ? URL.createObjectURL(await thumbnailResponse.blob()) : undefined;
        if (previewUrl) createdUrls.push(previewUrl);
        if (thumbnailPreviewUrl) createdUrls.push(thumbnailPreviewUrl);
        return { ...item, previewUrl, thumbnailPreviewUrl };
      }));
      setItems((previous) => {
        previous.forEach((item) => {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
          if (item.thumbnailPreviewUrl) URL.revokeObjectURL(item.thumbnailPreviewUrl);
        });
        return hydrated;
      });
    } catch (reason) {
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
      setError(reason instanceof Error ? reason.message : "Your offline pack could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  useEffect(() => {
    const handlePackUpdate = () => {
      if (open) void refresh();
    };
    const handleJobsUpdate = () => {
      if (open) void refreshJobs();
    };
    window.addEventListener("nexora:offline-pack-updated", handlePackUpdate);
    window.addEventListener("nexora:download-jobs-updated", handleJobsUpdate);
    return () => {
      window.removeEventListener("nexora:offline-pack-updated", handlePackUpdate);
      window.removeEventListener("nexora:download-jobs-updated", handleJobsUpdate);
    };
  }, [open, refresh, refreshJobs]);

  useEffect(() => () => {
    items.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      if (item.thumbnailPreviewUrl) URL.revokeObjectURL(item.thumbnailPreviewUrl);
    });
  }, [items]);

  async function remove(id: string) {
    setBusyId(id);
    try {
      await removeCommuteMedia(id);
      await refresh();
      window.dispatchEvent(new Event("nexora:offline-pack-updated"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this item.");
    } finally {
      setBusyId("");
    }
  }

  async function cleanUnpinned() {
    const count = items.filter((item) => !item.pinnedAt).length;
    if (!count) return;
    if (!(await confirm({ title: "Clean up unpinned downloads?", description: `This removes ${count} unpinned offline item(s). Pinned downloads are protected.`, confirmLabel: "Clean up" }))) return;
    setBusyId("cleanup");
    try { await clearUnpinnedCommuteMedia(); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not clean unpinned downloads."); }
    finally { setBusyId(""); }
  }

  async function togglePin(item: PreviewItem) {
    setBusyId(item.id);
    try { await setCommuteMediaPinned(item.id, !item.pinnedAt); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update this pin."); }
    finally { setBusyId(""); }
  }

  async function pauseDownload(id: string) {
    try { await pauseCommuteDownload(id); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not pause this download."); }
  }

  async function resumeDownload(id: string) {
    setBusyId(id);
    try { await resumeCommuteDownload(id); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not resume this download."); }
    finally { setBusyId(""); }
  }

  async function cancelDownload(id: string) {
    try { await cancelCommuteDownload(id); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not cancel this download."); }
  }

  async function clearAll() {
    if (!(await confirm({ title: "Remove all downloaded items?", description: "This removes every downloaded item from this device. Your online content and account data remain intact.", confirmLabel: "Remove downloads" }))) return;
    setBusyId("all");
    try {
      await clearCommutePack();
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not clear your offline pack.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="mb-8 w-full min-w-0 max-w-full">
      <h2 className="mb-1 text-lg font-semibold">Offline storage</h2>
      <p className="mb-3 max-w-full text-sm leading-relaxed text-muted-foreground">
        NEXORA automatically prepares videos you are likely to enjoy while you watch. Your pack stays on this device for offline viewing.
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-auto w-full min-w-0 max-w-full justify-between gap-3 overflow-hidden rounded-2xl px-3 py-3 text-left"
        onClick={() => {
          setOpen(true);
          // Ask from this user gesture so browsers can protect the offline pack
          // from automatic eviction when persistent storage is supported.
          void requestPersistentStorage().then(() => {
            window.dispatchEvent(new Event("nexora:offline-pack-updated"));
          }).catch(() => undefined);
        }}
        aria-label={"Open offline pack, " + items.length + " saved items"}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Download className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">Daily Commute Pack</span>
            <span className="block text-xs text-muted-foreground">{items.length} saved · {formatOfflineBytes(usage?.packLimitBytes ?? 150 * 1024 * 1024)} pack limit</span>
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Button>

      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center overflow-x-hidden bg-black/70 p-2 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="offline-pack-title" className="max-h-[88svh] w-full min-w-0 max-w-2xl overflow-hidden rounded-2xl border bg-background shadow-2xl">
            <header className="flex min-w-0 flex-wrap items-center gap-2 border-b p-3 sm:gap-3 sm:p-4">
              <div className="min-w-0 flex-1 basis-36">
                <h2 id="offline-pack-title" className="truncate font-display text-base font-bold sm:text-lg">Daily Commute Pack</h2>
                <p className="text-xs leading-relaxed text-muted-foreground">{items.length} of {usage?.itemLimit ?? 15} items · {formatOfflineBytes(totalBytes)} of {formatOfflineBytes(usage?.packLimitBytes ?? 150 * 1024 * 1024)} used</p>
              </div>
              {items.some((item) => !item.pinnedAt) && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => void cleanUnpinned()} disabled={busyId !== ""}><Sparkles className="mr-1 h-4 w-4" /> Clean unpinned</Button>}
              {items.length > 0 && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => void clearAll()} disabled={busyId !== ""}><Trash2 className="mr-1 h-4 w-4" /> Clear all</Button>}
              <Button type="button" variant="ghost" size="icon" className="ml-auto shrink-0" onClick={() => setOpen(false)} aria-label="Close offline pack"><X /></Button>
            </header>
            <div className="max-h-[calc(88svh-76px)] min-w-0 space-y-3 overflow-x-hidden overflow-y-auto p-3 sm:p-4">
              <div className="flex items-start gap-2 rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                NEXORA automatically saves a small number of unwatched videos while you watch on Wi-Fi. When you open this panel, we ask your browser to preserve offline files when supported. Pin important downloads to protect them from one-tap cleanup. Clear all remains an explicit full removal.
              </div>
              {usage?.deviceQuotaBytes ? (
                <p className="rounded-lg border px-3 py-2 text-[11px] text-muted-foreground">
                  Browser storage: {formatOfflineBytes(usage.deviceUsageBytes ?? 0)} used of {formatOfflineBytes(usage.deviceQuotaBytes)} available.
                  {usage.persistent === false ? " Your browser may clear offline files when device storage is low." : usage.persistent === true ? " Persistent storage is enabled." : ""}
                </p>
              ) : null}
              {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
              {downloadJobs.length > 0 && (
                <section aria-label="Offline download queue" className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Download queue</h3>
                    <span className="text-[11px] text-muted-foreground">{downloadJobs.length} job(s)</span>
                  </div>
                  {downloadJobs.map((job) => {
                    const percent = job.totalBytes && job.totalBytes > 0 ? Math.min(100, Math.round(job.bytesDownloaded / job.totalBytes * 100)) : 0;
                    const title = typeof job.metadata.title === "string" ? job.metadata.title : "Offline media";
                    const statusLabel = job.status === "paused" && job.pauseReason === "offline" ? "waiting for connection"
                      : job.status === "paused" && job.pauseReason === "interrupted" ? "recovered"
                        : job.status === "paused" && job.pauseReason === "user" ? "paused by you" : job.status;
                    return (
                      <article key={job.id} className="min-w-0 space-y-2 rounded-lg bg-muted/30 p-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">{statusLabel}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: percent + "%" }} />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] tabular-nums text-muted-foreground">
                            {formatOfflineBytes(job.bytesDownloaded)}{job.totalBytes ? " / " + formatOfflineBytes(job.totalBytes) + " · " + percent + "%" : " downloaded"}
                          </span>
                          <span className="flex items-center gap-1">
                            {job.status === "downloading" && isResumableDownloadActive(job.id) ? (
                              <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => void pauseDownload(job.id)}><Pause className="mr-1 h-3 w-3" /> Pause</Button>
                            ) : (
                              <Button type="button" size="sm" variant="ghost" className="h-7 px-2" disabled={busyId === job.id} onClick={() => void resumeDownload(job.id)}><Play className="mr-1 h-3 w-3" /> {job.status === "completed" ? "Finish save" : "Resume"}</Button>
                            )}
                            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => void cancelDownload(job.id)}><XCircle className="mr-1 h-3 w-3" /> Cancel</Button>
                          </span>
                        </div>
                        {job.error && <p className="text-[10px] text-destructive">{job.error}</p>}
                      </article>
                    );
                  })}
                </section>
              )}
              {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading your offline items…</p> :
                items.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Your pack fills automatically as you watch on Wi-Fi. NEXORA prioritizes unwatched videos related to topics you have liked.</p> :
                  items.map((item) => (
                    <article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-xl border p-3 sm:flex-row">
                      <div className="h-32 w-full shrink-0 overflow-hidden rounded-lg bg-black sm:h-24 sm:w-32">
                        {item.mediaType === "video" && item.previewUrl
                          ? <video src={item.previewUrl} poster={item.thumbnailPreviewUrl} controls playsInline preload="metadata" className="h-full w-full object-contain" />
                          : item.mediaType === "audio" && item.previewUrl
                            ? <div className="flex h-full items-center justify-center p-2"><audio src={item.previewUrl} controls preload="metadata" className="w-full" /></div>
                            : item.previewUrl
                              ? <a href={item.previewUrl} target="_blank" rel="noreferrer" className="grid h-full place-items-center text-xs text-white">Open saved file</a>
                              : <div className="grid h-full place-items-center text-xs text-white">File missing</div>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-sm font-semibold">{item.title || "NEXORA media"}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">{item.contentType === "reel" ? "Reel" : item.contentType === "lesson" ? "Study material" : "Video"} · {formatOfflineBytes(item.sizeBytes)}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">Saved {new Date(item.savedAt).toLocaleDateString()}</p>
                        {item.pinnedAt && <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-primary"><ShieldCheck className="h-3 w-3" /> Protected from cleanup</p>}
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Button type="button" size="sm" variant="ghost" className="h-8 px-2" disabled={busyId !== ""} onClick={() => void togglePin(item)}>{item.pinnedAt ? <PinOff className="mr-1 h-3.5 w-3.5" /> : <Pin className="mr-1 h-3.5 w-3.5" />}{item.pinnedAt ? "Unpin" : "Keep offline"}</Button>
                          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-destructive" disabled={busyId !== ""} onClick={() => void remove(item.id)}><Trash2 className="mr-1 h-3.5 w-3.5" /> Remove</Button>
                        </div>
                      </div>
                    </article>
                  ))}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
