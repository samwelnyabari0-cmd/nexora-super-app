import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Users } from "lucide-react";

type Member = { id: string; display_name: string | null; handle: string | null; avatar_url: string | null };
export function ClubMemberDirectory({ clubId }: { clubId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data, error } = await (supabase.rpc("get_club_member_profiles" as never, { p_club_id: clubId } as never) as any);
      if (!alive) return;
      if (error) { toast.error(error.message || "Unable to load squad members."); setMembers([]); }
      else setMembers((data ?? []) as Member[]);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [clubId]);
  return <section className="space-y-3">
    <div className="flex items-center justify-between"><div><h3 className="font-display text-lg font-bold">Members</h3><p className="text-xs text-muted-foreground">People in this Squad</p></div><span className="flex items-center gap-1 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />{members.length}</span></div>
    {loading ? <p className="text-sm text-muted-foreground">Loading members…</p> : members.length ? <div className="space-y-2">{members.map((member) => <div key={member.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
      {member.avatar_url ? <img src={member.avatar_url} alt="" className="h-12 w-12 shrink-0 rounded-full border object-cover" /> : <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full border bg-muted text-sm font-semibold">{(member.display_name || member.handle || "N").slice(0,1).toUpperCase()}</div>}
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{member.display_name || (member.handle ? "@"+member.handle : "Nexora member")}</p><p className="truncate text-xs text-muted-foreground">{member.handle ? "@"+member.handle : "Squad member"}</p></div>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" title="Active Squad member" />
    </div>)}</div> : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No active members yet.</p>}
  </section>;
}
