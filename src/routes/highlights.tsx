import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Heart, ImagePlus, Pencil, Sparkles, Trash2, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NexoraConfirmDialog } from "@/components/nexora/NexoraConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { resolvePostMediaAsset, firstPostMediaValue } from "@/lib/post-media-resolver";
import { uploadAccountStorageFile, deleteAccountStorageFile } from "@/lib/account-storage-upload";

type SourcePost = {
  id: string; caption: string | null; media_url: string | null; media_type: string | null;
  thumbnail_url: string | null; media_storage_provider: "supabase" | "r2" | null;
  media_storage_key: string | null; thumbnail_storage_provider: "supabase" | "r2" | null;
  thumbnail_storage_key: string | null; content_type: string; created_at: string;
  is_archived: boolean | null; preview?: string;
};
type SourceStory = { id: string; caption: string | null; media_url: string; media_type: "image" | "video"; media_storage_provider: "supabase" | "r2" | null; media_storage_key: string | null; created_at: string };
type DirectMedia = { file: File; preview: string; mediaType: "image" | "video" };
type Highlight = { id: string; title: string; cover_url: string | null; cover_icon: string | null; cover_post_id: string | null; cover_preview?: string; created_at: string };

export const Route = createFileRoute("/highlights")({
  head: () => ({ meta: [{ title: "Profile Highlights — NEXORA" }] }),
  component: HighlightsPage,
});

