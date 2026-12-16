import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Globe, Lock, MessageCircle, Plus, Radio, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Channel = { id: string; owner_id: string; name: string; description: string; avatar_url: string | null; avatar_icon: string | null; is_public: boolean; allow_member_replies: boolean; created_at: string };
export const Route = createFileRoute("/channels")({
  head: () => ({ meta: [{ title: "Broadcast Channels — NEXORA" }] }),
  component: ChannelsPage,
});

function ChannelsPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ name: "", description: "", avatar_url: "", avatar_icon: "📣", is_public: true, allow_member_replies: false });
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const ownChannel = channels.find((channel) => channel.owner_id === user?.id) ?? null;

  const refresh = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).from("channels")
      .select("id,owner_id,name,description,avatar_url,avatar_icon,is_public,allow_member_replies,created_at")
      .order("created_at", { ascending: false }).limit(100);
    if (error) toast.error("Channels could not be loaded: " + error.message);
    setChannels((data ?? []) as Channel[]);
    setLoading(false);
  };
  useEffect(() => { void refresh(); }, [user?.id]);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user?.id) { toast.error("Sign in to create a channel."); return; }
    if (ownChannel) { toast.error("Each account can own only one broadcast channel."); setShowCreate(false); return; }
    const name = draft.name.trim();
    if (name.length < 2) { toast.error("Channel name must contain at least 2 characters."); return; }
    setSaving(true);
    const { data, error } = await (supabase as any).from("channels").insert({
      owner_id: user.id, name, description: draft.description.trim(),
      avatar_url: draft.avatar_url.trim() || null, avatar_icon: draft.avatar_icon || null, is_public: draft.is_public,
      allow_member_replies: draft.allow_member_replies,
    }).select("id").single();
    setSaving(false);
    if (error || !data?.id) { toast.error(error?.message ?? "Channel creation failed."); return; }
    toast.success("Channel launched. You are its owner.");
    void navigate({ to: "/channels/$channelId", params: { channelId: data.id } });
  };

  const deleteChannel = async (channel: Channel) => {
    if (!user?.id || channel.owner_id !== user.id || deletingId) return;
    const confirmed = window.confirm(`Delete “${channel.name}”? This permanently removes the channel, its members, messages and related channel data. This cannot be undone.`);
    if (!confirmed) return;
    setDeletingId(channel.id);
    const { error } = await (supabase as any).from("channels").delete().eq("id", channel.id).eq("owner_id", user.id);
    setDeletingId(null);
    if (error) { toast.error("Channel could not be deleted: " + error.message); return; }
    setChannels((current) => current.filter((item) => item.id !== channel.id));
    setShowCreate(false);
    toast.success("Channel deleted. Its members and messages were removed.");
  };

  return <main className="mx-auto min-h-[80vh] max-w-3xl space-y-5 p-4 pb-24">
    <header className="flex items-center gap-3"><Link to="/profile" className="grid h-9 w-9 place-items-center rounded-full border" aria-label="Back to profile"><ArrowLeft className="h-4 w-4" /></Link><div className="min-w-0 flex-1"><h1 className="text-lg font-bold">Broadcast Channels</h1><p className="text-xs text-muted-foreground">Follow creators, get updates and build a community.</p></div>{!ownChannel && <Button size="sm" onClick={() => setShowCreate((v) => !v)}><Plus className="mr-1.5 h-4 w-4" />Create</Button>}</header>

    {ownChannel && <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-3"><div className="min-w-0"><p className="text-sm font-semibold">Your channel is active</p><p className="truncate text-xs text-muted-foreground">{ownChannel.name} · one channel per account</p></div><Link to="/channels/$channelId" params={{ channelId: ownChannel.id }} className="shrink-0 rounded-full bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white">Manage</Link></div>}

    {showCreate && !ownChannel && <section className="rounded-2xl border bg-card p-4"><div className="mb-4 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/15 text-violet-400"><Radio className="h-5 w-5" /></div><div><h2 className="font-semibold">Launch a channel</h2><p className="text-xs text-muted-foreground">Your followers can join and receive your updates.</p></div></div>
      <form onSubmit={(event) => void create(event)} className="space-y-3">
        <label className="block text-xs font-medium text-muted-foreground">Channel name<input required minLength={2} maxLength={60} value={draft.name} onChange={(e) => setDraft((v) => ({ ...v, name: e.target.value }))} placeholder="e.g. Samwel's Creator Updates" className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 text-sm text-foreground" /></label>
        <label className="block text-xs font-medium text-muted-foreground">Description<textarea maxLength={240} rows={3} value={draft.description} onChange={(e) => setDraft((v) => ({ ...v, description: e.target.value }))} placeholder="What will members receive?" className="mt-1 w-full resize-none rounded-xl border bg-background px-3 py-2.5 text-sm text-foreground" /></label>
        <div><p className="mb-1 text-xs font-medium text-muted-foreground">Cover badge icon</p><div className="flex flex-wrap gap-2">{["📣","⭐","🎮","⚽","🎬","🎵","🏆","✨"].map((icon) => <button key={icon} type="button" onClick={() => setDraft((v) => ({ ...v, avatar_icon: icon }))} aria-label={"Use " + icon + " channel badge"} aria-pressed={draft.avatar_icon === icon} className={"grid h-10 w-10 place-items-center rounded-full border text-xl " + (draft.avatar_icon === icon ? "border-violet-500 bg-violet-500/15" : "border-border")}>{icon}</button>)}</div></div>
        <label className="block text-xs font-medium text-muted-foreground">Or use a cover image URL<input type="url" value={draft.avatar_url} onChange={(e) => setDraft((v) => ({ ...v, avatar_url: e.target.value }))} placeholder="https://..." className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 text-sm text-foreground" /></label>
        <div className="space-y-2 rounded-xl border p-3">
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={draft.is_public} onChange={(e) => setDraft((v) => ({ ...v, is_public: e.target.checked }))} className="mt-1 accent-violet-500" /><span><span className="flex items-center gap-2 font-medium">{draft.is_public ? <Globe className="h-4 w-4" /> : <Lock className="h-4 w-4" />}{draft.is_public ? "Public channel" : "Private · invite link only"}</span><span className="text-xs text-muted-foreground"> {draft.is_public ? "Anyone can discover and join." : "Only people with your invitation link can join."}</span></span></label>
          <label className="flex items-start gap-3 border-t pt-3 text-sm"><input type="checkbox" checked={draft.allow_member_replies} onChange={(e) => setDraft((v) => ({ ...v, allow_member_replies: e.target.checked }))} className="mt-1 accent-violet-500" /><span><span className="flex items-center gap-2 font-medium"><MessageCircle className="h-4 w-4" />Allow member replies</span><span className="text-xs text-muted-foreground">When off, only you and moderators can post updates.</span></span></label>
        </div>
        <div className="flex gap-2"><Button type="submit" disabled={saving || !user}>{saving ? "Launching…" : "Launch channel"}</Button><Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>{!user && <span className="self-center text-xs text-muted-foreground">Sign in required.</span>}</div>
      </form>
    </section>}

    <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Discover channels</h2><span className="text-xs text-muted-foreground">{channels.length} channels</span></div>
      {loading ? <p className="py-10 text-center text-sm text-muted-foreground">Loading channels…</p> : channels.length ? <div className="space-y-2">{channels.map((channel) => <Link key={channel.id} to="/channels/$channelId" params={{ channelId: channel.id }} className="flex items-center gap-3 rounded-2xl border bg-card p-3 transition hover:bg-muted/50">
        <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/15 text-violet-400">{channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="text-xl">{channel.avatar_icon || "📣"}</span>}</div>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{channel.name}</p><p className="line-clamp-2 text-xs text-muted-foreground">{channel.description || "Creator updates and community posts."}</p><p className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">{channel.is_public ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}{channel.is_public ? "Public" : "Private"}{channel.allow_member_replies ? " · Member replies" : " · Creator posts"}{user?.id === channel.owner_id ? " · Your channel" : ""}</p></div>
        {user?.id === channel.owner_id ? <div className="flex shrink-0 items-center gap-1"><Button size="sm" variant="outline" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void navigate({ to: "/channels/$channelId", params: { channelId: channel.id } }); }}>Manage</Button><Button size="icon" variant="ghost" aria-label={"Delete " + channel.name} disabled={deletingId === channel.id} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void deleteChannel(channel); }}><Trash2 className="h-4 w-4 text-destructive" /></Button></div> : <Users className="h-4 w-4 shrink-0 text-muted-foreground" />}
      </Link>)}</div> : <div className="rounded-2xl border border-dashed p-8 text-center"><Radio className="mx-auto mb-2 h-8 w-8 text-muted-foreground" /><p className="text-sm font-medium">No channels yet</p><p className="mt-1 text-xs text-muted-foreground">Create the first Nexora broadcast channel.</p></div>}
    </section>
  </main>;
}
