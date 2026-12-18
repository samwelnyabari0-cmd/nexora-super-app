import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

type Author = { id: string; handle: string | null; avatar_url: string | null };

export function CollabCoauthorLine({ postId, currentUserId, refreshKey }: { postId: string; currentUserId?: string; refreshKey?: number }) {
  const [authors, setAuthors] = useState<Author[]>([]);
  useEffect(() => {
    let active = true;
    if (!currentUserId || !/^[0-9a-f-]{36}$/i.test(postId)) { setAuthors([]); return; }
    void (async () => {
      const { data: rows, error } = await (supabase as any).from("user_media_post_collaborators")
        .select("collaborator_id, invited_by").eq("post_id", postId).eq("status", "accepted");
      if (error || !rows?.length) { if (active) setAuthors([]); return; }
      const ids = [...new Set(rows.flatMap((row: { collaborator_id: string; invited_by: string }) => [row.invited_by, row.collaborator_id]))];
      const { data, error: profileError } = await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: ids });
      if (!active) return;
      if (profileError) { setAuthors([]); return; }
      const byId = new Map((data ?? []).map((profile: Author) => [profile.id, profile]));
      setAuthors(ids.map((id) => byId.get(id)).filter(Boolean) as Author[]);
    })();
    return () => { active = false; };
  }, [postId, currentUserId, refreshKey]);
  if (authors.length < 2) return null;
  return <div className="flex flex-wrap items-center gap-2 px-4 pb-2 text-xs text-muted-foreground">
    <span className="flex -space-x-2">
      {authors.slice(0, 6).map((author) => <span key={author.id} className="grid h-6 w-6 place-items-center overflow-hidden rounded-full border-2 border-background bg-muted text-[9px] font-semibold text-foreground">
        {author.avatar_url ? <img src={author.avatar_url} alt="" className="h-full w-full object-cover" /> : (author.handle ?? "N").slice(0, 1).toUpperCase()}
      </span>)}
    </span>
    <span className="font-semibold text-primary">A collaboration between</span>
    {authors.map((author, index) => <span key={author.id}>
      {index > 0 ? "and " : ""}<Link to="/u/$userId" reloadDocument params={{ userId: author.id }} className="font-semibold text-foreground hover:text-primary">@{author.handle ?? "creator"}</Link>{index < authors.length - 1 ? ", " : ""}
    </span>)}
  </div>;
}
