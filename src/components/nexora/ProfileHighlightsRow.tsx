import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Heart, Plus, Video, X } from "lucide-react";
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

  useEffect(() => {
    let current = true;
    void (async () => {
      const { data, error } = await (supabase as any).from("profile_highlights")
        .select("id,title,cover_url,cover_icon,cover_post_id,highlight_items(id,post_id,media_url,media_type,thumbnail_url,media_storage_provider,media_storage_key,thumbnail_storage_provider,thumbnail_storage_key,caption,sort_order)")
        .eq("user_id", profileId).order("created_at", { ascending: true });
      if (error) { console.warn("Could not load profile Highlights:", error.message); return; }
      const groups = await Promise.all(((data ?? []) as Highlight[]).map(async (highlight) => {
        const children = await Promise.all((highlight.highlight_items ?? []).sort((a,b) => a.sort_order-b.sort_order).map(async (item) => {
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

  return <>
    <section className="border-b border-slate-800 px-4 py-4" aria-label="Profile Highlights">
      <div className="flex gap-4 overflow-x-auto pb-1">
        {isOwner && <Link to="/highlights" className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 text-center" aria-label="Create a Highlight"><span className="grid h-16 w-16 place-items-center rounded-full border-2 border-dashed border-slate-600 bg-slate-900 text-slate-300"><Plus className="h-6 w-6" /></span><span className="w-full truncate text-[10px] text-slate-300">New</span></Link>}
        {items.map((item) => <button key={item.id} type="button" onClick={() => setActive(item)} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 text-center"><span className="h-16 w-16 overflow-hidden rounded-full border-2 border-pink-500/80 bg-slate-900 p-0.5">{item.cover_icon ? <span className="grid h-full place-items-center text-2xl">{item.cover_icon}</span> : item.cover_preview ? <img src={item.cover_preview} alt="" className="h-full w-full rounded-full object-cover" /> : item.cover_url ? <img src={item.cover_url} alt="" className="h-full w-full rounded-full object-cover" /> : item.highlight_items[0]?.preview ? <img src={item.highlight_items[0].preview} alt="" className="h-full w-full rounded-full object-cover" /> : <Heart className="m-auto h-6 w-6" />}</span><span className="w-full truncate text-[10px] text-slate-300">{item.title}</span></button>)}
      </div>
      {!items.length && !isOwner && null}
    </section>
    {active && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-label={active.title} onClick={() => setActive(null)}>
      <section className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-4 text-white" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">{active.title}</h2><p className="text-[11px] text-slate-400">{active.highlight_items.length} items</p></div><button type="button" onClick={() => setActive(null)} aria-label="Close Highlight" className="grid h-9 w-9 place-items-center rounded-full bg-white/10"><X className="h-4 w-4" /></button></div>
        <div className="grid grid-cols-2 gap-2">{active.highlight_items.map((item) => <div key={item.id} className="overflow-hidden rounded-xl bg-slate-900">{item.preview && <img src={item.preview} alt={item.caption || active.title} className="aspect-[3/4] w-full object-cover" />}{item.media_type === "video" && <p className="px-2 pt-1 text-[10px] text-slate-400"><Video className="mr-1 inline h-3 w-3" />Video</p>}{item.caption && <p className="p-2 text-xs text-slate-300">{item.caption}</p>}{item.post_id && handle && <Link to="/profile/$handle" params={{ handle }} search={{ post: item.post_id }} className="block px-2 pb-2 text-xs font-semibold text-violet-300">Open post</Link>}</div>)}</div>
      </section>
    </div>}
  </>;
}
