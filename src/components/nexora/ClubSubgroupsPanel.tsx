import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { toast } from "sonner";
import { ImagePlus, MoreVertical, Plus, Users, ArrowLeft, Trash2, Save } from "lucide-react";

type Subgroup = {
  id: string;
  club_id: string;
  name: string;
  description: string;
  avatar_url: string | null;
  cover_url: string | null;
  created_by: string;
};
type SubgroupProfile = {
  id: string;
  display_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  role: string;
};
const input = "w-full rounded-xl border bg-background px-3 py-2 text-sm";

export function ClubSubgroupsPanel({ clubId, canManage, isMember }: { clubId: string; canManage: boolean; isMember: boolean }) {
  const confirm = useNexoraConfirm();
  const { user } = useSession();
  const [groups, setGroups] = useState<Subgroup[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<Subgroup | null>(null);
  const [profiles, setProfiles] = useState<SubgroupProfile[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState({ name: "", description: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ name: "", description: "" });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const { data, error } = await (supabase.from("club_subgroups" as never) as any)
      .select("id,club_id,name,description,avatar_url,cover_url,created_by")
      .eq("club_id", clubId).order("created_at", { ascending: true });
    if (error) { toast.error(error.message || "Unable to load subgroups."); return; }
    const rows = (data ?? []) as Subgroup[];
    setGroups(rows);
    if (rows.length) {
      const { data: memberRows, error: memberError } = await (supabase.from("club_subgroup_memberships" as never) as any)
        .select("subgroup_id").in("subgroup_id", rows.map((g) => g.id));
      if (!memberError) {
        const next: Record<string, number> = {};
        for (const row of memberRows ?? []) next[row.subgroup_id] = (next[row.subgroup_id] ?? 0) + 1;
        setCounts(next);
      }
    } else setCounts({});
  }, [clubId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const openGroup = async (group: Subgroup) => {
    setSelected(group);
    const { data, error } = await (supabase.rpc("get_club_subgroup_member_profiles" as never, { p_subgroup_id: group.id } as never) as any);
    if (error) { toast.error(error.message || "Unable to load subgroup members."); setProfiles([]); }
    else setProfiles((data ?? []) as SubgroupProfile[]);
  };

  const createGroup = async () => {
    if (!canManage || !user || busy) return;
    if (draft.name.trim().length < 2) { toast.error("Enter a subgroup name."); return; }
    setBusy(true);
    const { error } = await (supabase.from("club_subgroups" as never) as any).insert({
      club_id: clubId, name: draft.name.trim(), description: draft.description.trim(), created_by: user.id,
    });
    setBusy(false);
    if (error) { toast.error(error.message || "Could not create subgroup."); return; }
    setDraft({ name: "", description: "" }); setShowCreate(false);
    toast.success("Subgroup created."); await refresh();
  };

  const joinGroup = async (group: Subgroup) => {
    if (!user || !isMember) { toast.error("Join the parent squad before joining a subgroup."); return; }
    const { error } = await (supabase.from("club_subgroup_memberships" as never) as any).insert({ subgroup_id: group.id, user_id: user.id, role: "member" });
    if (error && !String(error.message).toLowerCase().includes("duplicate")) toast.error(error.message || "Could not join subgroup.");
    else { toast.success("You joined the subgroup."); await refresh(); if (selected?.id === group.id) await openGroup(group); }
  };

  const leaveGroup = async (group: Subgroup) => {
    if (!user) return;
    const { error } = await (supabase.from("club_subgroup_memberships" as never) as any).delete().eq("subgroup_id", group.id).eq("user_id", user.id);
    if (error) toast.error(error.message || "Could not leave subgroup.");
    else { toast.success("You left the subgroup."); await refresh(); if (selected?.id === group.id) await openGroup(group); }
  };

  const saveEdit = async (group: Subgroup) => {
    if (!canManage || busy) return;
    setBusy(true);
    const { error } = await (supabase.from("club_subgroups" as never) as any).update({
      name: editDraft.name.trim(), description: editDraft.description.trim(), updated_at: new Date().toISOString(),
    }).eq("id", group.id).eq("club_id", clubId);
    setBusy(false);
    if (error) { toast.error(error.message || "Could not update subgroup."); return; }
    setEditing(null); toast.success("Subgroup updated."); await refresh();
  };

  const deleteGroup = async (group: Subgroup) => {
    if (!canManage || !(await confirm({ title: `Delete “${group.name}”?`, description: "This deletes the subgroup and its subgroup membership records.", confirmLabel: "Delete subgroup" }))) return;
    const { error } = await (supabase.from("club_subgroups" as never) as any).delete().eq("id", group.id).eq("club_id", clubId);
    if (error) toast.error(error.message || "Could not delete subgroup.");
    else { toast.success("Subgroup deleted."); if (selected?.id === group.id) setSelected(null); await refresh(); }
  };

  const uploadGroupImage = async (group: Subgroup, file?: File) => {
    if (!file || !canManage || !user) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error("Choose a JPG, PNG or WebP image up to 5 MB."); return;
    }
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${clubId}/${group.id}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("club-subgroup-assets").upload(path, file, { upsert: true, contentType: file.type });
    if (error) { toast.error(error.message || "Image upload failed."); return; }
    const { data } = supabase.storage.from("club-subgroup-assets").getPublicUrl(path);
    const { error: updateError } = await (supabase.from("club_subgroups" as never) as any).update({ avatar_url: data.publicUrl }).eq("id", group.id);
    if (updateError) toast.error(updateError.message || "Image uploaded but could not be saved.");
    else { toast.success("Subgroup image updated."); await refresh(); if (selected?.id === group.id) setSelected({ ...group, avatar_url: data.publicUrl }); }
  };

  const selectedMemberIds = useMemo(() => new Set(profiles.map((p) => p.id)), [profiles]);
  if (selected) {
    const joined = Boolean(user && selectedMemberIds.has(user.id));
    return <section className="space-y-4">
      <div className="flex items-center gap-2"><Button type="button" size="icon" variant="outline" onClick={() => setSelected(null)} aria-label="Back to subgroups"><ArrowLeft className="h-4 w-4" /></Button><div className="min-w-0"><h3 className="truncate font-semibold">{selected.name}</h3><p className="text-xs text-muted-foreground">Subgroup · {profiles.length} members</p></div></div>
      <div className="overflow-hidden rounded-2xl border bg-card">
        {selected.cover_url ? <img src={selected.cover_url} alt="" className="h-36 w-full object-cover" /> : <div className="h-24 bg-gradient-to-r from-cyan-500/20 via-primary/20 to-violet-500/20" />}
        <div className="flex items-center gap-3 p-4"><img src={selected.avatar_url || ""} alt="" className="h-16 w-16 rounded-2xl border bg-muted object-cover" /><div className="min-w-0"><h2 className="font-bold">{selected.name}</h2><p className="text-sm text-muted-foreground">{selected.description || "No subgroup description yet."}</p></div></div>
      </div>
      <div className="flex flex-wrap gap-2">{isMember && <Button size="sm" variant={joined ? "outline" : "default"} onClick={() => void (joined ? leaveGroup(selected) : joinGroup(selected))}>{joined ? "Leave subgroup" : "Join subgroup"}</Button>}{canManage && <><Button size="sm" variant="outline" onClick={() => { setEditing(selected.id); setEditDraft({ name: selected.name, description: selected.description }); }}>Edit details</Button><Button size="sm" variant="destructive" onClick={() => void deleteGroup(selected)}><Trash2 className="mr-1 h-4 w-4" />Delete</Button><Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><ImagePlus className="mr-1 h-4 w-4" />Change image</Button><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void uploadGroupImage(selected, e.target.files?.[0])} /></>}</div>
      {editing === selected.id && <div className="space-y-2 rounded-xl border p-3"><input className={input} value={editDraft.name} maxLength={60} onChange={(e) => setEditDraft((v) => ({ ...v, name: e.target.value }))} /><textarea className={input} rows={2} maxLength={240} value={editDraft.description} onChange={(e) => setEditDraft((v) => ({ ...v, description: e.target.value }))} /><Button size="sm" disabled={busy} onClick={() => void saveEdit(selected)}><Save className="mr-1 h-4 w-4" />Save</Button></div>}
      <div className="space-y-2"><h4 className="font-semibold">Members</h4>{profiles.length ? profiles.map((p) => <div key={p.id} className="flex items-center gap-3 rounded-xl border p-3"><img src={p.avatar_url || ""} alt="" className="h-11 w-11 rounded-full border bg-muted object-cover" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{p.display_name || (p.handle ? "@"+p.handle : "Nexora member")}</p><p className="truncate text-xs text-muted-foreground">{p.handle ? "@"+p.handle : "Squad member"}</p></div>{p.role === "creator" && <span className="text-xs text-primary">Creator</span>}</div>) : <p className="text-sm text-muted-foreground">No members yet. Join this subgroup to get started.</p>}</div>
    </section>;
  }

  return <section className="space-y-3">
    <div className="flex items-center justify-between gap-2"><div><h3 className="font-display text-lg font-bold">Subgroups</h3><p className="text-xs text-muted-foreground">Smaller communities inside this squad.</p></div>{canManage && <Button size="sm" onClick={() => setShowCreate((v) => !v)}><Plus className="mr-1 h-4 w-4" />Create subgroup</Button>}</div>
    {showCreate && <div className="space-y-2 rounded-xl border p-3"><input className={input} placeholder="Subgroup name" maxLength={60} value={draft.name} onChange={(e) => setDraft((v) => ({ ...v, name: e.target.value }))} /><textarea className={input} rows={2} placeholder="Description" maxLength={240} value={draft.description} onChange={(e) => setDraft((v) => ({ ...v, description: e.target.value }))} /><div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void createGroup()}>{busy ? "Creating..." : "Create"}</Button><Button size="sm" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button></div></div>}
    {groups.length ? <div className="space-y-2">{groups.map((group, index) => <article key={group.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
      {group.avatar_url ? <img src={group.avatar_url} alt="" className="h-14 w-14 shrink-0 rounded-full border object-cover" /> : <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-full border text-xl font-bold ${["bg-lime-300 text-lime-950","bg-cyan-300 text-cyan-950","bg-amber-300 text-amber-950"][index%3]}`}>{group.name.slice(0,1).toUpperCase()}</div>}
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void openGroup(group)}><span className="block truncate text-sm font-bold">{group.name}</span><span className="block truncate text-xs text-muted-foreground">{group.description || "Group description"}</span><span className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Users className="h-3 w-3" />{counts[group.id] ?? 0} members</span></button>
      <div className="flex items-center gap-1">{isMember && <Button size="sm" variant="outline" onClick={() => void joinGroup(group)}>Open</Button>}{canManage && <details className="relative"><summary className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-full hover:bg-muted" aria-label={`Manage ${group.name}`}><MoreVertical className="h-4 w-4" /></summary><div className="absolute right-0 z-20 mt-1 w-36 rounded-xl border bg-popover p-1 shadow-lg"><button className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-muted" onClick={() => { void openGroup(group); setEditing(group.id); setEditDraft({ name: group.name, description: group.description }); }}>Edit subgroup</button><button className="w-full rounded-lg px-3 py-2 text-left text-xs text-destructive hover:bg-muted" onClick={() => void deleteGroup(group)}>Delete subgroup</button></div></details>}</div>
    </article>)}</div> : <div className="rounded-2xl border border-dashed p-6 text-center"><Users className="mx-auto mb-2 h-7 w-7 text-muted-foreground" /><p className="text-sm font-medium">No subgroups yet</p><p className="text-xs text-muted-foreground">Create smaller groups for teams, topics or activities.</p></div>}
  </section>;
}