function HighlightsPage() {
  const { user } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [posts, setPosts] = useState<SourcePost[]>([]);
  const [stories, setStories] = useState<SourceStory[]>([]);
  const [selectedStories, setSelectedStories] = useState<string[]>([]);
  const [directMedia, setDirectMedia] = useState<DirectMedia[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [coverId, setCoverId] = useState("");
  const [coverIcon, setCoverIcon] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [pendingHighlightDelete, setPendingHighlightDelete] = useState<Highlight | null>(null);

  const refresh = async () => {
    if (!user?.id) { setLoading(false); return; }
    setLoading(true);
    const [postResult, storyResult, highlightResult] = await Promise.all([
      (supabase as any).from("user_media_posts")
        .select("id,caption,media_url,media_type,thumbnail_url,media_storage_provider,media_storage_key,thumbnail_storage_provider,thumbnail_storage_key,content_type,created_at,is_archived")
        .eq("user_id", user.id).in("content_type", ["post", "reel", "video", "collab"])
        .order("created_at", { ascending: false }).limit(120),
      (supabase as any).from("stories")
        .select("id,caption,media_url,media_type,media_storage_provider,media_storage_key,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(120),
      (supabase as any).from("profile_highlights")
        .select("id,title,cover_url,cover_icon,cover_post_id,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }),
    ]);
    if (postResult.error) toast.error("Your posts could not be loaded: " + postResult.error.message);
    if (storyResult.error) toast.error("Your Story archive could not be loaded: " + storyResult.error.message);
    if (highlightResult.error) toast.error("Highlights could not be loaded: " + highlightResult.error.message);
    const sourceRows = (postResult.data ?? []) as SourcePost[];
    const hydrated = await Promise.all(sourceRows.map(async (post) => {
      const asset = post.thumbnail_url ? "thumbnail" as const : "media" as const;
      const preview = await resolvePostMediaAsset({ postId: post.id, asset, value: asset === "thumbnail" ? post.thumbnail_url : firstPostMediaValue(post.media_url), storageKey: asset === "thumbnail" ? post.thumbnail_storage_key : post.media_storage_key, provider: asset === "thumbnail" ? post.thumbnail_storage_provider : post.media_storage_provider });
      return { ...post, preview };
    }));
    setPosts(hydrated.filter((post) => Boolean(post.preview)));
    setStories((storyResult.data ?? []) as SourceStory[]);
    setHighlights(((highlightResult.data ?? []) as Highlight[]).map((item) => ({ ...item, cover_preview: hydrated.find((post) => post.id === item.cover_post_id)?.preview })));
    setLoading(false);
  };

  useEffect(() => { void refresh(); }, [user?.id]);

  const chosen = useMemo(() => posts.filter((post) => selected.includes(post.id)), [posts, selected]);
  const chosenStories = useMemo(() => stories.filter((story) => selectedStories.includes(story.id)), [stories, selectedStories]);
  const cover = chosen.find((post) => post.id === coverId) ?? chosen[0];
  const coverStory = chosenStories.find((story) => story.id === coverId);
  const directCover = directMedia.find((item) => item.file.name === coverId) ?? directMedia[0];

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const accepted: DirectMedia[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) { toast.error(file.name + ": choose an image or video."); continue; }
      const max = file.type.startsWith("video/") ? 250 * 1024 * 1024 : 25 * 1024 * 1024;
      if (file.size > max) { toast.error(file.name + (file.type.startsWith("video/") ? " exceeds 250 MB." : " exceeds 25 MB.")); continue; }
      accepted.push({ file, preview: URL.createObjectURL(file), mediaType: file.type.startsWith("video/") ? "video" : "image" });
    }
    const remaining = Math.max(0, 20 - directMedia.length);
    accepted.slice(remaining).forEach((item) => URL.revokeObjectURL(item.preview));
    if (accepted.length > remaining) toast.error("A Highlight can contain up to 20 uploaded files.");
    setDirectMedia((current) => [...current, ...accepted.slice(0, remaining)]);
  };

  const save = async () => {
    if (!user?.id) { toast.error("Sign in to create a Highlight."); return; }
    const cleanTitle = title.trim();
    if (!cleanTitle) { toast.error("Enter a Highlight name."); return; }
    if (!chosen.length && !chosenStories.length && !directMedia.length) { toast.error("Select existing media or upload photos/videos."); return; }
    setSaving(true);
    const { data: highlight, error } = await (supabase as any).from("profile_highlights")
      .insert({ user_id: user.id, title: cleanTitle, cover_url: coverIcon ? null : coverStory?.media_url ?? cover?.preview ?? null, cover_icon: coverIcon || null, cover_post_id: coverIcon || coverStory || directCover ? null : cover?.id ?? null })
      .select("id").single();
    if (error || !highlight) { toast.error(error?.message ?? "Could not create Highlight."); setSaving(false); return; }

    const rows: Record<string, unknown>[] = chosen.map((post, index) => ({
      highlight_id: highlight.id, post_id: post.id, media_url: firstPostMediaValue(post.media_url) ?? post.preview!,
      media_type: post.media_type?.startsWith("video/") || post.content_type === "reel" || post.content_type === "video" ? "video" : "image",
      thumbnail_url: post.thumbnail_url, media_storage_provider: post.media_storage_provider, media_storage_key: post.media_storage_key,
      thumbnail_storage_provider: post.thumbnail_storage_provider, thumbnail_storage_key: post.thumbnail_storage_key, caption: post.caption, sort_order: index,
    }));
    const storyRows = chosenStories.map((story, index) => ({
      highlight_id: highlight.id, post_id: null, media_url: story.media_url || "", media_type: story.media_type,
      media_storage_provider: story.media_storage_provider, media_storage_key: story.media_storage_key, caption: story.caption, sort_order: chosen.length + index,
    }));
    const uploadedKeys: string[] = [];
    try {
      for (const [index, item] of directMedia.entries()) {
        const extension = item.file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || (item.mediaType === "video" ? "mp4" : "jpg");
        const key = user.id + "/highlights/" + highlight.id + "/" + crypto.randomUUID() + "." + extension;
        await uploadAccountStorageFile("story-media", key, item.file, { contentType: item.file.type, cacheControl: "86400" });
        uploadedKeys.push(key);
        rows.push({ highlight_id: highlight.id, post_id: null, media_url: "", media_type: item.mediaType, media_storage_provider: "supabase", media_storage_key: key, caption: null, sort_order: chosen.length + chosenStories.length + index });
      }
      const { error: itemError } = await (supabase as any).from("highlight_items").insert([...rows, ...storyRows]);
      if (itemError) throw itemError;
      toast.success("Highlight added to your profile.");
      setTitle(""); setSelected([]); setSelectedStories([]); setCoverId(""); setCoverIcon("");
      directMedia.forEach((item) => URL.revokeObjectURL(item.preview));
      setDirectMedia([]);
      await refresh();
    } catch (error) {
      await (supabase as any).from("profile_highlights").delete().eq("id", highlight.id);
      for (const key of uploadedKeys) await deleteAccountStorageFile("story-media", key).catch((cleanupError) => console.warn("Highlight upload cleanup failed:", cleanupError));
      toast.error("The Highlight was not saved: " + (error instanceof Error ? error.message : "Upload failed."));
    } finally { setSaving(false); }
  };

  const rename = async (id: string) => {
    const clean = renameValue.trim();
    if (!clean || clean.length > 40) { toast.error("Enter a name between 1 and 40 characters."); return; }
    const { error } = await (supabase as any).from("profile_highlights").update({ title: clean }).eq("id", id).eq("user_id", user?.id);
    if (error) { toast.error("Could not rename Highlight: " + error.message); return; }
    setRenamingId(null); await refresh(); toast.success("Highlight renamed.");
  };
  const remove = (item: Highlight) => setPendingHighlightDelete(item);
  const performRemove = async (item: Highlight) => {
    const { data: mediaRows, error: mediaError } = await (supabase as any).from("highlight_items")
      .select("post_id,story_id,media_storage_provider,media_storage_key").eq("highlight_id", item.id);
    if (mediaError) { toast.error("Could not inspect Highlight media: " + mediaError.message); return; }
    const { error } = await (supabase as any).from("profile_highlights").delete().eq("id", item.id).eq("user_id", user?.id);
    if (error) { toast.error("Could not delete Highlight: " + error.message); return; }
    let cleanupFailed = false;
    for (const media of mediaRows ?? []) {
      if (!media.post_id && !media.story_id && media.media_storage_provider === "supabase" && media.media_storage_key) {
        try { await deleteAccountStorageFile("story-media", media.media_storage_key); }
        catch (cleanupError) { cleanupFailed = true; console.warn("Uploaded Highlight media cleanup failed:", cleanupError); }
      }
    }
    await refresh();
    if (cleanupFailed) toast.warning("Highlight deleted. Some uploaded media could not be cleaned up from storage.");
    else toast.success("Highlight deleted.");
  };

  return (
    <main className="mx-auto min-h-[80vh] max-w-3xl space-y-5 p-4 pb-24 text-foreground">
      <NexoraConfirmDialog open={pendingHighlightDelete !== null} onOpenChange={(open) => { if (!open) setPendingHighlightDelete(null); }} title={pendingHighlightDelete ? `Delete “${pendingHighlightDelete.title}”?` : "Delete Highlight?"} description="This removes the Highlight collection from your profile. Media that is also used by posts or Stories is not deleted." onConfirm={() => { const item = pendingHighlightDelete; setPendingHighlightDelete(null); if (item) void performRemove(item); }} />
      <header className="flex items-center gap-3">
        <Link to="/profile" className="grid h-9 w-9 place-items-center rounded-full border" aria-label="Back to profile"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-lg font-bold">Profile Highlights</h1><p className="text-xs text-muted-foreground">Save lasting collections on your profile. Add published media, archived Stories, or upload directly.</p></div>
      </header>

      <section className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="flex items-center gap-2"><div className="grid h-9 w-9 place-items-center rounded-xl bg-pink-500/15 text-pink-400"><Heart className="h-5 w-5" /></div><div><h2 className="font-semibold">Create a Highlight</h2><p className="text-xs text-muted-foreground">Choose existing media or upload directly from your phone.</p></div></div>
        <div className="flex items-center gap-4">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-pink-500/70 bg-muted">
            {coverIcon ? <span className="text-3xl">{coverIcon}</span> : directCover ? (directCover.mediaType === "video" ? <video src={directCover.preview} muted playsInline className="h-full w-full object-cover" /> : <img src={directCover.preview} alt="Highlight cover preview" className="h-full w-full object-cover" />) : coverStory?.media_url ? <img src={coverStory.media_url} alt="Highlight cover preview" className="h-full w-full object-cover" /> : cover?.preview ? <img src={cover.preview} alt="Highlight cover preview" className="h-full w-full object-cover" /> : <Sparkles className="h-7 w-7 text-muted-foreground" />}
          </div>
          <div className="min-w-0 flex-1"><label className="mb-1 block text-xs font-medium text-muted-foreground" htmlFor="highlight-title">Highlight name</label><input id="highlight-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={40} placeholder="Matchday, Clips, Squad..." className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" /><p className="mt-1 text-right text-[10px] text-muted-foreground">{title.length}/40</p></div>
        </div>

        <div className="space-y-2 rounded-xl border border-dashed p-3">
          <div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold">Upload directly</p><p className="text-[11px] text-muted-foreground">Images up to 25 MB · videos up to 250 MB · up to 20 files</p></div><Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}><ImagePlus className="mr-1.5 h-4 w-4" />Add media</Button></div>
          <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
          {directMedia.length > 0 && <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{directMedia.map((item) => <div key={item.preview} className="relative aspect-[3/4] overflow-hidden rounded-xl bg-muted">{item.mediaType === "video" ? <video src={item.preview} muted playsInline className="h-full w-full object-cover" /> : <img src={item.preview} alt={item.file.name} className="h-full w-full object-cover" />}<button type="button" onClick={() => { URL.revokeObjectURL(item.preview); setDirectMedia((current) => current.filter((entry) => entry !== item)); }} className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white" aria-label={"Remove " + item.file.name}><X className="h-4 w-4" /></button>{item.mediaType === "video" && <Video className="absolute bottom-1 right-1 h-4 w-4 text-white drop-shadow" />}</div>)}</div>}
        </div>

        <div><p className="mb-2 text-xs font-semibold text-muted-foreground">Choose cover icon</p><div className="flex flex-wrap gap-2">{["⭐","❤️","🎮","⚽","🎬","🎵","🏆","✨"].map((icon) => <button key={icon} type="button" onClick={() => { setCoverIcon(icon); setCoverId(""); }} aria-label={"Use " + icon + " as cover"} aria-pressed={coverIcon === icon} className={"grid h-10 w-10 place-items-center rounded-full border text-xl " + (coverIcon === icon ? "border-pink-500 bg-pink-500/15" : "border-border bg-background")}>{icon}</button>)}</div></div>

        <div className="space-y-2"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Published posts and archived Stories</h3><span className="text-xs text-muted-foreground">{selected.length + selectedStories.length + directMedia.length} selected</span></div>
          {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading your media…</p> : posts.length || stories.length ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {stories.map((story) => { const active = selectedStories.includes(story.id); return <button key={"story-" + story.id} type="button" onClick={() => { setSelectedStories((old) => active ? old.filter((id) => id !== story.id) : [...old, story.id]); if (!active && !coverId && !coverIcon) setCoverId(story.id); }} aria-pressed={active} className={"relative aspect-[3/4] overflow-hidden rounded-xl border bg-muted " + (active ? "border-pink-500 ring-2 ring-pink-500/40" : "border-border")}>{story.media_type === "video" ? <video src={story.media_url} muted playsInline className="h-full w-full object-cover" /> : <img src={story.media_url} alt={story.caption ?? "Archived Story"} loading="lazy" className="h-full w-full object-cover" />}<span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">Story archive</span>{story.media_type === "video" && <Video className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />}<span className={"absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border " + (active ? "border-pink-400 bg-pink-600 text-white" : "border-white bg-black/40 text-transparent")}><Check className="h-4 w-4" /></span></button>; })}
            {posts.map((post) => { const active = selected.includes(post.id); return <button key={post.id} type="button" onClick={() => { setSelected((old) => active ? old.filter((id) => id !== post.id) : [...old, post.id]); if (!active && !coverId && !coverIcon) setCoverId(post.id); }} aria-pressed={active} className={"relative aspect-[3/4] overflow-hidden rounded-xl border bg-muted " + (active ? "border-pink-500 ring-2 ring-pink-500/40" : "border-border")}><img src={post.preview} alt={post.caption ?? "Your post"} loading="lazy" className="h-full w-full object-cover" />{post.is_archived && <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">Archived</span>}{(post.media_type?.startsWith("video/") || post.content_type === "reel" || post.content_type === "video") && <Video className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />}<span className={"absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border " + (active ? "border-pink-400 bg-pink-600 text-white" : "border-white bg-black/40 text-transparent")}><Check className="h-4 w-4" /></span></button>; })}
          </div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No published media or archived Stories yet. You can still upload directly above.</p>}
        </div>
        <div className="flex justify-end"><Button onClick={() => void save()} disabled={saving || !title.trim() || (!chosen.length && !chosenStories.length && !directMedia.length)}>{saving ? "Saving…" : "Add to profile"}</Button></div>
      </section>

      <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Your Highlights</h2><span className="text-xs text-muted-foreground">{highlights.length} collections</span></div>
        {highlights.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{highlights.map((item) => <article key={item.id} className="overflow-hidden rounded-2xl border bg-card"><div className="grid aspect-[4/3] place-items-center bg-muted">{item.cover_icon ? <span className="text-5xl">{item.cover_icon}</span> : item.cover_preview ? <img src={item.cover_preview} alt="" className="h-full w-full object-cover" /> : item.cover_url ? <img src={item.cover_url} alt="" className="h-full w-full object-cover" /> : <Heart className="h-7 w-7" />}</div><div className="space-y-2 p-3">{renamingId === item.id ? <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={40} className="w-full rounded-lg border bg-background px-2 py-1 text-sm" aria-label="New Highlight name" /> : <p className="truncate text-sm font-semibold">{item.title}</p>}<p className="text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleDateString()}</p><div className="flex gap-2">{renamingId === item.id ? <><Button size="sm" className="h-8 flex-1" onClick={() => void rename(item.id)}>Save</Button><Button size="sm" variant="outline" className="h-8" onClick={() => setRenamingId(null)}>Cancel</Button></> : <><Button size="sm" variant="outline" className="h-8 flex-1" onClick={() => { setRenamingId(item.id); setRenameValue(item.title); }}><Pencil className="mr-1 h-3 w-3" />Rename</Button><Button size="sm" variant="ghost" className="h-8 text-destructive" onClick={() => void remove(item)} aria-label={"Delete " + item.title}><Trash2 className="h-3.5 w-3.5" /></Button></>}</div></div></article>)}</div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Your Highlights will appear here and on your profile.</p>}
      </section>
    </main>
  );
}
