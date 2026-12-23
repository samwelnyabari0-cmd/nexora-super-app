import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, ShieldCheck, Wifi } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createMediaPoster } from "@/lib/media-poster";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";
import { uploadFileWithProgress } from "@/lib/media-upload";
import {
  cleanupR2MediaObjects,
  createR2MediaUploadUrl,
  verifyR2MediaUpload,
} from "@/lib/r2-media.functions";
import { shouldSkipBackgroundMediaPrefetch } from "@/components/nexora/NexoraMediaThumbnail";
import {
  LEGACY_MEDIA_POSTER_TARGETS,
  shouldRepairLegacyMediaPoster,
} from "@/lib/legacy-media-poster-repair";

export const Route = createFileRoute("/media-repair")({
  head: () => ({
    meta: [
      { title: "Repair missing media posters — NEXORA" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: LegacyMediaPosterRepairPage,
});

type TargetStatus = {
  id: string;
  label: string;
  state: "checking" | "ready" | "repairing" | "done" | "skipped" | "error";
  detail: string;
};

function LegacyMediaPosterRepairPage() {
  const [targets, setTargets] = useState<TargetStatus[]>(
    LEGACY_MEDIA_POSTER_TARGETS.map((target) => ({
      ...target,
      state: "checking",
      detail: "Checking ownership and existing poster metadata…",
    })),
  );
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [repairing, setRepairing] = useState(false);
  const [message, setMessage] = useState("");

  const refreshTargets = useCallback(async (currentUserId: string) => {
    const next = await Promise.all(
      LEGACY_MEDIA_POSTER_TARGETS.map(async (target) => {
        const { data, error } = await (supabase as any)
          .from("user_media_posts")
          .select("id,user_id,caption,media_type,media_storage_provider,media_storage_key,thumbnail_url,thumbnail_storage_key")
          .eq("id", target.id)
          .eq("user_id", currentUserId)
          .maybeSingle();
        if (error || !data) {
          return { ...target, state: "error" as const, detail: "This signed-in account cannot access the original post." };
        }
        if (!shouldRepairLegacyMediaPoster(data)) {
          return { ...target, state: "skipped" as const, detail: "A poster already exists or the source is not a verified R2 media reference. Nothing was changed." };
        }
        return { ...target, state: "ready" as const, detail: "Original video is present; poster can be generated safely." };
      }),
    );
    setTargets(next);
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!active) return;
      const currentUserId = data.user?.id ?? null;
      setUserId(currentUserId);
      if (currentUserId) await refreshTargets(currentUserId);
      else setTargets(LEGACY_MEDIA_POSTER_TARGETS.map((target) => ({
        ...target,
        state: "error",
        detail: "Sign in to the NEXORA account that owns these posts.",
      })));
      if (active) setLoading(false);
    }).catch(() => {
      if (!active) return;
      setTargets(LEGACY_MEDIA_POSTER_TARGETS.map((target) => ({
        ...target,
        state: "error",
        detail: "Could not verify the signed-in account. Refresh and try again.",
      })));
      setLoading(false);
    });
    return () => { active = false; };
  }, [refreshTargets]);

  const repair = async () => {
    if (!userId || repairing) return;
    if (shouldSkipBackgroundMediaPrefetch()) {
      setMessage("For this one-time repair, connect to Wi-Fi and turn off Data Saver. No video was downloaded.");
      return;
    }
    setRepairing(true);
    setMessage("Preparing a poster repair. Original videos will not be modified.");
    try {
      for (const target of LEGACY_MEDIA_POSTER_TARGETS) {
        setTargets((current) => current.map((item) => item.id === target.id
          ? { ...item, state: "repairing", detail: "Rechecking source video and poster fields…" }
          : item));
        const { data: post, error: readError } = await (supabase as any)
          .from("user_media_posts")
          .select("id,user_id,media_type,media_storage_provider,media_storage_key,thumbnail_url,thumbnail_storage_key")
          .eq("id", target.id)
          .eq("user_id", userId)
          .maybeSingle();
        if (readError || !post) throw new Error(`${target.label}: original post could not be read under this account.`);
        if (!shouldRepairLegacyMediaPoster(post)) {
          setTargets((current) => current.map((item) => item.id === target.id
            ? { ...item, state: "skipped", detail: "A thumbnail appeared or the source reference changed. Left untouched." }
            : item));
          continue;
        }

        setTargets((current) => current.map((item) => item.id === target.id
          ? { ...item, detail: "Fetching the original MP4 from R2…" }
          : item));
        const playback = await getFreshR2MediaPlaybackUrl(target.id, "media");
        if (!playback) throw new Error(`${target.label}: could not obtain a verified source-video URL.`);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 45000);
        let response: Response;
        try {
          response = await fetch(playback, { cache: "no-store", signal: controller.signal });
        } finally {
          window.clearTimeout(timeout);
        }
        if (!response.ok) throw new Error(`${target.label}: source video returned HTTP ${response.status}.`);
        const length = Number(response.headers.get("content-length") || 0);
        if (length > 80 * 1024 * 1024) throw new Error(`${target.label}: source is larger than the 80 MB one-time repair limit; original remains untouched.`);
        const videoBlob = await response.blob();
        if (!videoBlob.size || videoBlob.size > 80 * 1024 * 1024) throw new Error(`${target.label}: source video size is invalid or exceeds 80 MB.`);
        const videoFile = new File([videoBlob], `${target.id}.mp4`, { type: "video/mp4" });

        setTargets((current) => current.map((item) => item.id === target.id
          ? { ...item, detail: "Generating a real frame from the original video…" }
          : item));
        const poster = await createMediaPoster(videoFile, 480);
        if (!poster) throw new Error(`${target.label}: browser could not decode a real video frame.`);
        const contentType = poster.blob.type === "image/webp" ? "image/webp" : "image/jpeg";
        const signed = await createR2MediaUploadUrl({
          data: { contentType, size: poster.blob.size, countsTowardDailyLimit: false },
        });
        let uploaded = false;
        try {
          setTargets((current) => current.map((item) => item.id === target.id
            ? { ...item, detail: "Uploading and verifying the new poster in R2…" }
            : item));
          await uploadFileWithProgress(signed.uploadUrl, poster.blob, signed.uploadHeaders, () => undefined);
          const verified = await verifyR2MediaUpload({
            data: { key: signed.key, contentType, size: poster.blob.size, countsTowardDailyLimit: false },
          });
          if (!verified.verified || verified.key !== signed.key) throw new Error("R2 did not verify the new poster object.");
          uploaded = true;

          const { data: updated, error: updateError } = await (supabase as any)
            .from("user_media_posts")
            .update({
              thumbnail_storage_provider: "r2",
              thumbnail_storage_key: verified.key,
              thumbnail_url: null,
              dominant_color: poster.dominantColor,
            })
            .eq("id", target.id)
            .eq("user_id", userId)
            .is("thumbnail_storage_key", null)
            .is("thumbnail_url", null)
            .select("id")
            .maybeSingle();
          if (updateError || !updated) {
            throw new Error("Poster was uploaded but the post row changed before it could be safely backfilled.");
          }
        } catch (error) {
          if (uploaded) await cleanupR2MediaObjects({ data: { keys: [signed.key] } }).catch(() => undefined);
          else await cleanupR2MediaObjects({ data: { keys: [signed.key] } }).catch(() => undefined);
          throw error;
        }

        setTargets((current) => current.map((item) => item.id === target.id
          ? { ...item, state: "done", detail: "Real video-frame poster uploaded, R2-verified, and database reference saved." }
          : item));
      }
      setMessage("Repair finished. Each saved poster was generated from its original MP4 and verified in R2 before the database was updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Poster repair failed. Original videos were not changed.");
      if (userId) await refreshTargets(userId);
    } finally {
      setRepairing(false);
    }
  };

  const readyCount = targets.filter((target) => target.state === "ready").length;
  const doneCount = targets.filter((target) => target.state === "done").length;

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl bg-[#070812] px-4 py-8 text-white">
      <section className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 shadow-2xl shadow-black/30 sm:p-7">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200"><ShieldCheck className="h-5 w-5" /></div>
          <div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-200/70">NEXORA maintenance</p><h1 className="text-xl font-extrabold">Repair missing video posters</h1></div>
        </div>
        <p className="text-sm leading-6 text-white/65">This private, account-checked repair creates thumbnails from actual frames in the two original MP4s. It never re-encodes, replaces, or deletes the videos.</p>
        <div className="my-5 space-y-3">
          {targets.map((target) => (
            <article key={target.id} className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex items-center gap-2">
                {target.state === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  : target.state === "error" ? <CircleAlert className="h-4 w-4 text-amber-300" />
                  : target.state === "repairing" || target.state === "checking" ? <LoaderCircle className="h-4 w-4 animate-spin text-cyan-200" />
                  : <Wifi className="h-4 w-4 text-white/45" />}
                <h2 className="text-sm font-bold">{target.label}</h2>
                <span className="ml-auto text-[10px] uppercase tracking-wider text-white/45">{target.state}</span>
              </div>
              <p className="mt-2 text-xs leading-5 text-white/55">{target.detail}</p>
            </article>
          ))}
        </div>
        {!userId && !loading && <p className="mb-4 rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-xs text-amber-100">Sign in with the account that created these posts before running the repair.</p>}
        {message && <p role="status" className="mb-4 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.06] p-3 text-xs leading-5 text-cyan-100">{message}</p>}
        <button
          type="button"
          onClick={() => void repair()}
          disabled={loading || repairing || !userId || readyCount === 0}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-300 to-blue-400 px-4 py-3.5 text-sm font-extrabold text-slate-950 transition disabled:cursor-not-allowed disabled:opacity-40"
        >
          {repairing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {repairing ? "Repairing posters…" : doneCount === 2 ? "Both posters repaired" : `Generate and verify ${readyCount} missing poster${readyCount === 1 ? "" : "s"}`}
        </button>
        <p className="mt-3 text-center text-[10px] leading-5 text-white/35">For this one-time video download, use Wi-Fi with Data Saver off. The repair is disabled on cellular and constrained connections.</p>
      </section>
    </main>
  );
}
