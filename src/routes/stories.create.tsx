import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowLeft, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/stories/create")({
  head: () => ({ meta: [{ title: "Create a Story — NEXORA" }] }),
  component: CreateStory,
});

function CreateStory() {
  const { user } = useSession();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [preview, setPreview] = useState("");
  const [saving, setSaving] = useState(false);

  const chooseFile = (next: File | undefined) => {
    if (!next) return;
    if (!next.type.startsWith("image/") && !next.type.startsWith("video/")) {
      toast.error("Choose an image or video.");
      return;
    }
    if (next.type.startsWith("video/") && next.size > 250 * 1024 * 1024) {
      toast.error("Story videos must be 250 MB or smaller.");
      return;
    }
    if (next.type.startsWith("image/") && next.size > 25 * 1024 * 1024) {
      toast.error("Story images must be 25 MB or smaller.");
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setFile(next);
    setPreview(URL.createObjectURL(next));
  };

  const publish = async () => {
    if (!user?.id) { toast.error("Sign in to share a Story."); void navigate({ to: "/auth" }); return; }
    if (!file) { toast.error("Choose a photo or video first."); return; }
    setSaving(true);
    const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || (file.type.startsWith("video/") ? "mp4" : "jpg");
    const objectKey = user.id + "/stories/" + crypto.randomUUID() + "." + extension;
    let dailyReserved = false;
    let storageReserved = false;
    let uploaded = false;
    let storageCommitted = false;
    try {
      const { error: dailyReserveError } = await (supabase as any).rpc("reserve_daily_media_upload", {
        p_object_key: objectKey, p_provider: "supabase",
      });
      if (dailyReserveError) throw dailyReserveError;
      dailyReserved = true;

      const { error: storageReserveError } = await (supabase as any).rpc("reserve_account_storage", {
        p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey, p_bytes: file.size,
      });
      if (storageReserveError) throw storageReserveError;
      storageReserved = true;

      const { error: uploadError } = await supabase.storage.from("post-media").upload(objectKey, file, {
        contentType: file.type,
        upsert: false,
        cacheControl: "86400",
      });
      if (uploadError) throw uploadError;
      uploaded = true;

      const { error: storageCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
        p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey, p_actual_bytes: file.size,
      });
      if (storageCommitError) throw storageCommitError;
      storageCommitted = true;

      const { error: dailyCommitError } = await (supabase as any).rpc("complete_daily_media_upload", {
        p_object_key: objectKey, p_provider: "supabase",
      });
      if (dailyCommitError) throw dailyCommitError;
      dailyReserved = false;

      const mediaUrl = supabase.storage.from("post-media").getPublicUrl(objectKey).data.publicUrl;
      const { error: insertError } = await (supabase as any).from("stories").insert({
        user_id: user.id,
        media_url: mediaUrl,
        media_type: file.type.startsWith("video/") ? "video" : "image",
        duration_ms: file.type.startsWith("video/") ? 60000 : 5000,
        caption: caption.trim() || null,
        media_storage_provider: "supabase",
        media_storage_key: objectKey,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
      if (insertError) {
        await supabase.storage.from("post-media").remove([objectKey]);
        await (supabase as any).rpc("release_account_storage_object", {
          p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey,
        });
        storageCommitted = false;
        throw insertError;
      }
      toast.success("Your Story is live for 24 hours.");
      void navigate({ to: "/" });
    } catch (error) {
      if (uploaded) await supabase.storage.from("post-media").remove([objectKey]).catch(() => undefined);
      if (storageCommitted) {
        await (supabase as any).rpc("release_account_storage_object", {
          p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey,
        }).catch(() => undefined);
      } else if (storageReserved) {
        await (supabase as any).rpc("release_account_storage_reservation", {
          p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey,
        }).catch(() => undefined);
      }
      if (dailyReserved) {
        await (supabase as any).rpc("release_daily_media_upload", {
          p_object_key: objectKey, p_provider: "supabase",
        }).catch(() => undefined);
      }
      toast.error(error instanceof Error ? error.message : "Could not publish your Story.");
    } finally {
      setSaving(false);
    }
  };

  return <main className="mx-auto min-h-[80vh] max-w-xl space-y-5 p-4 pb-24">
    <header className="flex items-center gap-3"><Link to="/" aria-label="Back home" className="grid h-10 w-10 place-items-center rounded-full border"><ArrowLeft className="h-4 w-4" /></Link><div><h1 className="text-lg font-bold">Create a Story</h1><p className="text-xs text-muted-foreground">Share a moment that disappears after 24 hours.</p></div></header>
    <button type="button" onClick={() => fileRef.current?.click()} className="grid min-h-[55vh] w-full place-items-center overflow-hidden rounded-3xl border border-dashed bg-muted/30">
      {preview ? file?.type.startsWith("video/") ? <video src={preview} controls playsInline className="max-h-[65vh] w-full object-contain" /> : <img src={preview} alt="Story preview" className="max-h-[65vh] w-full object-contain" /> : <span className="flex flex-col items-center gap-3 text-muted-foreground"><ImagePlus className="h-12 w-12" /><span className="font-medium">Choose a photo or video</span><span className="text-xs">Photo up to 25 MB · Video up to 250 MB</span></span>}
    </button>
    <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(event) => chooseFile(event.target.files?.[0])} />
    <textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={500} rows={3} placeholder="Add a caption..." className="w-full resize-none rounded-2xl border bg-background p-3 text-sm outline-none focus:border-primary" />
    <Button className="w-full" disabled={!file || saving} onClick={() => void publish()}>{saving ? "Publishing Story..." : "Share to Story"}</Button>
  </main>;
}
