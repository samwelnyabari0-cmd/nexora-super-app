import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export function CollabCoauthorLine({ postId, currentUserId }: { postId: string; currentUserId?: string }) {
  const [authors, setAuthors] = useState<Array<{ id: string; handle: string | null }>>([]);
  useEffect(() => {
    let active = true;
    if (!currentUserId || !/^[0-9a-f-]{36}$/i.test(postId)) { setAuthors([]); return; }
    void (async () => {
      const { data: rows, error } = await (supabase as any).from("user_media_post_collaborators").select("collaborator_id").eq("post_id", postId).eq("status", "accepted");
      if (error || !rows?.length) { if (active) setAuthors([]); return; }
      const { data, error: profileError } = await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: rows.map((row: { collaborator_id: string }) => row.collaborator_id) });
      if (!active) return;
      if (profileError) { setAuthors([]); return; }
      setAuthors((data ?? []).map((profile: { id: string; handle: string | null }) => ({ id: profile.id, handle: profile.handle })));
    })();
    return () => { active = false; };
  }, [postId, currentUserId]);
  if (!authors.length) return null;
  return <div className="flex flex-wrap items-center gap-1 px-4 pb-2 text-xs text-muted-foreground"><span className="font-semibold text-primary">In collaboration with</span>{authors.map((author) => <Link key={author.id} to="/u/$userId" reloadDocument params={{ userId: author.id }} className="font-semibold hover:text-primary">@{author.handle ?? "creator"}</Link>)}</div>;
}