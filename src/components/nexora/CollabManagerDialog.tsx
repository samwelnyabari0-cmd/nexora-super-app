import { useCallback, useEffect, useState } from "react";
import { Check, Clock3, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CollabInvitePicker } from "@/components/nexora/CollabInvitePicker";

type Membership = { id: string; collaborator_id: string; status: "pending" | "accepted" | "declined"; handle: string | null; display_name: string | null; avatar_url: string | null };

export function CollabManagerDialog({ postId, userId, open, onOpenChange, onChanged }: { postId: string; userId: string; open: boolean; onOpenChange: (open: boolean) => void; onChanged?: () => void }) {
  const [members, setMembers] = useState<Membership[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).from("user_media_post_collaborators")
        .select("id, collaborator_id, status").eq("post_id", postId).order("created_at", { ascending: true });
      if (error) throw error;
      const rows = (data ?? []) as Array<{ id: string; collaborator_id: string; status: Membership["status"] }>;
      const ids = [...new Set(rows.map((row) => row.collaborator_id))];
      let profiles: Array<{ id: string; handle: string | null; display_name: string | null; avatar_url: string | null }> = [];
      if (ids.length) {
        const result = await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: ids });
        if (result.error) throw result.error;
        profiles = result.data ?? [];
      }
      const byId = new Map(profiles.map((profile) => [profile.id, profile]));
      setMembers(rows.map((row) => ({ ...row, ...(byId.get(row.collaborator_id) ?? { handle: null, display_name: null, avatar_url: null }) })));
    } catch (error) {
      console.error("Could not load collaborators:", error);
      toast.error("Could not load collaborators.");
    } finally { setLoading(false); }
  }, [postId]);
  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  const activeCount = members.filter((member) => member.status === "pending" || member.status === "accepted").length;
  const remaining = Math.max(0, 5 - activeCount);
  async function sendInvites() {
    if (!selectedIds.length || selectedIds.length > remaining) return;
    setSaving(true);
    const { error } = await (supabase as any).from("user_media_post_collaborators").insert(selectedIds.map((collaborator_id) => ({ post_id: postId, collaborator_id, invited_by: userId, status: "pending" })));
    setSaving(false);
    if (error) { toast.error(error.message.includes("five collaborators") ? "This post already has five pending or accepted collaborators." : "Could not send collaboration invitations."); return; }
    setSelectedIds([]);
    onChanged?.();
    toast.success("Collaboration invitations sent.");
    await refresh();
  }
  async function removeMember(member: Membership) {
    const { error } = await (supabase as any).from("user_media_post_collaborators").delete().eq("id", member.id).eq("post_id", postId);
    if (error) { toast.error("Could not remove this collaborator."); return; }
    setMembers((current) => current.filter((entry) => entry.id !== member.id));
    onChanged?.();
    toast.success("Collaborator removed.");
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Manage collaborators</DialogTitle>
        <DialogDescription>Invite up to five accounts. Accepted collaborators share the same post and engagement totals.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground"><span>Pending or accepted collaborators</span><span className="font-semibold tabular-nums">{activeCount}/5</span></div>
        {loading ? <p className="py-4 text-center text-sm text-muted-foreground">Loading collaborators…</p> : members.length === 0 ? <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No collaborators have been invited yet.</p> : <div className="space-y-2">
          {members.map((member) => <div key={member.id} className="flex items-center gap-2 rounded-lg border p-2">
            {member.avatar_url ? <img src={member.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" /> : <span className="grid h-9 w-9 place-items-center rounded-full bg-muted text-sm font-semibold">{(member.display_name || member.handle || "?").slice(0,1).toUpperCase()}</span>}
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{member.display_name || "Nexora creator"}</p><p className="truncate text-xs text-muted-foreground">@{member.handle || "creator"}</p></div>
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">{member.status === "accepted" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : member.status === "pending" ? <Clock3 className="h-3.5 w-3.5" /> : null}{member.status}</span>
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove @${member.handle || "collaborator"}`} onClick={() => void removeMember(member)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          </div>)}
        </div>}
        {remaining > 0 && <><CollabInvitePicker userId={userId} selectedIds={selectedIds} onChange={setSelectedIds} excludeIds={members.map((member) => member.collaborator_id)} /><Button type="button" className="w-full" disabled={!selectedIds.length || selectedIds.length > remaining || saving} onClick={() => void sendInvites()}>{saving ? "Sending…" : `Send ${selectedIds.length || ""} invitation${selectedIds.length === 1 ? "" : "s"}`}</Button></>}
        {remaining === 0 && <p className="text-xs text-muted-foreground">All five collaborator slots are currently in use. Remove a pending or accepted collaborator to invite someone else.</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
