import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Heart, Plus, Video, X, ChevronLeft, ChevronRight, Pencil, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostMediaAsset } from "@/lib/post-media-resolver";

type HighlightItem = {
  id: string; post_id: string | null; media_url: string; media_type: "image" | "video";
  thumbnail_url: string | null; media_storage_provider: "supabase" | "r2" | null;
  media_storage_key: string | null; thumbnail_storage_provider: "supabase" | "r2" | null;
  thumbnail_storage_key: string | null; caption: string | null; sort_order: number;
  preview?: string;
};
type Highlight = { id: string; title: string; cover_url: string | null; cover_icon: string | null; cover_post_id: string | null; cover_preview?: string; highlight_items: HighlightItem[] };

export function ProfileHighlightsRow({ profileId, handle, isOwner }: { profileId: string; handle: string | null; isOwner: boolean }) {
  const [items, setItems] = useState<Highlight[]>([]);
  const [active, setActive] = useState<Highlight | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    let current = true;
    void (async () => {
      const { data, error } = await (supabase as any).from("profile_highlights")
        .select("id,title,cover_url,cover_icon,cover_post_id,highlight_items(id,post_id,media_url,media_type,thumbnail_url,media_storage_provider,media_storage_key,thumbnail_storage_provider,thumbnail_storage_key,caption,sort_order)")
        .eq("user_id", profileId).order("created_at", { ascending: true });
      if (error) { console.warn("Could not load profile Highlights:", error.message); return; }
      const groups = await Promise.all(((data ?? []) as Highlight[]).map(async (highlight) => {
        const children = await Promise.all((highlight.highlight_items ?? []).sort((a,b) => a.sort_order-b.sort_order).map(async (item) => {
          if (!item.post_id && item.media_storage_provider === "supabase" && item.media_storage_key) {
            const { data: signed, error: signError } = await supabase.storage.from("story-media").createSignedUrl(item.media_storage_key, 60 * 60);
            return { ...item, preview: !signError && signed?.signedUrl ? signed.signedUrl : item.media_url || item.thumbnail_url || "" };
          }
          if (!item.post_id) return { ...item, preview: item.thumbnail_url || item.media_url };
          const asset = item.thumbnail_url ? "thumbnail" as const : "media" as const;
          const preview = await resolvePostMediaAsset({
            postId: item.post_id, asset,
            value: asset === "thumbnail" ? item.thumbnail_url : item.media_url,
            storageKey: asset === "thumbnail" ? item.thumbnail_storage_key : item.media_storage_key,
            provider: asset === "thumbnail" ? item.thumbnail_storage_provider : item.media_storage_provider,
          });
          return { ...item, preview: preview || item.thumbnail_url || item.media_url };
        }));
        return { ...highlight, cover_preview: children.find((item) => item.post_id === highlight.cover_post_id)?.preview, highlight_items: children };
      }));
      if (current) setItems(groups);
    })();
    return () => { current = false; };
  }, [profileId]);

  const currentItem = active?.highlight_items[activeIndex] ?? null;
  const open = (highlight: Highlight) => { setActive(highlight); setActiveIndex(0); };
  const close = () => setActive(null);
  const step = (direction: number) => {
    if (!active?.highlight_items.length) return;
    setActiveIndex((index) => Math.max(0, Math.min(active.highlight_items.length - 1, index + direction)));
  };

  return <>
    {(items.length > 0 || isOwner) && <section className="border-b border-violet-200/10 px-3 py-2" aria-label="Profile Highlights">
      <div className="flex gap-3 overflow-x-auto pb-0.5">
        {isOwner && <Link to="/highlights" className="flex w-14 shrink-0 flex-col items-center gap-1 text-center" aria-label="Create a Highlight"><span className="grid h-14 w-14 place-items-center rounded-full border border-dashed border-violet-200/25 bg-[#181129] text-[#a5a3be]"><Plus className="h-4 w-4" /></span><span className="w-full truncate text-center text-[10px] leading-tight text-slate-300">New</span></Link>}
        {items.map((item) => <button key={item.id} type="button" onClick={() => open(item)} className="flex w-14 shrink-0 flex-col items-center gap-1 text-center"><span className="h-14 w-14 overflow-hidden rounded-full border border-teal-300/70 bg-[#181129] p-0.5">{item.cover_icon ? <span className="grid h-full place-items-center text-base">{item.cover_icon}</span> : item.cover_preview ? <img src={item.cover_preview} alt="" className="h-full w-full rounded-full object-cover" /> : item.cover_url ? <img src={item.cover_url} alt="" className="h-full w-full rounded-full object-cover" /> : item.highlight_items[0]?.preview ? <img src={item.highlight_items[0].preview} alt="" className="h-full w-full rounded-full object-cover" /> : <Heart className="m-auto h-4 w-4" />}</span><span className="w-full truncate text-center text-[10px] leading-tight text-slate-300">{item.title}</span></button>)}
      </div>
    </section>}
    {active && currentItem && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black text-white" role="dialog" aria-modal="true" aria-label={active.title}>
      <div className="absolute inset-x-0 top-0 z-20 p-3">
        <div className="mb-3 flex gap-1">{active.highlight_items.map((item, index) => <span key={item.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"><span className={"block h-full rounded-full " + (index <= activeIndex ? "bg-white" : "bg-transparent")} /></span>)}</div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{active.title}</p><p className="text-[10px] text-white/70">{activeIndex + 1} of {active.highlight_items.length}</p></div>
          <div className="flex items-center gap-2">{isOwner && <Link to="/highlights" className="rounded-full bg-white/15 p-2" aria-label="Manage Highlights"><Pencil className="h-4 w-4" /></Link>}<button type="button" onClick={close} aria-label="Close Highlight" className="rounded-full bg-white/15 p-2"><X className="h-4 w-4" /></button></div>
        </div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center px-2 py-20">
        {currentItem.media_type === "video" ? <video key={currentItem.id} src={currentItem.preview} controls autoPlay playsInline className="max-h-full max-w-full rounded-lg object-contain" /> : <img key={currentItem.id} src={currentItem.preview} alt={currentItem.caption || active.title} className="max-h-full max-w-full rounded-lg object-contain" />}
        <button type="button" onClick={() => step(-1)} disabled={activeIndex === 0} aria-label="Previous Highlight item" className="absolute left-2 grid h-10 w-10 place-items-center rounded-full bg-[#090612]/55 disabled:opacity-20"><ChevronLeft className="h-6 w-6" /></button>
        <button type="button" onClick={() => step(1)} disabled={activeIndex >= active.highlight_items.length - 1} aria-label="Next Highlight item" className="absolute right-2 grid h-10 w-10 place-items-center rounded-full bg-black/40 disabled:opacity-20"><ChevronRight className="h-6 w-6" /></button>
      </div>
      <div className="absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-3 bg-gradient-to-t from-black/90 to-transparent px-5 pb-8 pt-12">
        <p className="max-w-[85%] text-sm">{currentItem.caption || ""}</p>
        {currentItem.media_type === "video" && <Video className="h-5 w-5 shrink-0" />}
        {currentItem.post_id && handle && <Link to="/profile/$handle" params={{ handle }} search={{ post: currentItem.post_id }} className="shrink-0 text-xs font-semibold text-teal-200">Open post</Link>}
        {!isOwner && <Link to="/messages" search={{ recipient: profileId, returnTo: `/u/${profileId}`, prompt: "" }} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 py-2 text-xs font-semibold text-white"><MessageCircle className="h-3.5 w-3.5" />Reply</Link>}
      </div>
    </div>}
  </>;
}
