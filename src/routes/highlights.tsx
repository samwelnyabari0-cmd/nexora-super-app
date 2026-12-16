import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Heart, Sparkles, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { resolvePostMediaAsset, firstPostMediaValue } from "@/lib/post-media-resolver";

type SourcePost = {
  id: string; caption: string | null; media_url: string | null; media_type: string | null;
  thumbnail_url: string | null; media_storage_provider: "supabase" | "r2" | null;
  media_storage_key: string | null; thumbnail_storage_provider: "supabase" | "r2" | null;
  thumbnail_storage_key: string | null; content_type: string; created_at: string;
  is_archived: boolean | null; preview?: string;
};
type SourceStory = { id: string; caption: string | null; media_url: string; media_type: "image" | "video"; media_storage_provider: "supabase" | "r2" | null; media_storage_key: string | null; created_at: string };
type Highlight = { id: string; title: string; cover_url: string | null; cover_icon: string | null; cover_post_id: string | null; cover_preview?: string; created_at: string };

export const Route = createFileRoute("/highlights")({
  head: () => ({ meta: [{ title: "Profile Highlights — NEXORA" }] }),
  component: HighlightsPage,
});

function HighlightsPage() {
  const { user } = useSession();
  const [posts, setPosts] = useState<SourcePost[]>([]);\n  const [stories, setStories] = useState<SourceStory[]>([]);\n  const [selectedStories, setSelectedStories] = useState<string[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [coverId, setCoverId] = useState("");
  const [coverIcon, setCoverIcon] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    if (!user?.id) { setLoading(false); return; }
    setLoading(true);
    const [postResult, storyResult, highlightResult] = await Promise.all([
      (supabase as any).from("user_media_posts")
        .select("id,caption,media_url,media_type,thumbnail_url,media_storage_provider,media_storage_key,thumbnail_storage_provider,thumbnail_storage_key,content_type,created_at,is_archived")
        .eq("user_id", user.id)
        .in("content_type", ["post", "reel", "video", "collab"])
        .order("created_at", { ascending: false }).limit(120),
      (supabase as any).from("stories")\n        .select("id,caption,media_url,media_type,media_storage_provider,media_storage_key,created_at")\n        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(120),\n      (supabase as any).from("profile_highlights")
        .select("id,title,cover_url,cover_icon,cover_post_id,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }),
    ]);
    if (postResult.error) toast.error("Your posts could not be loaded: " + postResult.error.message);
    if (storyResult.error) toast.error("Your Story archive could not be loaded: " + storyResult.error.message);\n    if (highlightResult.error) toast.error("Highlights could not be loaded: " + highlightResult.error.message);
    const sourceRows = (postResult.data ?? []) as SourcePost[];
    const hydrated = await Promise.all(sourceRows.map(async (post) => {
      const asset = post.thumbnail_url ? "thumbnail" as const : "media" as const;
      const preview = await resolvePostMediaAsset({
        postId: post.id, asset,
        value: asset === "thumbnail" ? post.thumbnail_url : firstPostMediaValue(post.media_url),
        storageKey: asset === "thumbnail" ? post.thumbnail_storage_key : post.media_storage_key,
        provider: asset === "thumbnail" ? post.thumbnail_storage_provider : post.media_storage_provider,
      });
      return { ...post, preview };
    }));
    const availablePosts = hydrated.filter((post) => Boolean(post.preview));
    setPosts(availablePosts);\n    setStories((storyResult.data ?? []) as SourceStory[]);
    setHighlights(((highlightResult.data ?? []) as Highlight[]).map((item) => ({ ...item, cover_preview: availablePosts.find((post) => post.id === item.cover_post_id)?.preview })));
    setLoading(false);
  };

  useEffect(() => { void refresh(); }, [user?.id]);

  const chosen = useMemo(() => posts.filter((post) => selected.includes(post.id)), [posts, selected]);
  const chosenStories = useMemo(() => stories.filter((story) => selectedStories.includes(story.id)), [stories, selectedStories]);\n  const cover = chosen.find((post) => post.id === coverId) ?? chosen[0];\n  const coverStory = chosenStories.find((story) => story.id === coverId);

  const save = async () => {
    if (!user?.id) { toast.error("Sign in to create a Highlight."); return; }
    const cleanTitle = title.trim();
    if (!cleanTitle) { toast.error("Enter a Highlight name."); return; }
    if (!chosen.length && !chosenStories.length) { toast.error("Select at least one post, reel or archived Story."); return; }
    setSaving(true);
    const { data: highlight, error } = await (supabase as any).from("profile_highlights")
      .insert({ user_id: user.id, title: cleanTitle, cover_url: coverIcon ? null : coverStory?.media_url ?? cover?.preview ?? null, cover_icon: coverIcon || null, cover_post_id: coverIcon || coverStory ? null : cover?.id ?? null })
      .select("id").single();
    if (error || !highlight) {
      toast.error(error?.message ?? "Could not create Highlight.");
      setSaving(false);
      return;
    }
    const rows = chosen.map((post, index) => ({
      highlight_id: highlight.id,
      post_id: post.id,
      media_url: firstPostMediaValue(post.media_url) ?? post.preview!,
      media_type: post.media_type?.startsWith("video/") || post.content_type === "reel" || post.content_type === "video" ? "video" : "image",
      thumbnail_url: post.thumbnail_url,
      media_storage_provider: post.media_storage_provider,
      media_storage_key: post.media_storage_key,
      thumbnail_storage_provider: post.thumbnail_storage_provider,
      thumbnail_storage_key: post.thumbnail_storage_key,
      caption: post.caption,
      sort_order: index,
    }));
    const storyRows = chosenStories.map((story, index) => ({
      highlight_id: highlight.id, story_id: story.id, post_id: null,
      media_url: story.media_url, media_type: story.media_type,
      media_storage_provider: story.media_storage_provider,
      media_storage_key: story.media_storage_key,
      caption: story.caption, sort_order: chosen.length + index,
    }));
    const { error: itemError } = await (supabase as any).from("highlight_items").insert([...rows, ...storyRows]);
    if (itemError) {
      await (supabase as any).from("profile_highlights").delete().eq("id", highlight.id);
      toast.error("The Highlight was not saved: " + itemError.message);
      setSaving(false);
      return;
    }
    toast.success("Highlight added to your profile.");
    setTitle(""); setSelected([]); setSelectedStories([]); setCoverId(""); setCoverIcon("");
    await refresh();
    setSaving(false);
  };

  return (
    <main className="mx-auto min-h-[80vh] max-w-3xl space-y-5 p-4 pb-24 text-foreground">
      <header className="flex items-center gap-3">
        <Link to="/profile" className="grid h-9 w-9 place-items-center rounded-full border" aria-label="Back to profile"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-lg font-bold">Profile Highlights</h1><p className="text-xs text-muted-foreground">Group your best posts and clips into collections on your profile.</p></div>
      </header>

      <section className="rounded-2xl border bg-card p-4">
        <div className="mb-4 flex items-center gap-2"><div className="grid h-9 w-9 place-items-center rounded-xl bg-pink-500/15 text-pink-400"><Heart className="h-5 w-5" /></div><div><h2 className="font-semibold">Create a Highlight</h2><p className="text-xs text-muted-foreground">Choose a name, cover and the content to group.</p></div></div>
        <div className="mb-4 flex items-center gap-4">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-pink-500/70 bg-muted">{coverIcon ? <span className="text-3xl" aria-label="Selected Highlight icon">{coverIcon}</span> : coverStory?.media_url ? <img src={coverStory.media_url} alt="Highlight cover preview" className="h-full w-full object-cover" /> : cover?.preview ? <img src={cover.preview} alt="Highlight cover preview" className="h-full w-full object-cover" /> : <Sparkles className="h-7 w-7 text-muted-foreground" />}</div>
          <div className="min-w-0 flex-1"><label className="mb-1 block text-xs font-medium text-muted-foreground" htmlFor="highlight-title">Highlight name</label><input id="highlight-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={40} placeholder="Matchday, Clips, Squad..." className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" /><p className="mt-1 text-right text-[10px] text-muted-foreground">{title.length}/40</p></div>
        </div>
        <div className="mb-4"><p className="mb-2 text-xs font-semibold text-muted-foreground">Choose cover image or icon</p><div className="flex flex-wrap gap-2 pb-1">{["⭐","❤️","🎮","⚽","🎬","🎵","🏆","✨"].map((icon) => <button key={icon} type="button" onClick={() => { setCoverIcon(icon); setCoverId(""); }} aria-label={"Use " + icon + " as cover"} aria-pressed={coverIcon === icon} className={"grid h-11 w-11 place-items-center rounded-full border text-xl " + (coverIcon === icon ? "border-pink-500 bg-pink-500/15" : "border-border bg-background")}>{icon}</button>)}{chosen.map((post) => <button key={post.id} type="button" onClick={() => { setCoverId(post.id); setCoverIcon(""); }} aria-label="Use selected media as cover" aria-pressed={!coverIcon && cover?.id === post.id} className={"h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 " + (!coverIcon && cover?.id === post.id ? "border-pink-500" : "border-transparent")}><img src={post.preview} alt="" className="h-full w-full object-cover" /></button>)}</div></div>
        <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Select posts, reels and Story archive</h3><span className="text-xs text-muted-foreground">{selected.length + selectedStories.length} selected</span></div>
        {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading your media…</p> : posts.length || stories.length ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {stories.map((story) => {
              const active = selectedStories.includes(story.id);
              return <button key={"story-" + story.id} type="button" onClick={() => { setSelectedStories((old) => active ? old.filter((id) => id !== story.id) : [...old, story.id]); if (!active && !coverId && !coverIcon) setCoverId(story.id); }} aria-pressed={active} className={"group relative aspect-[3/4] overflow-hidden rounded-xl border bg-muted " + (active ? "border-pink-500 ring-2 ring-pink-500/40" : "border-border")}>
                {story.media_type === "video" ? <video src={story.media_url} muted playsInline className="h-full w-full object-cover" /> : <img src={story.media_url} alt={story.caption ?? "Archived Story"} loading="lazy" className="h-full w-full object-cover" />}
                <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">Story archive</span>
                {story.media_type === "video" && <Video className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />}
                <span className={"absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border " + (active ? "border-pink-400 bg-pink-600 text-white" : "border-white bg-black/40 text-transparent")}><Check className="h-4 w-4" /></span>
              </button>;
            })}
            {posts.map((post) => {
              const active = selected.includes(post.id);
              return <button key={post.id} type="button" onClick={() => { setSelected((old) => active ? old.filter((id) => id !== post.id) : [...old, post.id]); if (!active && !coverId && !coverIcon) setCoverId(post.id); }} aria-pressed={active} className={"group relative aspect-[3/4] overflow-hidden rounded-xl border bg-muted " + (active ? "border-pink-500 ring-2 ring-pink-500/40" : "border-border")}>
                <img src={post.preview} alt={post.caption ?? "Your post"} loading="lazy" className="h-full w-full object-cover" />
                {post.is_archived && <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">Archived</span>}
                {(post.media_type?.startsWith("video/") || post.content_type === "reel" || post.content_type === "video") && <Video className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />}
                <span className={"absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border " + (active ? "border-pink-400 bg-pink-600 text-white" : "border-white bg-black/40 text-transparent")}><Check className="h-4 w-4" /></span>
              </button>;
            })}
          </div>
        ) : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No image or video posts are available yet. Publish a post or reel first.</p>}
        <div className="mt-4 flex justify-end"><Button onClick={() => void save()} disabled={saving || !title.trim() || (!chosen.length && !chosenStories.length)}>{saving ? "Saving…" : "Add to profile"}</Button></div>
      </section>

      <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Your Highlights</h2><span className="text-xs text-muted-foreground">{highlights.length} collections</span></div>
        {highlights.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{highlights.map((item) => <article key={item.id} className="overflow-hidden rounded-2xl border bg-card"><div className="grid aspect-[4/3] place-items-center bg-muted">{item.cover_icon ? <span className="text-5xl">{item.cover_icon}</span> : item.cover_preview ? <img src={item.cover_preview} alt="" className="h-full w-full object-cover" /> : item.cover_url ? <img src={item.cover_url} alt="" className="h-full w-full object-cover" /> : <Heart className="h-7 w-7" />}</div><div className="p-3"><p className="truncate text-sm font-semibold">{item.title}</p><p className="text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleDateString()}</p></div></article>)}</div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Your Highlights will appear here and on your profile.</p>}
      </section>
    </main>
  );
}
