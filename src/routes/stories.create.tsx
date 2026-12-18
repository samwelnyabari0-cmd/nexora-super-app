import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { createDefaultStoryEditorState, type StoryEditorState } from "@/lib/story-editor";
import { StoryMusicPicker } from "@/components/nexora/story-editor/StoryMusicPicker";
import { StoryStickerComposer } from "@/components/nexora/story-editor/StoryStickerComposer";
import { StoryAudienceManager } from "@/components/nexora/story-editor/StoryAudienceManager";
import { StoryQuickStickers } from "@/components/nexora/story-editor/StoryQuickStickers";
import { createStoryInteractiveSticker } from "@/lib/story-interactions";
import { deleteStoryDraft, listStoryDrafts, restoreStoryDraft, saveStoryDraft, type StoryDraftSummary } from "@/lib/story-drafts";
import { ArrowLeft, ImagePlus, SlidersHorizontal, Sparkles, Type, Smile, BarChart3, Music2, ShieldCheck, X, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";


async function createTextStoryCard(text: string, channelName?: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not create the Story card.");

  const gradient = context.createLinearGradient(0, 0, 1080, 1920);
  gradient.addColorStop(0, "#24104f");
  gradient.addColorStop(0.48, "#7138bd");
  gradient.addColorStop(1, "#e34f91");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.globalAlpha = 0.12;
  context.fillStyle = "#ffffff";
  context.beginPath(); context.arc(930, 260, 260, 0, Math.PI * 2); context.fill();
  context.beginPath(); context.arc(120, 1580, 330, 0, Math.PI * 2); context.fill();
  context.globalAlpha = 1;

  const margin = 112;
  context.textAlign = "left";
  context.fillStyle = "rgba(255,255,255,.78)";
  context.font = "600 30px system-ui, sans-serif";
  context.fillText(channelName ? channelName.toUpperCase().slice(0, 38) : "NEXORA UPDATE", margin, 520);

  const fontSize = text.length > 330 ? 42 : text.length > 190 ? 50 : 60;
  context.font = `600 ${fontSize}px system-ui, sans-serif`;
  context.fillStyle = "#ffffff";
  context.textBaseline = "top";
  const words = text.trim().split(/\\s+/);
  const lines: string[] = [];
  let line = "";
  const maxWidth = canvas.width - margin * 2;
  for (const word of words) {
    const candidate = line ? line + " " + word : word;
    if (context.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  const lineHeight = fontSize * 1.35;
  const visibleLines = lines.slice(0, 18);
  const totalHeight = visibleLines.length * lineHeight;
  let y = Math.max(650, (canvas.height - totalHeight) / 2);
  for (const item of visibleLines) {
    context.fillText(item, margin, y, maxWidth);
    y += lineHeight;
  }
  if (lines.length > visibleLines.length) {
    context.fillText("…", margin, y, maxWidth);
  }

  context.fillStyle = "rgba(255,255,255,.78)";
  context.font = "600 26px system-ui, sans-serif";
  context.fillText("NEXORA  •  SHARE WHAT MATTERS", margin, 1740);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not render the text Story card.")), "image/png");
  });
  return new File([blob], "nexora-text-story.png", { type: "image/png", lastModified: Date.now() });
}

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
  const [channelShareName, setChannelShareName] = useState("");
  const [channelShareMessageId, setChannelShareMessageId] = useState("");
  const [preview, setPreview] = useState("");
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<StoryDraftSummary[]>([]);
  const [draftSaving, setDraftSaving] = useState(false);
  const draftRef = useRef<{ id: string | null; mediaPath: string | null }>({ id: null, mediaPath: null });
  const draftSaveInFlightRef = useRef(false);
  const publishingRef = useRef(false);
  const latestDraftSnapshotRef = useRef("");
  const lastSavedDraftSnapshotRef = useRef("");
  const [autosaveRevision, setAutosaveRevision] = useState(0);
  const [editor, setEditor] = useState<StoryEditorState>(createDefaultStoryEditorState);
  const [overlayText, setOverlayText] = useState("");
  const [overlayFont, setOverlayFont] = useState<NonNullable<StoryEditorState["overlays"][number]["font"]>>("strong");
  const [overlayColor, setOverlayColor] = useState("#ffffff");
  const [overlayBackground, setOverlayBackground] = useState("rgba(0,0,0,.4)");
  const [draggingOverlayId, setDraggingOverlayId] = useState<string | null>(null);
  const previewFilter = `brightness(${100 + editor.adjustments.brightness}%) contrast(${100 + editor.adjustments.contrast}%) saturate(${100 + editor.adjustments.saturation}%) sepia(${Math.max(0, editor.adjustments.warmth) / 100})`;
  const presetFilters: Record<StoryEditorState["filter"], string> = { original: "none", warm: "sepia(.28) saturate(1.15)", cool: "hue-rotate(12deg) saturate(.9)", mono: "grayscale(1)", vivid: "saturate(1.45) contrast(1.08)", fade: "contrast(.88) brightness(1.08) saturate(.8)" };
  const updateHiddenUserIds = useCallback((ids: string[]) => setEditor((current) => ({ ...current, hiddenUserIds: ids })), []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const channelUpdate = params.get("channelUpdate");
    if (!channelUpdate) return;
    const channelName = params.get("channelName") || "Broadcast Channel";
    setChannelShareName(channelName);
    setChannelShareMessageId(params.get("messageId") || "");
    const trimmedUpdate = channelUpdate.trim();
    const storyCaption = trimmedUpdate.length > 500 ? trimmedUpdate.slice(0, 497) + "…" : trimmedUpdate;
    setCaption(storyCaption);
    if (trimmedUpdate.length > 500) {
      toast.info("The channel update was shortened to fit the 500-character Story caption limit.");
    }
    let cancelled = false;
    void createTextStoryCard(storyCaption, channelName).then((generatedFile) => {
      if (cancelled) return;
      setFile(generatedFile);
      setPreview(URL.createObjectURL(generatedFile));
      toast.success("A text-only Story card is ready. Edit it or add your own media.");
    }).catch((error) => {
      if (!cancelled) toast.error(error instanceof Error ? error.message : "Could not create the text Story card.");
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    void listStoryDrafts(user.id).then(setDrafts).catch((error) => {
      console.warn("Story drafts could not be loaded:", error);
    });
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !file || publishingRef.current) return;
    const snapshot = JSON.stringify({
      fileName: file.name,
      fileSize: file.size,
      lastModified: file.lastModified,
      caption,
      editor,
    });
    latestDraftSnapshotRef.current = snapshot;
    const timer = window.setTimeout(async () => {
      if (publishingRef.current || draftSaveInFlightRef.current) return;
      draftSaveInFlightRef.current = true;
      let savedSuccessfully = false;
      setDraftSaving(true);
      try {
        const saved = await saveStoryDraft({
          userId: user.id,
          draftId: draftRef.current.id,
          mediaPath: draftRef.current.mediaPath,
          file,
          caption,
          editorState: editor,
        });
        draftRef.current = saved;
        lastSavedDraftSnapshotRef.current = snapshot;
        savedSuccessfully = true;
        setDrafts(await listStoryDrafts(user.id));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Story draft autosave failed.");
      } finally {
        draftSaveInFlightRef.current = false;
        setDraftSaving(false);
        if (savedSuccessfully && latestDraftSnapshotRef.current !== lastSavedDraftSnapshotRef.current) {
          setAutosaveRevision((revision) => revision + 1);
        }
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [user?.id, file, caption, editor, autosaveRevision, saving]);

  const restoreDraft = async (draft: StoryDraftSummary) => {
    if (!user?.id) return;
    try {
      const restored = await restoreStoryDraft(user.id, draft.id);
      if (preview) URL.revokeObjectURL(preview);
      draftRef.current = { id: draft.id, mediaPath: draft.media_paths[0] ?? null };
      setFile(restored.file);
      setPreview(URL.createObjectURL(restored.file));
      setCaption(draft.caption);
      setEditor({
        ...createDefaultStoryEditorState(),
        ...(draft.story_editor_state ?? {}),
        audience: draft.story_audience,
        replyPermission: draft.story_reply_permission,
      });
      toast.success("Story draft restored.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restore this Story draft.");
    }
  };

  const removeDraft = async (draft: StoryDraftSummary) => {
    if (!user?.id) return;
    try {
      await deleteStoryDraft(user.id, draft.id);
      if (draftRef.current.id === draft.id) {
        draftRef.current = { id: null, mediaPath: null };
        setFile(null);
        if (preview) URL.revokeObjectURL(preview);
        setPreview("");
        setCaption("");
        setEditor(createDefaultStoryEditorState());
      }
      setDrafts(await listStoryDrafts(user.id));
      toast.success("Story draft deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete this Story draft.");
    }
  };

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
    if (draftSaveInFlightRef.current) {
      toast.error("Wait for the current draft save to finish before changing media.");
      return;
    }
    if (draftRef.current.id && user?.id) {
      const oldDraftId = draftRef.current.id;
      void deleteStoryDraft(user.id, oldDraftId).then(() => listStoryDrafts(user.id).then(setDrafts)).catch(() => undefined);
    }
    draftRef.current = { id: null, mediaPath: null };
    lastSavedDraftSnapshotRef.current = "";
    if (preview) URL.revokeObjectURL(preview);
    setFile(next);
    setPreview(URL.createObjectURL(next));
  };

  const publish = async () => {
    if (!user?.id) { toast.error("Sign in to share a Story."); void navigate({ to: "/auth" }); return; }
    if (!file) { toast.error("Choose a photo or video first."); return; }
    publishingRef.current = true;
    setSaving(true);
    while (draftSaveInFlightRef.current) await new Promise((resolve) => window.setTimeout(resolve, 50));
    const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || (file.type.startsWith("video/") ? "mp4" : "jpg");
    const objectKey = user.id + "/stories/" + crypto.randomUUID() + "." + extension;
    let dailyReserved = false;
    let storageReserved = false;
    let uploaded = false;
    let storageCommitted = false;
    let storyInserted = false;
    let createdStoryId: string | null = null;
    try {
      const { error: dailyReserveError } = await (supabase as any).rpc("reserve_daily_media_upload", {
        p_object_key: objectKey, p_provider: "supabase",
      });
      if (dailyReserveError) throw dailyReserveError;
      dailyReserved = true;

      const { error: storageReserveError } = await (supabase as any).rpc("reserve_account_storage", {
        p_provider: "supabase", p_bucket_id: "story-media", p_object_key: objectKey, p_bytes: file.size,
      });
      if (storageReserveError) throw storageReserveError;
      storageReserved = true;

      const { error: uploadError } = await supabase.storage.from("story-media").upload(objectKey, file, {
        contentType: file.type,
        upsert: false,
        cacheControl: "86400",
      });
      if (uploadError) throw uploadError;
      uploaded = true;

      const { error: storageCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
        p_provider: "supabase", p_bucket_id: "story-media", p_object_key: objectKey, p_actual_bytes: file.size,
      });
      if (storageCommitError) throw storageCommitError;
      storageCommitted = true;

      const { error: dailyCommitError } = await (supabase as any).rpc("complete_daily_media_upload", {
        p_object_key: objectKey, p_provider: "supabase",
      });
      if (dailyCommitError) throw dailyCommitError;
      dailyReserved = false;

      const { data: storyRow, error: insertError } = await (supabase as any).from("stories").insert({
        user_id: user.id,
        media_url: "",
        media_type: file.type.startsWith("video/") ? "video" : "image",
        duration_ms: file.type.startsWith("video/") ? 60000 : 5000,
        caption: caption.trim() || null,
        editor_state: editor,
        audience: editor.audience,
        reply_permission: editor.replyPermission,
        media_storage_provider: "supabase",
        media_storage_bucket: "story-media",
        media_storage_key: objectKey,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }).select("id").single();
      if (insertError || !storyRow?.id) {
        await supabase.storage.from("story-media").remove([objectKey]);
        await (supabase as any).rpc("release_account_storage_object", {
          p_provider: "supabase", p_bucket_id: "story-media", p_object_key: objectKey,
        });
        storageCommitted = false;
        throw insertError ?? new Error("Your Story could not be saved.");
      }
      storyInserted = true;
      createdStoryId = storyRow.id;
      for (const sticker of editor.interactiveStickers) {
        await createStoryInteractiveSticker(storyRow.id, sticker);
      }
      if (draftRef.current.id) {
        await deleteStoryDraft(user.id, draftRef.current.id).catch((error) => console.warn("Published Story draft cleanup failed:", error));
        draftRef.current = { id: null, mediaPath: null };
      }
      setDrafts(await listStoryDrafts(user.id).catch(() => []));
      toast.success("Your Story is live for 24 hours.");
      void navigate({ to: "/" });
    } catch (error) {
      if (storyInserted && createdStoryId) {
        await (supabase as any).from("stories").delete().eq("id", createdStoryId).eq("user_id", user.id).catch(() => undefined);
      }
      if (uploaded) await supabase.storage.from("story-media").remove([objectKey]).catch(() => undefined);
      if (storageCommitted) {
        await (supabase as any).rpc("release_account_storage_object", {
          p_provider: "supabase", p_bucket_id: "story-media", p_object_key: objectKey,
        }).catch(() => undefined);
      } else if (storageReserved) {
        await (supabase as any).rpc("release_account_storage_reservation", {
          p_provider: "supabase", p_bucket_id: "story-media", p_object_key: objectKey,
        }).catch(() => undefined);
      }
      if (dailyReserved) {
        await (supabase as any).rpc("release_daily_media_upload", {
          p_object_key: objectKey, p_provider: "supabase",
        }).catch(() => undefined);
      }
      toast.error(error instanceof Error ? error.message : "Could not publish your Story.");
    } finally {
      publishingRef.current = false;
      setSaving(false);
    }
  };

  const [activeTool, setActiveTool] = useState<"filters" | "adjust" | "text" | "stickers" | "poll" | "music" | "privacy" | null>(null);
  const tools = [
    { id: "filters" as const, label: "Filters", Icon: Sparkles },
    { id: "adjust" as const, label: "Adjust", Icon: SlidersHorizontal },
    { id: "text" as const, label: "Text", Icon: Type },
    { id: "stickers" as const, label: "Stickers", Icon: Smile },
    { id: "poll" as const, label: "Poll", Icon: BarChart3 },
    { id: "music" as const, label: "Music", Icon: Music2 },
    { id: "privacy" as const, label: "Audience", Icon: ShieldCheck },
  ];
  const audienceLabel = editor.audience === "everyone" ? "Everyone" : editor.audience === "followers" ? "Followers" : "Close Friends";
  const replyLabel = editor.replyPermission === "nobody" ? "Off" : editor.replyPermission;

  return <main className="mx-auto min-h-[100dvh] max-w-xl px-3 pb-36 pt-3">
    <header className="mb-3 flex items-center gap-3">
      <Link to="/" aria-label="Back home" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border"><ArrowLeft className="h-4 w-4" /></Link>
      <div className="min-w-0 flex-1"><h1 className="text-lg font-bold">Create a Story</h1><p className="text-xs text-muted-foreground">Your preview stays in view while you edit.</p></div>
      <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}><ImagePlus className="mr-1.5 h-4 w-4" />Media</Button><Button type="button" size="sm" variant="outline" onClick={() => { const text = caption.trim(); if (!text) { toast.error("Write a caption first to create a text-only Story card."); return; } void createTextStoryCard(text, channelShareName || undefined).then((generatedFile) => { if (preview) URL.revokeObjectURL(preview); setFile(generatedFile); setPreview(URL.createObjectURL(generatedFile)); toast.success("Text Story card created."); }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not create the text Story card.")); }}><Type className="mr-1.5 h-4 w-4" />Text card</Button>
    </header>
    {channelShareName && <section className="mb-2 rounded-xl border border-violet-500/25 bg-violet-500/5 px-3 py-2.5"><p className="text-xs font-semibold text-violet-400">Sharing from {channelShareName}</p><p className="mt-1 text-[11px] text-muted-foreground">The channel update is preloaded as your Story caption. Add a photo or video, edit the caption, and choose your audience before publishing.</p>{channelShareMessageId && <p className="mt-1 text-[10px] text-muted-foreground">Original channel update remains unchanged.</p>}</section>}
    {drafts.length > 0 && <details className="mb-2 rounded-xl border px-3 py-2"><summary className="cursor-pointer list-none text-xs font-semibold">Saved Story drafts ({drafts.length})</summary><div className="mt-2 max-h-24 space-y-1 overflow-y-auto">{drafts.map((draft) => <div key={draft.id} className="flex items-center gap-2 rounded-lg bg-muted/40 p-2"><button type="button" onClick={() => void restoreDraft(draft)} className="min-w-0 flex-1 truncate text-left text-xs">{draft.caption || "Untitled Story"}</button><Button type="button" size="sm" variant="ghost" onClick={() => void removeDraft(draft)}>Delete</Button></div>)}</div></details>}

    <section className="relative mx-auto grid h-[min(47dvh,520px)] min-h-[260px] w-full place-items-center overflow-hidden rounded-3xl border bg-black/95">
      {preview ? file?.type.startsWith("video/") ? <video src={preview} controls playsInline className="h-full w-full object-contain" style={{ filter: presetFilters[editor.filter] === "none" ? previewFilter : presetFilters[editor.filter] + " " + previewFilter }} /> : <img src={preview} alt="Story preview" className="h-full w-full object-contain" style={{ filter: presetFilters[editor.filter] === "none" ? previewFilter : presetFilters[editor.filter] + " " + previewFilter }} /> : <button type="button" onClick={() => fileRef.current?.click()} className="flex flex-col items-center gap-3 p-8 text-white/70"><ImagePlus className="h-12 w-12" /><span className="font-medium">Choose a photo or video</span><span className="text-xs">Photo up to 25 MB · Video up to 250 MB</span></button>}
      {editor.overlays.map((overlay) => <span key={overlay.id} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); setDraggingOverlayId(overlay.id); }} onPointerMove={(event) => { if (draggingOverlayId !== overlay.id) return; const bounds = event.currentTarget.parentElement?.getBoundingClientRect(); if (!bounds) return; setEditor((current) => ({ ...current, overlays: current.overlays.map((item) => item.id === overlay.id ? { ...item, x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) } : item) })); }} onPointerUp={() => setDraggingOverlayId(null)} onPointerCancel={() => setDraggingOverlayId(null)} className={"absolute max-w-[85%] select-none rounded-lg px-3 py-2 text-center text-xl " + (overlay.font === "classic" ? "font-serif" : overlay.font === "typewriter" ? "font-mono" : overlay.font === "modern" ? "font-sans" : "font-black")} style={{ left: (overlay.x * 100) + "%", top: (overlay.y * 100) + "%", color: overlay.color ?? "#fff", background: overlay.background ?? "rgba(0,0,0,.4)", transform: "translate(-50%, -50%) rotate(" + overlay.rotation + "deg) scale(" + overlay.scale + ")", touchAction: "none", cursor: "move" }}>{overlay.text}</span>)}
      {preview && <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2"><button type="button" onClick={() => setActiveTool("privacy")} className="max-w-[75%] truncate rounded-full bg-black/65 px-3 py-1.5 text-[10px] font-semibold text-white">{audienceLabel} · Replies: {replyLabel}</button>{editor.music && <span className="rounded-full bg-purple-600/85 px-2.5 py-1.5 text-[10px] font-semibold text-white">♫ Music added</span>}</div>}
      {preview && <button type="button" onClick={() => fileRef.current?.click()} className="absolute bottom-2 right-2 rounded-full bg-black/65 px-3 py-1.5 text-[10px] font-semibold text-white">Change media</button>}
    </section>
    <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(event) => { chooseFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />

    <nav aria-label="Story editing tools" className="mt-2 grid grid-cols-7 gap-1 rounded-2xl border bg-card/95 p-1.5">
      {tools.map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={activeTool === id} onClick={() => setActiveTool((current) => current === id ? null : id)} className={"flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-2 " + (activeTool === id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted")}><Icon className="h-[18px] w-[18px]" /><span className="text-[9px] font-semibold leading-none">{label}</span></button>)}
    </nav>

    {activeTool && <section key={activeTool} aria-label={activeTool + " controls"} className="fixed inset-x-0 bottom-[calc(8rem+env(safe-area-inset-bottom))] z-40 mx-auto max-h-[28dvh] max-w-xl overflow-y-auto rounded-t-3xl border bg-background/98 p-4 pb-5 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-4">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold">{tools.find((tool) => tool.id === activeTool)?.label}</h2><button type="button" aria-label="Close editing panel" onClick={() => setActiveTool(null)} className="grid h-8 w-8 place-items-center rounded-full bg-muted"><X className="h-4 w-4" /></button></div>
      {activeTool === "filters" && <div className="flex gap-2 overflow-x-auto pb-1">{(["original", "warm", "cool", "mono", "vivid", "fade"] as const).map((filter) => <button key={filter} type="button" onClick={() => setEditor((current) => ({ ...current, filter }))} className={"shrink-0 rounded-full border px-3 py-2 text-xs capitalize " + (editor.filter === filter ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>{filter}</button>)}</div>}
      {activeTool === "adjust" && <div className="grid grid-cols-2 gap-x-4 gap-y-3">{(["brightness", "contrast", "warmth", "saturation"] as const).map((key) => <label key={key} className="min-w-0 space-y-1 text-xs"><span className="flex justify-between capitalize text-muted-foreground"><span>{key}</span><span>{editor.adjustments[key]}</span></span><input className="w-full accent-primary" type="range" min="-100" max="100" value={editor.adjustments[key]} onChange={(event) => setEditor((current) => ({ ...current, adjustments: { ...current.adjustments, [key]: Number(event.target.value) } }))} /></label>)}</div>}
      {activeTool === "text" && <div className="space-y-2"><div className="grid grid-cols-2 gap-2"><select value={overlayFont} onChange={(event) => setOverlayFont(event.target.value as typeof overlayFont)} className="rounded-xl border bg-background p-2 text-xs"><option value="classic">Classic font</option><option value="modern">Modern font</option><option value="strong">Strong font</option><option value="typewriter">Typewriter font</option></select><select value={overlayColor} onChange={(event) => setOverlayColor(event.target.value)} className="rounded-xl border bg-background p-2 text-xs"><option value="#ffffff">White</option><option value="#111111">Black</option><option value="#ffe66d">Yellow</option><option value="#ff8fab">Pink</option><option value="#7bdff2">Cyan</option></select></div><select value={overlayBackground} onChange={(event) => setOverlayBackground(event.target.value)} className="w-full rounded-xl border bg-background p-2 text-xs"><option value="rgba(0,0,0,.4)">Dark background</option><option value="rgba(255,255,255,.85)">Light background</option><option value="rgba(124,58,237,.8)">Purple background</option><option value="transparent">No background</option></select><div className="flex gap-2"><input value={overlayText} onChange={(event) => setOverlayText(event.target.value)} maxLength={120} placeholder="Add text to your Story..." className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-sm" /><Button type="button" variant="secondary" disabled={!overlayText.trim() || editor.overlays.length >= 30} onClick={() => { const text = overlayText.trim(); setEditor((current) => ({ ...current, overlays: [...current.overlays, { id: crypto.randomUUID(), type: "text", text, x: .5, y: .5, scale: 1, rotation: 0, font: overlayFont, color: overlayColor, background: overlayBackground }] })); setOverlayText(""); }}>Add</Button></div>{editor.overlays.map((overlay) => <div key={overlay.id} className="flex items-center gap-1 rounded-lg bg-muted/50 p-1.5"><span className="min-w-0 flex-1 truncate text-xs">{overlay.text}</span><button type="button" aria-label="Smaller text" onClick={() => setEditor((current) => ({ ...current, overlays: current.overlays.map((item) => item.id === overlay.id ? { ...item, scale: Math.max(.5, item.scale - .1) } : item) }))}>A−</button><button type="button" aria-label="Larger text" onClick={() => setEditor((current) => ({ ...current, overlays: current.overlays.map((item) => item.id === overlay.id ? { ...item, scale: Math.min(4, item.scale + .1) } : item) }))}>A+</button><button type="button" aria-label="Rotate text" onClick={() => setEditor((current) => ({ ...current, overlays: current.overlays.map((item) => item.id === overlay.id ? { ...item, rotation: ((item.rotation + 15 + 180) % 360) - 180 } : item) }))}>↻</button><button type="button" aria-label="Remove text" onClick={() => setEditor((current) => ({ ...current, overlays: current.overlays.filter((item) => item.id !== overlay.id) }))}>×</button></div>)}</div>}
      {activeTool === "stickers" && <StoryQuickStickers onAdd={(overlay) => setEditor((current) => { if (current.overlays.length >= 30) { toast.error("A Story can contain at most 30 overlays."); return current; } return { ...current, overlays: [...current.overlays, overlay] }; })} />}
      {activeTool === "poll" && <StoryStickerComposer stickers={editor.interactiveStickers} onChange={(interactiveStickers) => setEditor((current) => ({ ...current, interactiveStickers }))} />}
      {activeTool === "music" && <div className="space-y-3">{user?.id && <StoryMusicPicker userId={user.id} selectedTrackId={editor.music?.trackId ?? null} onSelect={(music) => setEditor((current) => ({ ...current, music }))} />}{editor.music && <><label className="flex items-center gap-3 text-xs">Start {Math.round(editor.music.startMs / 1000)}s<input type="range" min="0" max="240" step="1" value={Math.round(editor.music.startMs / 1000)} onChange={(event) => setEditor((current) => ({ ...current, music: current.music ? { ...current.music, startMs: Number(event.target.value) * 1000 } : null }))} className="min-w-0 flex-1" /></label><label className="flex items-center gap-3 text-xs">Clip {Math.round(editor.music.durationMs / 1000)}s<input type="range" min="5" max="60" step="1" value={Math.round(editor.music.durationMs / 1000)} onChange={(event) => setEditor((current) => ({ ...current, music: current.music ? { ...current.music, durationMs: Number(event.target.value) * 1000 } : null }))} className="min-w-0 flex-1" /></label><label className="flex items-center gap-3 text-xs">Music volume<input type="range" min="0" max="1" step="0.05" value={editor.music.volume} onChange={(event) => setEditor((current) => ({ ...current, music: current.music ? { ...current.music, volume: Number(event.target.value) } : null }))} className="min-w-0 flex-1" /></label></>}{file?.type.startsWith("video/") && <label className="flex items-center gap-3 text-xs">Original audio<input type="range" min="0" max="1" step="0.05" value={editor.originalAudioVolume} onChange={(event) => setEditor((current) => ({ ...current, originalAudioVolume: Number(event.target.value) }))} className="min-w-0 flex-1" /></label>}</div>}
      {activeTool === "privacy" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs">Who can see?<select value={editor.audience} onChange={(event) => setEditor((current) => ({ ...current, audience: event.target.value as StoryEditorState["audience"] }))} className="w-full rounded-xl border bg-background p-2 text-sm"><option value="everyone">Everyone</option><option value="followers">Followers</option><option value="close_friends">Close Friends</option></select></label><label className="space-y-1 text-xs">Who can reply?<select value={editor.replyPermission} onChange={(event) => setEditor((current) => ({ ...current, replyPermission: event.target.value as StoryEditorState["replyPermission"] }))} className="w-full rounded-xl border bg-background p-2 text-sm"><option value="everyone">Everyone</option><option value="followers">Followers</option><option value="nobody">Nobody</option></select></label></div>{user?.id && <StoryAudienceManager userId={user.id} hiddenUserIds={editor.hiddenUserIds} onHiddenUserIdsChange={updateHiddenUserIds} />}</div>}
    </section>}

    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground"><button type="button" onClick={() => setActiveTool("privacy")} className="rounded-full border px-3 py-1.5 font-medium">{audienceLabel} · Replies: {replyLabel}</button><button type="button" onClick={() => setActiveTool("privacy")} className="rounded-full border px-3 py-1.5 font-medium">Close Friends & hidden accounts</button><span>{draftSaving ? "Saving draft…" : draftRef.current.id ? "Draft saved" : "Auto-save on"}</span></div>
    <footer className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl items-center gap-2 border-t bg-background/95 px-3 py-2.5 shadow-[0_-8px_24px_rgba(0,0,0,.12)] backdrop-blur"><textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={500} rows={1} placeholder="Add a caption..." className="max-h-20 min-h-10 min-w-0 flex-1 resize-none rounded-full border bg-muted/50 px-4 py-2.5 text-sm outline-none focus:border-primary" /><Button className="h-10 shrink-0 rounded-full px-4" disabled={!file || saving || draftSaving} onClick={() => void publish()}>{saving ? "Sharing…" : <><Send className="mr-1.5 h-4 w-4" />Share to Story</>}</Button></footer>
  </main>;
}
