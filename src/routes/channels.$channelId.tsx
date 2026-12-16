import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Copy, Globe, Lock, Megaphone, Send, Trash2, Users, MessageCircle, Settings2, BarChart3, Radio } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Channel = { id: string; owner_id: string; name: string; description: string; avatar_url: string | null; avatar_icon: string | null; is_public: boolean; allow_member_replies: boolean; created_at: string };
type Message = { id: string; channel_id: string; sender_id: string; body: string; media_url: string | null; message_type: "update" | "poll"; poll_options: string[] | null; created_at: string };
type Vote = { id: string; message_id: string; user_id: string; option_index: number };
type Reaction = { id: string; message_id: string; user_id: string; emoji: string };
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
  const [votes, setVotes] = useState<Vote[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [body, setBody] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [composerMode, setComposerMode] = useState<"update" | "poll">("update");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const owner = Boolean(user?.id && channel?.owner_id === user.id);
  const canPost = owner || role === "moderator" || Boolean(channel?.allow_member_replies && joined);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).from("channels")
      .select("id,owner_id,name,description,avatar_url,avatar_icon,is_public,allow_member_replies,created_at")
      .eq("id", channelId).maybeSingle();
    if (error || !data) { toast.error(error?.message ?? "Channel not found or unavailable."); setLoading(false); return; }
    setChannel(data as Channel);
    const { data: member, error: memberError } = user?.id
      ? await (supabase as any).from("channel_members").select("role").eq("channel_id", channelId).eq("user_id", user.id).maybeSingle()
      : { data: null, error: null };
    if (memberError) toast.error("Membership could not be checked: " + memberError.message);
    const isOwner = Boolean(user?.id && data.owner_id === user.id);
    const isMember = Boolean(member) || isOwner;
    setJoined(isMember);
    setRole(isOwner ? "owner" : member?.role ?? "member");
    if (user?.id && !isMember && invite) {
      const { error: joinError } = await (supabase as any).rpc("join_channel_with_invite", { p_channel_id: channelId, p_invite_code: invite });
      if (!joinError) { setJoined(true); setRole("member"); }
      else toast.error(joinError.message);
    }
    setLoading(false);
  }, [channelId, user?.id, invite]);

  const loadMessages = useCallback(async () => {
    const { data, error } = await (supabase as any).from("channel_messages")
      .select("id,channel_id,sender_id,body,media_url,message_type,poll_options,created_at")
      .eq("channel_id", channelId).order("created_at", { ascending: true }).limit(250);
    if (error) { toast.error("Channel posts could not be loaded: " + error.message); return; }
    const rows = (data ?? []) as Message[];
    setMessages(rows);
    const ids = rows.map((row) => row.id);
    if (!ids.length) { setVotes([]); setReactions([]); return; }
    const [voteResult, reactionResult] = await Promise.all([
      (supabase as any).from("channel_poll_votes").select("id,message_id,user_id,option_index").in("message_id", ids),
      (supabase as any).from("channel_message_reactions").select("id,message_id,user_id,emoji").in("message_id", ids),
    ]);
    if (!voteResult.error) setVotes((voteResult.data ?? []) as Vote[]);
    if (!reactionResult.error) setReactions((reactionResult.data ?? []) as Reaction[]);
  }, [channelId]);

  useEffect(() => { setLoading(true); void load(); }, [load]);
  useEffect(() => {
    if (!joined || !user?.id) return;
    void loadMessages();
    const realtime = supabase.channel("nexora-channel-" + channelId, { config: { private: true } })
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_messages", filter: "channel_id=eq." + channelId }, () => void loadMessages())
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_poll_votes" }, () => void loadMessages())
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_message_reactions" }, () => void loadMessages())
      .subscribe((status) => { if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") toast.error("Live channel updates could not connect. Refresh to retry."); });
    return () => { void supabase.removeChannel(realtime); };
  }, [channelId, joined, user?.id, loadMessages]);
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
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (!clean || !canPost || sending || !user?.id) return;
    if (composerMode === "poll" && (options.length < 2 || options.length > 6)) { toast.error("A poll needs 2 to 6 answer options."); return; }
    setSending(true);
    const { error } = await (supabase as any).from("channel_messages").insert({
      channel_id: channelId, sender_id: user.id, body: clean,
      message_type: composerMode, poll_options: composerMode === "poll" ? options : null,
    });
    setSending(false);
    if (error) { toast.error("Could not publish: " + error.message); return; }
    setBody(""); setPollOptions(["", ""]); setComposerMode("update");
    toast.success(composerMode === "poll" ? "Poll published." : "Update published.");
    void loadMessages();
  };

  const vote = async (message: Message, optionIndex: number) => {
    if (!user?.id || !joined || message.message_type !== "poll") return;
    const { error } = await (supabase as any).from("channel_poll_votes")
      .upsert({ message_id: message.id, user_id: user.id, option_index: optionIndex }, { onConflict: "message_id,user_id" });
    if (error) { toast.error("Vote could not be saved: " + error.message); return; }
    void loadMessages();
  };

  const react = async (messageId: string, emoji: string) => {
    if (!user?.id || !joined) return;
    const existing = reactions.find((reaction) => reaction.message_id === messageId && reaction.user_id === user.id && reaction.emoji === emoji);
    const query = (supabase as any).from("channel_message_reactions");
    const result = existing ? await query.delete().eq("id", existing.id) : await query.insert({ message_id: messageId, user_id: user.id, emoji });
    if (result.error) { toast.error("Reaction could not be saved: " + result.error.message); return; }
    void loadMessages();
  };

  const toggleReplies = async () => {
    if (!owner || !channel || savingSettings) return;
    setSavingSettings(true);
    const nextValue = !channel.allow_member_replies;
    const { error } = await (supabase as any).from("channels").update({ allow_member_replies: nextValue }).eq("id", channel.id).eq("owner_id", user?.id);
    setSavingSettings(false);
    if (error) { toast.error("Channel settings could not be saved: " + error.message); return; }
    setChannel({ ...channel, allow_member_replies: nextValue });
    toast.success(nextValue ? "Member replies enabled." : "Member replies turned off.");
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
    try { await navigator.clipboard.writeText(url); toast.success("Invite link copied."); }
    catch { toast.info("Invite link is ready below. Copy it manually."); }
  };

  if (loading) return <main className="mx-auto max-w-2xl p-5 text-sm text-muted-foreground">Loading channel…</main>;
  if (!channel) return <main className="mx-auto max-w-2xl p-5"><p>Channel unavailable.</p><Button asChild variant="outline" className="mt-3"><Link to="/channels">Back to channels</Link></Button></main>;

  return <main className="mx-auto flex min-h-[80vh] max-w-2xl flex-col gap-3 p-4 pb-24">
    <header className="flex items-center gap-3"><Link to="/channels" className="grid h-9 w-9 place-items-center rounded-full border" aria-label="Back to channels"><ArrowLeft className="h-4 w-4" /></Link><div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/15 text-violet-400">{channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="text-xl">{channel.avatar_icon || "📣"}</span>}</div><div className="min-w-0 flex-1"><h1 className="truncate font-bold">{channel.name}</h1><p className="text-xs text-muted-foreground">{channel.is_public ? <Globe className="mr-1 inline h-3 w-3" /> : <Lock className="mr-1 inline h-3 w-3" />}{channel.is_public ? "Public channel" : "Private channel"} · {channel.allow_member_replies ? "Member replies enabled" : "Creator-only updates"}</p></div>{owner && <Button size="icon" variant="ghost" aria-label="Delete channel" disabled={deleting} onClick={() => void deleteChannel()}><Trash2 className="h-4 w-4 text-destructive" /></Button>}</header>
    {channel.description && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">{channel.description}</p>}
    {owner && <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3"><div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-violet-400" /><div><p className="text-sm font-semibold">Channel settings</p><p className="text-xs text-muted-foreground">Control who can reply to your updates.</p></div></div><Button size="sm" variant={channel.allow_member_replies ? "default" : "outline"} disabled={savingSettings} onClick={() => void toggleReplies()}><MessageCircle className="mr-1.5 h-4 w-4" />{savingSettings ? "Saving…" : channel.allow_member_replies ? "Replies on" : "Enable replies"}</Button></section>}
    {owner && !channel.is_public && <div className="rounded-xl border bg-card p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">Invite followers with your private link</p><Button size="sm" variant="outline" onClick={() => void copyInvite()}><Copy className="mr-1 h-3.5 w-3.5" />Copy invite</Button></div>{inviteUrl && <p className="mt-2 break-all text-[11px] text-muted-foreground">{inviteUrl}</p>}</div>}
    {!joined ? <section className="rounded-2xl border bg-card p-6 text-center"><Users className="mx-auto mb-2 h-8 w-8 text-violet-400" /><h2 className="font-semibold">Join this channel</h2><p className="mt-1 text-xs text-muted-foreground">Join to receive creator updates and participate where replies are enabled.</p><Button className="mt-4" onClick={() => void join()} disabled={!user || !channel.is_public && !invite}>{channel.is_public ? "Join channel" : "Use invitation link"}</Button></section> : <>
      <section className="min-h-[240px] flex-1 space-y-3 overflow-y-auto rounded-2xl border bg-card p-3" aria-label="Channel updates">
        {messages.length ? messages.map((message) => {
          const messageVotes = votes.filter((vote) => vote.message_id === message.id);
          const myVote = messageVotes.find((vote) => vote.user_id === user?.id);
          const totalVotes = messageVotes.length;
          return <article key={message.id} className={"max-w-[96%] rounded-2xl border p-3 " + (message.sender_id === user?.id ? "ml-auto bg-violet-600/10" : "bg-muted/50")}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-violet-400">{message.message_type === "poll" ? "📊 Poll" : "📣 Channel update"}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
            {message.message_type === "poll" && <div className="mt-3 space-y-2">{(message.poll_options ?? []).map((option, index) => {
              const count = messageVotes.filter((vote) => vote.option_index === index).length;
              const percent = totalVotes ? Math.round(count / totalVotes * 100) : 0;
              return <button key={index} type="button" onClick={() => void vote(message, index)} className={"w-full rounded-lg border p-2 text-left text-xs " + (myVote?.option_index === index ? "border-violet-500 bg-violet-500/10" : "bg-background")}><span className="flex justify-between gap-2"><span>{option}</span><span>{count} · {percent}%</span></span><span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-violet-500" style={{ width: percent + "%" }} /></span></button>;
            })}<p className="text-[10px] text-muted-foreground">{totalVotes} votes · tap an option to vote or change your vote</p></div>}
            <div className="mt-3 flex items-center gap-2">{["❤️","👏","😂","🔥","💯"].map((emoji) => { const count = reactions.filter((reaction) => reaction.message_id === message.id && reaction.emoji === emoji).length; const mine = reactions.some((reaction) => reaction.message_id === message.id && reaction.user_id === user?.id && reaction.emoji === emoji); return <button key={emoji} type="button" onClick={() => void react(message.id, emoji)} className={"rounded-full border px-2 py-1 text-xs " + (mine ? "border-violet-500 bg-violet-500/10" : "bg-background")}>{emoji}{count > 0 ? " " + count : ""}</button>; })}</div>
            <time className="mt-2 block text-right text-[10px] text-muted-foreground">{new Date(message.created_at).toLocaleString()}</time>
          </article>;
        }) : <div className="py-12 text-center"><Megaphone className="mx-auto mb-2 h-8 w-8 text-muted-foreground" /><p className="text-sm font-medium">No updates yet</p><p className="mt-1 text-xs text-muted-foreground">{owner ? "Publish your first update or poll below." : "The creator's posts will appear here."}</p></div>}
        <div ref={endRef} />
      </section>
      {canPost ? <form onSubmit={(event) => void send(event)} className="space-y-2 rounded-2xl border bg-card p-3">
        <div className="flex gap-2"><Button type="button" size="sm" variant={composerMode === "update" ? "default" : "outline"} onClick={() => setComposerMode("update")}><Megaphone className="mr-1.5 h-4 w-4" />Update</Button><Button type="button" size="sm" variant={composerMode === "poll" ? "default" : "outline"} onClick={() => setComposerMode("poll")}><BarChart3 className="mr-1.5 h-4 w-4" />Poll</Button></div>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={4000} placeholder={composerMode === "poll" ? "Ask your community a question…" : owner ? "Share an update with your members…" : "Reply to the channel…"} className="min-h-16 w-full resize-y rounded-xl border bg-background px-3 py-2.5 text-sm" />
        {composerMode === "poll" && <div className="space-y-2">{pollOptions.map((option, index) => <div key={index} className="flex gap-2"><input value={option} onChange={(e) => setPollOptions((current) => current.map((value, i) => i === index ? e.target.value : value))} maxLength={100} placeholder={"Option " + (index + 1)} className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm" />{pollOptions.length > 2 && <Button type="button" size="sm" variant="ghost" onClick={() => setPollOptions((current) => current.filter((_, i) => i !== index))}>Remove</Button>}</div>)}{pollOptions.length < 6 && <Button type="button" size="sm" variant="outline" onClick={() => setPollOptions((current) => [...current, ""])}>Add option</Button>}</div>}
        <div className="flex justify-end"><Button type="submit" disabled={sending || !body.trim() || composerMode === "poll" && pollOptions.filter((option) => option.trim()).length < 2}><Send className="mr-1.5 h-4 w-4" />{sending ? "Publishing…" : composerMode === "poll" ? "Publish poll" : owner ? "Publish update" : "Reply"}</Button></div>
      </form> : <p className="rounded-xl border p-3 text-center text-xs text-muted-foreground">Member replies are off. The creator can enable them in Channel settings.</p>}
    </>}
  </main>;
}
