import { useState } from "react";
import { Download, FileText, Image as ImageIcon, Play, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { documentTypeLabel, formatAttachmentSize, safeAttachmentName } from "./message-attachments";

type MessageAttachmentProps = {
  url?: string;
  fileName?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
};

export function MessageAttachment({ url, fileName, mimeType, sizeBytes }: MessageAttachmentProps) {
  const name = safeAttachmentName(fileName ?? "");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const isImage = mimeType?.startsWith("image/") || /\.(avif|gif|jpe?g|png|webp|heic)$/i.test(name);
  const isVideo = mimeType?.startsWith("video/") || /\.(m4v|mov|mp4|webm|ogv)$/i.test(name);
  const isPdf = mimeType === "application/pdf" || /\.pdf$/i.test(name);

  const downloadAttachment = async () => {
    if (!url || downloading) return;
    setDownloading(true);
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const blob = await response.blob();
      if (!blob.size) throw new Error("The downloaded file is empty.");
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      console.warn("NEXORA attachment download could not be proxied; opening the original URL instead.", error);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      toast.error("Direct download was blocked by the file host. The original file was opened instead.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <div className="mb-2 flex max-w-sm items-center gap-3 rounded-xl border border-current/10 bg-background/40 p-3">
        {url ? (
          <button type="button" onClick={() => setViewerOpen(true)} aria-label={`Preview ${name}`} className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-primary/10 text-primary">
            {isImage ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" /> : isVideo ? <Play className="h-6 w-6" aria-hidden /> : <FileText className="h-5 w-5" aria-hidden />}
          </button>
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><FileText className="h-5 w-5" aria-hidden /></span>
        )}
        <button type="button" onClick={() => url && setViewerOpen(true)} disabled={!url} className="min-w-0 flex-1 text-left disabled:cursor-default">
          <span className="block truncate text-sm font-medium" title={name}>{name}</span>
          <span className="block text-xs text-muted-foreground">{documentTypeLabel(mimeType)} · {typeof sizeBytes === "number" ? formatAttachmentSize(sizeBytes) : "Size unavailable"}</span>
        </button>
        {url ? (
          <button type="button" onClick={() => void downloadAttachment()} disabled={downloading} className="rounded-lg p-2 text-primary hover:bg-primary/10 disabled:opacity-50" aria-label={`Download ${name}`}>
            <Download className="h-4 w-4" />
          </button>
        ) : <span className="text-xs text-muted-foreground">Unavailable</span>}
      </div>
      <Dialog open={viewerOpen} onOpenChange={(open) => { setViewerOpen(open); if (!open) setZoomed(false); }}>
        <DialogContent className="flex h-[min(92dvh,900px)] w-[96vw] max-w-6xl flex-col gap-3 overflow-hidden border-white/10 bg-black/95 p-3 text-white sm:rounded-2xl">
          <div className="flex min-w-0 items-center justify-between gap-3 pr-9">
            <DialogTitle className="truncate text-sm font-medium text-white">{name}</DialogTitle>
            <button type="button" onClick={() => void downloadAttachment()} disabled={downloading} className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50" aria-label={`Download ${name}`}>
              <Download className="h-4 w-4" /> Download
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-xl bg-black">
            {isImage && url ? (
              <div className="flex h-full w-full items-center justify-center overflow-auto">
                <button type="button" onClick={() => setZoomed((value) => !value)} className="relative flex h-full w-full items-center justify-center overflow-auto" aria-label={zoomed ? "Zoom out image" : "Zoom in image"}>
                  <img src={url} alt={name} className={zoomed ? "max-w-none cursor-zoom-out object-contain" : "max-h-full max-w-full cursor-zoom-in object-contain"} style={zoomed ? { width: "auto", height: "auto", maxHeight: "none", maxWidth: "none" } : undefined} />
                  <span className="absolute bottom-3 right-3 rounded-full bg-black/70 p-2 text-white">{zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}</span>
                </button>
              </div>
            ) : isVideo && url ? (
              <video src={url} controls playsInline preload="metadata" className="max-h-full max-w-full rounded-lg" aria-label={name} />
            ) : isPdf && url ? (
              <iframe src={url} title={name} className="h-full w-full rounded-lg bg-white" />
            ) : (
              <div className="flex max-w-sm flex-col items-center gap-3 p-8 text-center text-white/75">
                <ImageIcon className="h-10 w-10" aria-hidden />
                <p className="text-sm">Preview is not available for this file type. You can still download the original file.</p>
                {url && <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-cyan-300 underline">Open file in a new tab</a>}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
