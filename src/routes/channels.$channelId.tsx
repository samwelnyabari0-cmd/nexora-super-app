import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Copy, Globe, Lock, Megaphone, Send, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Channel = { id: string; owner_id: string; name: string; description: string; avatar_url: string | null; avatar_icon: string | null; is_public: boolean; allow_member_replies: boolean; created_at: string };
type Message = { id: string; channel_id: string; sender_id: string; body: string; media_url: string | null; created_at: string };
export const Route = createFileRoute("/channels/$channelId")({
  validateSearch: (search: Record<string, unknown>) => ({ invite: typeof search.invite === "string" ? search.invite : "" }),
  head: () => ({ meta: [{ title: "Channel — NEXORA" }] }),
  component: ChannelPage,
});

function ChannelPage() {
  const { channelId } = Route.useParams();
  const { invite } = Route.useSearch();
  const { user } = useSession();
  const navigate = useNavigate();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [joined, setJoined] = useState(false);
  const [role, setRole] = useState("member");
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [deleting, setDeleting] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const owner = Boolean(user?.id && channel?.owner_id === user.id);
  const canPost = owner || role === "moderator" || Boolean(channel?.allow_member_replies && joined);

  const load = async () => {
    let { data, error } = await (supabase as any).from("channels")
      .select("id,owner_id,name,description,avatar_url,avatar_icon,is_public,allow_member_replies,created_at")
      .eq("id", channelId).maybeSingle();
    if ((!data || error) && invite && user?.id) {
      const inviteLookup = await (supabase as any).rpc("get_channel_by_invite", {
        p_channel_id: channelId, p_invite_code: invite,
      });
      data = Array.isArray(inviteLookup.data) ? inviteLookup.data[0] : inviteLookup.data;
      error = inviteLookup.error;
    }
    if (error || !data) { toast.error(error?.message ?? "Channel not found or unavailable."); setLoading(false); return; }
    setChannel(data as Channel);
    const { data: member, error: memberError } = user?.id
      ? await (supabase as any).from("channel_members")
          .select("role").eq("channel_id", channelId).eq("user_id", user.id).maybeSingle()
      : { data: null, error: null };
    if (memberError) toast.error("Membership could not be checked: " + memberError.message);
    const isMember = Boolean(member);
    setJoined(isMember);
    setRole(member?.role ?? "member");
    if (user?.id && !isMember && invite) {
      const { error: joinError } = await (supabase as any).rpc("join_channel_with_invite", {
        p_channel_id: channelId, p_invite_code: invite || null,
      });
      if (!joinError) { setJoined(true); setRole("member"); }
      else if (invite) toast.error(joinError.message);
    }
    setLoading(false);
  };

  const loadMessages = async () => {
    const { data, error } = await (supabase as any).from("channel_messages")
      .select("id,channel_id,sender_id,body,media_url,created_at")
      .eq("channel_id", channelId).order("created_at", { ascending: true }).limit(250);
    if (error) { if (joined || owner) toast.error("Updates could not be loaded: " + error.message); return; }
    setMessages((data ?? []) as Message[]);
  };

  useEffect(() => { setLoading(true); void load(); }, [channelId, user?.id, invite]);
  useEffect(() => {
    if (!joined || !user?.id) return;
    void loadMessages();
    const realtime = supabase.channel("nexora-channel-" + channelId)
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_messages", filter: "channel_id=eq." + channelId }, () => void loadMessages())
      .subscribe();
    return () => { void supabase.removeChannel(realtime); };
  }, [channelId, joined, user?.id]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length]);

  const join = async () => {
    if (!user?.id) { toast.error("Sign in to join this channel."); return; }
    const { error } = await (supabase as any).rpc("join_channel_with_invite", { p_channel_id: channelId, p_invite_code: invite || null });
    if (error) { toast.error(error.message); return; }
    setJoined(true); setRole("member"); toast.success("You joined the channel."); void loadMessages();
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = body.trim();
    if (!clean || !canPost || sending || !user?.id) return;
    setSending(true);
    const { error } = await (supabase as any).from("channel_messages").insert({ channel_id: channelId, sender_id: user.id, body: clean });
    setSending(false);
    if (error) { toast.error(error.message); return; }
    setBody(""); void loadMessages();
  };

  const deleteChannel = async () => {
    if (!owner || !channel || deleting) return;
    const confirmed = window.confirm(`Delete “${channel.name}”? This permanently removes all members, messages and channel data. This cannot be undone.`);
    if (!confirmed) return;
    setDeleting(true);
    const { error } = await (supabase as any).from("channels").delete().eq("id", channel.id).eq("owner_id", user?.id);
    setDeleting(false);
    if (error) { toast.error("Channel could not be deleted: " + error.message); return; }
    toast.success("Channel deleted successfully.");
    void navigate({ to: "/channels" });
  };

  const copyInvite = async () => {
    const { data, error } = await (supabase as any).rpc("get_channel_invite_code", { p_channel_id: channelId });
    if (error || !data) { toast.error(error?.message ?? "Could not create an invite link."); return; }
    const url = window.location.origin + "/channels/" + channelId + "?invite=" + encodeURIComponent(data);
    setInviteUrl(url);
    try { await navigator.clipboard.writeText(url); toast.success("Private invite link copied."); }
    catch { toast.info("Invite link is ready below. Copy it manually."); }
  };

  if (loading) return <main className="mx-auto max-w-2xl p-5 text-sm text-muted-foreground">Loading channel…</main>;
  if (!channel) return <main className="mx-auto max-w-2xl p-5"><p>Channel unavailable.</p><Button asChild variant="outline" className="mt-3"><Link to="/channels">Back to channels</Link></Button></main>;

  return <main className="mx-auto flex min-h-[80vh] max-w-2xl flex-col p-4 pb-24">
    <header className="mb-4 flex items-center gap-3"><Link to="/channels" className="grid h-9 w-9 place-items-center rounded-full border" aria-label="Back to channels"><ArrowLeft className="h-4 w-4" /></Link><div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/15 text-violet-400">{channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="text-xl">{channel.avatar_icon || "📣"}</span>}</div><div className="min-w-0 flex-1"><h1 className="truncate font-bold">{channel.name}</h1><p className="text-xs text-muted-foreground">{channel.is_public ? <Globe className="mr-1 inline h-3 w-3" /> : <Lock className="mr-1 inline h-3 w-3" />}{channel.is_public ? "Public channel" : "Private channel"} · {channel.allow_member_replies ? "Member replies enabled" : "Creator-only updates"}</p></div>{owner && <Button size="icon" variant="ghost" aria-label="Delete channel" disabled={deleting} onClick={() => void deleteChannel()}><Trash2 className="h-4 w-4 text-destructive" /></Button>}</header>
    {channel.description && <p className="mb-4 rounded-xl border bg-card p-3 text-sm text-muted-foreground">{channel.description}</p>}
    {owner && !channel.is_public && <div className="mb-3 rounded-xl border bg-card p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">Invite followers with your private link</p><Button size="sm" variant="outline" onClick={() => void copyInvite()}><Copy className="mr-1 h-3.5 w-3.5" />Copy invite</Button></div>{inviteUrl && <p className="mt-2 break-all text-[11px] text-muted-foreground">{inviteUrl}</p>}</div>}
    {!joined ? <section className="rounded-2xl border bg-card p-6 text-center"><Users className="mx-auto mb-2 h-8 w-8 text-violet-400" /><h2 className="font-semibold">Join this channel</h2><p className="mt-1 text-xs text-muted-foreground">Join to receive creator updates and participate where replies are enabled.</p><Button className="mt-4" onClick={() => void join()} disabled={!user || !channel.is_public && !invite}>{channel.is_public ? "Join channel" : "Use invitation link"}</Button></section> : <>
      <section className="flex-1 space-y-3 overflow-y-auto rounded-2xl border bg-card p-3" aria-label="Channel updates">
        {messages.length ? messages.map((message) => <article key={message.id} className={"max-w-[92%] rounded-2xl p-3 " + (message.sender_id === user?.id ? "ml-auto bg-violet-600/15" : "bg-muted")}><p className="whitespace-pre-wrap break-words text-sm">{message.body}</p><time className="mt-1 block text-right text-[10px] text-muted-foreground">{new Date(message.created_at).toLocaleString()}</time></article>) : <div className="py-12 text-center"><Megaphone className="mx-auto mb-2 h-8 w-8 text-muted-foreground" /><p className="text-sm font-medium">No updates yet</p><p className="mt-1 text-xs text-muted-foreground">The creator's posts will appear here.</p></div>}
        <div ref={endRef} />
      </section>
      {canPost ? <form onSubmit={(event) => void send(event)} className="mt-3 flex items-end gap-2"><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={4000} placeholder="Share an update with members…" className="min-h-11 flex-1 resize-none rounded-xl border bg-background px-3 py-2.5 text-sm" /><Button type="submit" disabled={sending || !body.trim()}><Send className="mr-1.5 h-4 w-4" />{sending ? "Sending…" : "Post"}</Button></form> : <p className="mt-3 rounded-xl border p-3 text-center text-xs text-muted-foreground">Only the channel creator and moderators can post updates.</p>}
    </>}
  </main>;
}
