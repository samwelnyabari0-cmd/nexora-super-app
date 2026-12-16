import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type ChannelSummary = { id: string; owner_id: string; name: string; description: string; avatar_url: string | null; avatar_icon: string | null; is_public: boolean };

export function ProfileChannelPill({ profileId }: { profileId: string }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [channel, setChannel] = useState<ChannelSummary | null>(null);
  const [joined, setJoined] = useState(false);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await (supabase as any).from("channels")
        .select("id,owner_id,name,description,avatar_url,avatar_icon,is_public")
        .eq("owner_id", profileId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) console.warn("Could not load creator channel:", error.message);
      if (!active) return;
      setChannel(data ?? null);
      if (data && user?.id) {
        const { data: membership, error: memberError } = await (supabase as any).from("channel_members")
          .select("channel_id").eq("channel_id", data.id).eq("user_id", user.id).maybeSingle();
        if (memberError) console.warn("Could not check channel membership:", memberError.message);
        if (active) setJoined(Boolean(membership) || data.owner_id === user.id);
      } else if (active) setJoined(false);
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [profileId, user?.id]);

  if (loading) return null;
  if (!channel) return user?.id === profileId ? <Link to="/channels" className="inline-flex items-center gap-2 self-start rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-semibold text-violet-300"><span className="grid h-7 w-7 place-items-center rounded-lg bg-violet-500/20 text-base">✨</span><span className="truncate">Create your broadcast channel</span></Link> : null;
  const isOwner = user?.id === channel.owner_id;
  const openChannel = () => void navigate({ to: "/channels/$channelId", params: { channelId: channel.id } });
  const join = async () => {
    if (!user?.id) { toast.error("Sign in to join this channel."); return; }
    setJoining(true);
    const { error } = await (supabase as any).rpc("join_channel_with_invite", { p_channel_id: channel.id, p_invite_code: null });
    setJoining(false);
    if (error) { toast.error(error.message || "Could not join channel."); return; }
    setJoined(true);
    toast.success("You joined " + channel.name + ".");
    openChannel();
  };

  return <div className="flex min-w-0 items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5">
    <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-lg bg-violet-500/20 text-violet-300">{channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span>{channel.avatar_icon || "✨"}</span>}</span>
    <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{channel.name}</span><span className="block truncate text-[10px] text-muted-foreground">{channel.description || "Broadcast updates"}</span></span>
    {isOwner || joined ? <ButtonlessAction label={isOwner ? "Manage" : "Joined"} onClick={openChannel} /> : <button type="button" onClick={() => void join()} disabled={joining} className="shrink-0 rounded-full bg-violet-600 px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-60">{joining ? "Joining…" : "Join"}</button>}
  </div>;
}

function ButtonlessAction({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="shrink-0 rounded-full border border-violet-400/30 px-2.5 py-1 text-[10px] font-semibold text-violet-300">{label}</button>;
}
