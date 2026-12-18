import { useEffect, useState } from "react";
import { Heart, MessageCircle, Play, Share2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { resolvePostMediaPreview } from "@/lib/post-media-resolver";

type Author = { id: string; handle: string | null; display_name: string | null; avatar_url: string | null };
type Item = { id: string; user_id: string; caption: string | null; content_type: "post" | "reel"; media_type: string | null; mediaSrc?: string; thumbnailSrc?: string; like_count: number; comment_count: number; share_count: number; authors: Author[]; canLeave: boolean };

export function OwnCollabsGrid() {
  const { user } = useSession();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (!user?.id) { setItems([]); setLoading(false); return; }
    setLoading(true); setError("");
    void (async () => {
      const { data: memberships, error: membershipError } = await (supabase as any).from("user_media_post_collaborators").select("post_id, collaborator_id, invited_by").eq("status", "accepted").eq("collaborator_id", user.id);
      if (membershipError) throw membershipError;
      const postIds = [...new Set((memberships ?? []).map((row: { post_id: string }) => row.post_id))];
      if (!postIds.length) { if (active) setItems([]); return; }
      const { data: rows, error: postsError } = await (supabase as any).from("user_media_posts").select("id, user_id, caption, content_type, media_url, media_type, thumbnail_url, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key, like_count, comment_count, share_count").in("id", postIds).in("content_type", ["post", "reel"]).order("created_at", { ascending: false });
      if (postsError) throw postsError;
      const { data: allMemberships, error: allMembershipsError } = await (supabase as any)
        .from("user_media_post_collaborators").select("post_id, collaborator_id, invited_by")
        .in("post_id", postIds).eq("status", "accepted");
      if (allMembershipsError) throw allMembershipsError;
      const authorIds = [...new Set((allMemberships ?? []).flatMap((row: { collaborator_id: string; invited_by: string }) => [row.invited_by, row.collaborator_id]))];
      const { data: profiles, error: profilesError } = await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: authorIds });
      if (profilesError) throw profilesError;
      const byId = new Map((profiles ?? []).map((person: Author) => [person.id, person]));
      const hydrated = await Promise.all((rows ?? []).map(async (row: any) => {
        const { mediaSrc, thumbnailSrc } = await resolvePostMediaPreview({
          postId: row.id,
          mediaUrl: row.media_url,
          mediaStorageKey: row.media_storage_key,
          mediaStorageProvider: row.media_storage_provider,
          thumbnailUrl: row.thumbnail_url,
          thumbnailStorageKey: row.thumbnail_storage_key,
          thumbnailStorageProvider: row.thumbnail_storage_provider,
        });
        const postMemberships = (allMemberships ?? []).filter((entry: { post_id: string }) => entry.post_id === row.id);
        const ids = [...new Set(postMemberships.flatMap((entry: { collaborator_id: string; invited_by: string }) => [entry.invited_by, entry.collaborator_id]))];
        return { ...row, mediaSrc, thumbnailSrc, authors: ids.map((id: string) => byId.get(id)).filter(Boolean) as Author[], canLeave: postMemberships.some((entry: { collaborator_id: string }) => entry.collaborator_id === user.id) };
      }));
      if (active) setItems(hydrated);
    })().catch((reason) => { console.error("Could not load profile Collabs:", reason); if (active) setError("Collaborations are temporarily unavailable."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user?.id]);
  if (loading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading collaborations…</p>;
  if (error) return <p role="alert" className="py-10 text-center text-sm text-destructive">{error}</p>;
  if (!items.length) return <div className="flex min-h-40 flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center"><Users className="mb-3 h-8 w-8 text-violet-400" /><p className="text-sm font-semibold">No collaborations yet</p><p className="mt-1 text-xs text-muted-foreground">Accepted photo and Reel collaborations will appear here.</p></div>;
  async function leaveCollaboration(postId: string) {
    if (!user?.id) return;
    const { error } = await (supabase as any).from("user_media_post_collaborators").delete().eq("post_id", postId).eq("collaborator_id", user.id).eq("status", "accepted");
    if (error) { console.error("Could not leave collaboration:", error); return; }
    setItems((current) => current.filter((item) => item.id !== postId));
  }
  return (
    <div className="grid grid-cols-3 gap-1 pb-5">
      {items.map((item) => (
        <div key={item.id} className="relative min-w-0">
          <a href={"/u/" + item.user_id + "?post=" + encodeURIComponent(item.id)} className="group relative block aspect-[3/4] overflow-hidden rounded-xl border bg-muted" aria-label={"Open collaboration: " + (item.caption ?? "Nexora post")}>
            {item.media_type?.startsWith("video/") ? (
              item.thumbnailSrc ? <img src={item.thumbnailSrc} alt={item.caption ?? "Collaboration"} loading="lazy" className="h-full w-full object-cover" />
                : <div className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center text-xs"><Play className="h-7 w-7" />{item.caption ?? "Video collaboration"}</div>
            ) : item.mediaSrc ? <img src={item.mediaSrc} alt={item.caption ?? "Collaboration"} loading="lazy" className="h-full w-full object-cover" />
              : <div className="flex h-full items-center justify-center p-2 text-center text-xs">{item.caption ?? "Collaboration"}</div>}
            <span className="absolute left-1.5 top-1.5 max-w-[90%] truncate rounded-full bg-black/75 px-2 py-1 text-[9px] font-semibold text-white">Collab · {item.authors.map((person) => "@" + (person.handle ?? "creator")).join(" & ")}</span>
            <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/85 to-transparent p-2 text-[10px] text-white"><span><Heart className="mr-0.5 inline h-3 w-3 text-pink-400" />{Number(item.like_count ?? 0).toLocaleString()}</span><span><MessageCircle className="mr-0.5 inline h-3 w-3 text-emerald-400" />{Number(item.comment_count ?? 0).toLocaleString()}</span><span><Share2 className="mr-0.5 inline h-3 w-3 text-amber-400" />{Number(item.share_count ?? 0).toLocaleString()}</span></div>
          </a>
          {item.canLeave && <button type="button" onClick={() => void leaveCollaboration(item.id)} className="absolute right-1.5 top-1.5 rounded-full bg-black/80 px-2 py-1 text-[9px] font-semibold text-white hover:bg-rose-600">Leave</button>}
        </div>
      ))}
    </div>
  );
}
