import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Copy, FileText, Globe, Lock, Megaphone, Send, Share2, Trash2, Users, Settings2, BarChart3, X, Pencil, Info, ImagePlus, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { enablePushNotifications } from "@/lib/push";
import { createR2ChannelMediaPlaybackUrls, createPublicR2ChannelMediaPlaybackUrls } from "@/lib/r2-media.functions";
import { releaseChannelMediaObject, uploadR2ChannelMediaFile, type ChannelMediaType } from "@/lib/media-upload";
import { VoiceNotePlayer } from "@/components/nexora/VoiceNotePlayer";
import { MessageAttachment } from "@/components/nexora/MessageAttachment";

type Channel = { id: string; owner_id: string; name: string; description: string; avatar_url: string | null; avatar_icon: string | null; is_public: boolean; allow_member_replies: boolean; created_at: string };
type Message = { id: string; channel_id: string; sender_id: string; body: string; post_id?: string | null; author_handle?: string | null; product_tags?: { name: string; price?: string; currency?: "KES" | "USD"; url?: string }[]; media_url: string | null; media_storage_provider?: string | null; media_storage_key?: string | null; media_content_type?: string | null; media_type?: ChannelMediaType | null; media_playback_url?: string | null; message_type: "update" | "poll"; poll_options: string[] | null; created_at: string };
type Vote = { id: string; message_id: string; user_id: string; option_index: number };
type Reaction = { id: string; message_id: string; user_id: string; emoji: string };
type SeenInsight = { message_id: string; seen_count: number; member_count: number };
type PendingMedia = { key: string; contentType: string; mediaType: ChannelMediaType; previewUrl: string; size: number };

const REACTIONS = ["❤️", "👏", "😂", "🔥", "💯"];

export function ChannelDetail({ channelId, invite = "", onBack }: { channelId: string; invite?: string; onBack: () => void }) {
  const confirm = useNexoraConfirm();
  const { user } = useSession();
  const getChannelMediaPlaybackUrls = useServerFn(createR2ChannelMediaPlaybackUrls);
  const getPublicChannelMediaPlaybackUrls = useServerFn(createPublicR2ChannelMediaPlaybackUrls);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [role, setRole] = useState("member");
  const [messages, setMessages] = useState<Message[]>([]);
  const [votes, setVotes] = useState<Vote[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [seenInsights, setSeenInsights] = useState<SeenInsight[]>([]);
  const [body, setBody] = useState("");
  const [pendingMedia, setPendingMedia] = useState<PendingMedia | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelRecordingRef = useRef(false);
  const committedMediaKeyRef = useRef<string | null>(null);
  const releasedMediaKeyRef = useRef<string | null>(null);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [composerMode, setComposerMode] = useState<"update" | "poll">("update");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [liveStatus, setLiveStatus] = useState("CONNECTING");
  const [realtimeRetry, setRealtimeRetry] = useState(0);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const owner = Boolean(user?.id && channel?.owner_id === user.id);
  const canPost = owner || role === "moderator" || Boolean(channel?.allow_member_replies && joined);
  const canViewUpdates = joined || Boolean(channel?.is_public);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).from("channels")
      .select("id,owner_id,name,description,avatar_url,avatar_icon,is_public,allow_member_replies,created_at")
      .eq("id", channelId).maybeSingle();
    if (error || !data) { toast.error(error?.message ?? "Channel not found or unavailable."); setLoading(false); return; }
    setChannel(data as Channel);
    const { data: member, error: memberError } = user?.id
      ? await (supabase as any).from("channel_members").select("role,muted,push_enabled").eq("channel_id", channelId).eq("user_id", user.id).maybeSingle()
      : { data: null, error: null };
    if (memberError) toast.error("Membership could not be checked: " + memberError.message);
    const isOwner = Boolean(user?.id && data.owner_id === user.id);
    const isMember = Boolean(member) || isOwner;
    setJoined(isMember);
    setRole(isOwner ? "owner" : member?.role ?? "member");
    setMuted(Boolean(member?.muted));
    setPushEnabled(Boolean(member?.push_enabled));
    if (user?.id && !isMember && invite) {
      const { error: joinError } = await (supabase as any).rpc("join_channel_with_invite", { p_channel_id: channelId, p_invite_code: invite });
      if (!joinError) { setJoined(true); setRole("member"); }
      else toast.error(joinError.message);
    }
    setLoading(false);
  }, [channelId, user?.id, invite]);

  const loadMessages = useCallback(async () => {
    const { data, error } = await (supabase as any).from("channel_messages")
      .select("id,channel_id,sender_id,body,post_id,media_url,media_storage_provider,media_storage_key,media_content_type,media_type,message_type,poll_options,created_at")
      .eq("channel_id", channelId).order("created_at", { ascending: true }).limit(250);
    if (error) { toast.error("Channel posts could not be loaded: " + error.message); return; }
    const rows = (data ?? []) as Message[];
    const linkedPostIds = [...new Set(rows.flatMap((row) => row.post_id ? [row.post_id] : []))];
    const productTagsByPost = new Map<string, { name: string; price?: string; currency?: "KES" | "USD"; url?: string }[]>();
    if (linkedPostIds.length) {
      const { data: linkedPosts, error: linkedPostsError } = await (supabase as any).from("user_media_posts").select("id,product_tags").in("id", linkedPostIds);
      if (!linkedPostsError) (linkedPosts ?? []).forEach((post: { id: string; product_tags: unknown }) => { productTagsByPost.set(post.id, Array.isArray(post.product_tags) ? post.product_tags as { name: string; price?: string; currency?: "KES" | "USD"; url?: string }[] : []); });
    }
    const postAuthorIds = [...new Set(rows.filter((row) => row.post_id).map((row) => row.sender_id))];
    const authorById = new Map<string, string>();
    if (user?.id && postAuthorIds.length) {
      const { data: authors, error: authorsError } = await (supabase as any).rpc("get_post_author_profiles", { target_user_ids: postAuthorIds });
      if (!authorsError) (authors ?? []).forEach((author: { id: string; handle: string | null }) => { if (author.handle) authorById.set(author.id, author.handle); });
    }
    const mediaRows = rows.filter((row) => row.media_storage_key);
    const signedById = new Map<string, string | null>();
    if (mediaRows.length) {
      try {
        const getPlaybackUrls = user?.id ? getChannelMediaPlaybackUrls : getPublicChannelMediaPlaybackUrls;
        for (let offset = 0; offset < mediaRows.length; offset += 50) {
          const batch = await getPlaybackUrls({
            data: { messageIds: mediaRows.slice(offset, offset + 50).map((row) => row.id) },
          });
          batch.media.forEach((item) => signedById.set(item.messageId, item.url));
        }
      } catch (mediaError) {
        console.warn("[NEXORA channel media] Playback signing failed", mediaError);
      }
    }
    const rowsWithPlayback = rows.map((row) => ({
      ...row,
      author_handle: authorById.get(row.sender_id) ?? null,
      product_tags: row.post_id ? productTagsByPost.get(row.post_id) ?? [] : [],
      media_playback_url: row.media_storage_key ? signedById.get(row.id) ?? null : null,
    }));
    setMessages(rowsWithPlayback);
    const ids = rows.map((row) => row.id);
    if (!ids.length) { setVotes([]); setReactions([]); setSeenInsights([]); return; }
    const [voteResult, reactionResult, seenResult] = await Promise.all([
      (supabase as any).from("channel_poll_votes").select("id,message_id,user_id,option_index").in("message_id", ids),
      (supabase as any).from("channel_message_reactions").select("id,message_id,user_id,emoji").in("message_id", ids),
      owner ? (supabase as any).rpc("get_channel_message_seen_counts", { p_channel_id: channelId }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (!voteResult.error) setVotes((voteResult.data ?? []) as Vote[]);
    if (!reactionResult.error) setReactions((reactionResult.data ?? []) as Reaction[]);
    if (!seenResult.error) setSeenInsights((seenResult.data ?? []) as SeenInsight[]);
  }, [channelId, owner, user?.id, getChannelMediaPlaybackUrls, getPublicChannelMediaPlaybackUrls]);

  useEffect(() => { setLoading(true); void load(); }, [load]);
  useEffect(() => {
    if (!canViewUpdates) return;
    if (joined && user?.id) void (supabase as any).rpc("mark_channel_read", { p_channel_id: channelId });
    void loadMessages();
    // Postgres Changes uses a public topic; private:true requires separate realtime.messages authorization policies.
    const realtime = supabase.channel("nexora-channel-" + channelId)
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_messages", filter: "channel_id=eq." + channelId }, () => void loadMessages())
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_poll_votes" }, () => void loadMessages())
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_message_reactions" }, () => void loadMessages())
      .subscribe((status) => {
        setLiveStatus(status);
        if (status === "SUBSCRIBED") void loadMessages();
      });
    return () => { void supabase.removeChannel(realtime); };
  }, [channelId, canViewUpdates, joined, user?.id, loadMessages, realtimeRetry]);
  useEffect(() => {
    const stream = streamRef.current;
    if (stream) stream.scrollTo({ top: stream.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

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
    if (!canPost || sending || !user?.id) return;
    if (composerMode === "poll" && (!clean || pendingMedia || options.length < 2 || options.length > 6)) { toast.error("A poll needs a question and 2 to 6 answer options, without attachments."); return; }
    if (composerMode === "update" && !clean && !pendingMedia) return;
    setSending(true);
    const { data: inserted, error } = await (supabase as any).from("channel_messages").insert({
      channel_id: channelId,
      sender_id: user.id,
      body: clean || (pendingMedia?.mediaType === "audio" ? "Voice message" : "Media attachment"),
      message_type: composerMode,
      poll_options: composerMode === "poll" ? options : null,
      media_storage_provider: pendingMedia ? "r2" : null,
      media_storage_key: pendingMedia?.key ?? null,
      media_content_type: pendingMedia?.contentType ?? null,
      media_type: pendingMedia?.mediaType ?? null,
    }).select("id").single();
    setSending(false);
    if (error) { toast.error("Could not publish: " + error.message); return; }
    if (pendingMedia) {
      committedMediaKeyRef.current = pendingMedia.key;
      URL.revokeObjectURL(pendingMedia.previewUrl);
      setPendingMedia(null);
      setUploadProgress(null);
    }
    if (inserted?.id) {
      void (async () => {
        const { data: session } = await supabase.auth.getSession();
        const token = session.session?.access_token;
        if (!token) return;
        try {
          await fetch("/api/channel-push", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ messageId: inserted.id }),
          });
        } catch (pushError) {
          console.warn("[NEXORA channel push] Delivery request failed", pushError);
        }
      })();
    }
    setBody(""); setPollOptions(["", ""]); setComposerMode("update");
    toast.success(composerMode === "poll" ? "Poll published." : "Update published.");
    void loadMessages();
  };

  const clearPendingMedia = async () => {
    if (!pendingMedia) return;
    const current = pendingMedia;
    releasedMediaKeyRef.current = current.key;
    setPendingMedia(null);
    setUploadProgress(null);
    URL.revokeObjectURL(current.previewUrl);
    await releaseChannelMediaObject(current.key).catch(() => undefined);
  };

  const uploadChannelAttachment = async (file: File) => {
    if (!canPost || composerMode !== "update" || uploadProgress !== null) return;
    if (pendingMedia) await clearPendingMedia();
    setUploadProgress(0);
    try {
      const uploaded = await uploadR2ChannelMediaFile(channelId, file, (loaded, total) => {
        setUploadProgress(Math.min(99, Math.round((loaded / Math.max(total, 1)) * 100)));
      });
      const previewUrl = URL.createObjectURL(file);
      setPendingMedia({ key: uploaded.key, contentType: uploaded.contentType, mediaType: uploaded.mediaType, previewUrl, size: uploaded.size });
      setUploadProgress(100);
      toast.success(uploaded.mediaType === "audio" ? "Voice recording uploaded securely." : "Attachment uploaded securely.");
    } catch (error) {
      setUploadProgress(null);
      toast.error(error instanceof Error ? error.message : "Channel media upload failed.");
    }
  };

  const handleAttachmentChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void uploadChannelAttachment(file);
  };

  const startVoiceRecording = async () => {
    if (!canPost || recording || uploadProgress !== null) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Voice recording is not supported by this browser. Try the latest Chrome or Safari.");
      return;
    }
    try {
      if (pendingMedia) await clearPendingMedia();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      cancelRecordingRef.current = false;
      const candidates = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size > 0) recordingChunksRef.current.push(event.data); };
      recorder.onerror = () => {
        if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
        toast.error("Voice recording failed. Check microphone permissions and try again.");
      };
      recorder.onstop = () => {
        if (cancelRecordingRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          recordingStreamRef.current = null;
          return;
        }
        if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(recordingChunksRef.current, { type });
        if (!blob.size) { toast.error("No audio was recorded."); return; }
        const extension = type.startsWith("audio/mp4") ? "m4a" : type.startsWith("audio/ogg") ? "ogg" : "webm";
        const file = new File([blob], "nexora-voice-message." + extension, { type });
        void uploadChannelAttachment(file);
      };
      recorder.start();
      setRecording(true);
      recordingTimeoutRef.current = setTimeout(() => {
        if (recorder.state !== "inactive") {
          toast.info("Voice note reached the 5-minute limit.");
          recorder.stop();
        }
      }, 5 * 60 * 1000);
    } catch (error) {
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
      setRecording(false);
      toast.error(error instanceof Error ? error.message : "Microphone access was denied.");
    }
  };

  const stopVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  useEffect(() => {
    const current = pendingMedia;
    return () => {
      if (!current) return;
      URL.revokeObjectURL(current.previewUrl);
      if (committedMediaKeyRef.current !== current.key && releasedMediaKeyRef.current !== current.key) {
        releasedMediaKeyRef.current = current.key;
        void releaseChannelMediaObject(current.key).catch(() => undefined);
      }
    };
  }, [pendingMedia]);

  useEffect(() => () => {
    cancelRecordingRef.current = true;
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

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

  const deleteMessage = async (message: Message) => {
    if (!user?.id || deletingMessageId) return;
    if (message.sender_id !== user.id && !owner) return;
    if (!(await confirm({ title: "Delete this channel update?", description: "This also removes its poll votes and reactions. This action cannot be undone.", confirmLabel: "Delete update" }))) return;
    setDeletingMessageId(message.id);
    const { error } = await (supabase as any).from("channel_messages").delete().eq("id", message.id).eq("channel_id", channelId);
    setDeletingMessageId(null);
    if (error) { toast.error("Message could not be deleted: " + error.message); return; }
    setMessages((current) => current.filter((item) => item.id !== message.id));
    setVotes((current) => current.filter((item) => item.message_id !== message.id));
    setReactions((current) => current.filter((item) => item.message_id !== message.id));
    toast.success("Channel update deleted.");
  };

  const toggleVisibility = async () => {
    if (!owner || !channel || savingSettings) return;
    const nextValue = !channel.is_public;
    if (!nextValue && !(await confirm({ title: "Make this channel private?", description: "New visitors will need an invitation. Existing members keep their access.", confirmLabel: "Make private" }))) return;
    setSavingSettings(true);
    const { error } = await (supabase as any).from("channels").update({ is_public: nextValue }).eq("id", channel.id).eq("owner_id", user?.id);
    setSavingSettings(false);
    if (error) { toast.error("Channel visibility could not be changed: " + error.message); return; }
    setChannel({ ...channel, is_public: nextValue });
    toast.success(nextValue ? "Channel is now public." : "Channel is now private.");
  };

  const toggleMute = async () => {
    if (!user?.id || !joined || savingSettings) return;
    setSavingSettings(true);
    const nextValue = !muted;
    const { error } = await (supabase as any).from("channel_members").update({ muted: nextValue }).eq("channel_id", channelId).eq("user_id", user.id);
    setSavingSettings(false);
    if (error) { toast.error("Notification preference could not be saved: " + error.message); return; }
    setMuted(nextValue);
    toast.success(nextValue ? "Channel notifications muted." : "Channel notifications enabled.");
  };

  const togglePushNotifications = async () => {
    if (!user?.id || !joined || savingSettings) return;
    setSavingSettings(true);
    try {
      if (!pushEnabled) {
        // Request permission only after the member explicitly taps Enable.
        await enablePushNotifications(user.id);
      }
      const nextValue = !pushEnabled;
      const { error } = await (supabase as any).from("channel_members")
        .update({ push_enabled: nextValue }).eq("channel_id", channelId).eq("user_id", user.id);
      if (error) throw error;
      setPushEnabled(nextValue);
      toast.success(nextValue ? "Browser push notifications enabled for this channel." : "Browser push notifications disabled for this channel.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update browser notification settings.");
    } finally {
      setSavingSettings(false);
    }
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
    const confirmed = await confirm({ title: `Delete “${channel.name}”?`, description: "This permanently removes all members, messages and channel data. This action cannot be undone.", confirmLabel: "Delete channel" });
    if (!confirmed) return;
    setDeleting(true);
    const { error } = await (supabase as any).from("channels").delete().eq("id", channel.id).eq("owner_id", user?.id);
    setDeleting(false);
    if (error) { toast.error("Channel could not be deleted: " + error.message); return; }
    toast.success("Channel deleted successfully.");
    onBack();
  };

  const saveChannelDetails = async () => {
    if (!owner || !channel || savingSettings) return;
    const name = editName.trim();
    const description = editDescription.trim();
    if (name.length < 2 || name.length > 60) { toast.error("Channel name must be 2–60 characters."); return; }
    if (description.length > 240) { toast.error("Description must be 240 characters or fewer."); return; }
    setSavingSettings(true);
    const { error } = await (supabase as any).from("channels")
      .update({ name, description }).eq("id", channel.id).eq("owner_id", user?.id);
    setSavingSettings(false);
    if (error) { toast.error("Channel details could not be saved: " + error.message); return; }
    setChannel({ ...channel, name, description });
    setDetailsOpen(false);
    toast.success("Channel details updated.");
  };

  const shareChannel = async () => {
    if (!channel) return;
    const url = window.location.origin + "/channels/" + channel.id;
    const shareData = { title: channel.name + " on Nexora", text: channel.description || "Follow this creator channel on Nexora.", url };
    try {
      if (navigator.share) await navigator.share(shareData);
      else { await navigator.clipboard.writeText(url); toast.success("Channel link copied."); }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") toast.error("Could not share this channel.");
    }
  };

  const copyChannelLink = async () => {
    if (!channel) return;
    if (!channel.is_public) { await copyInvite(); return; }
    const url = window.location.origin + "/channels/" + channel.id;
    try { await navigator.clipboard.writeText(url); toast.success("Channel link copied."); }
    catch { setInviteUrl(url); toast.info("Channel link is shown below. Copy it manually."); }
  };

  const shareUpdateToStory = (message: Message) => {
    if (!owner || message.message_type !== "update") return;
    const params = new URLSearchParams({
      channelUpdate: message.body,
      channelName: channel?.name ?? "Broadcast Channel",
      channelId,
      messageId: message.id,
    });
    window.location.assign("/stories/create?" + params.toString());
  };

  const copyInvite = async () => {
    const { data, error } = await (supabase as any).rpc("get_channel_invite_code", { p_channel_id: channelId });
    if (error || !data) { toast.error(error?.message ?? "Could not create an invite link."); return; }
    const url = window.location.origin + "/channels/" + channelId + "?invite=" + encodeURIComponent(data);
    setInviteUrl(url);
    try { await navigator.clipboard.writeText(url); toast.success("Invite link copied."); }
    catch { toast.info("Invite link is ready below. Copy it manually."); }
  };

  if (loading) return <main className="mx-auto flex h-dvh max-w-2xl items-center justify-center px-5 pb-24 text-sm text-muted-foreground">Loading channel…</main>;
  if (!channel) return <main className="mx-auto flex h-dvh max-w-2xl flex-col items-start px-5 pt-5 pb-24"><p>Channel unavailable.</p><Button asChild variant="outline" className="mt-3"><button type="button" onClick={onBack}>Back to channels</button></Button></main>;

  return <main className="fixed inset-x-0 top-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 mx-auto flex min-h-0 w-full max-w-2xl flex-col gap-2 overflow-hidden overscroll-none px-3 pt-2">
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border/70 pb-2">
      <button type="button" onClick={onBack} className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-muted" aria-label="Back to channels"><ArrowLeft className="h-4 w-4" /></button>
      <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/15 text-violet-400">{channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="text-base">{channel.avatar_icon || "📣"}</span>}</div>
      <div className="min-w-0 flex-1 leading-tight">
        <h1 className="truncate text-sm font-bold">{channel.name}</h1>
        <p className="truncate text-[10px] text-muted-foreground">{channel.is_public ? "Public" : "Private"} · {channel.allow_member_replies ? "Replies enabled" : "Creator-only updates"}</p>
      </div>
      {(owner || joined) && <button type="button" onClick={() => setSettingsOpen(true)} aria-label="Channel settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted/70 text-muted-foreground hover:bg-muted"><Settings2 className="h-4 w-4" /></button>}
      {owner && <button type="button" onClick={() => void deleteChannel()} aria-label="Delete channel" disabled={deleting} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-destructive/10"><Trash2 className="h-4 w-4 text-destructive" /></button>}
    </header>

    <section className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-violet-500/20 bg-gradient-to-br from-violet-600/10 via-fuchsia-500/5 to-background px-3 py-2.5 text-left">
      <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-violet-400/30 bg-violet-500/15 text-2xl shadow-sm shadow-violet-950/10">
        {channel.avatar_url ? <img src={channel.avatar_url} alt="" className="h-full w-full object-cover" /> : <span>{channel.avatar_icon || "📣"}</span>}
      </div>
      <div className="min-w-0 flex-1">
      <h2 className="text-sm font-extrabold tracking-tight">{channel.name}</h2>
      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{channel.description || "Creator updates and community announcements on Nexora."}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">{channel.is_public ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}{channel.is_public ? "Public channel" : "Private channel"}</span>
        <span>·</span><span>{channel.allow_member_replies ? "Member replies on" : "Creator updates"}</span>
        {owner && <><span>·</span><span className="text-emerald-500">Your channel</span></>}
      </div>
      </div>
      <div className="mt-2 flex w-full flex-wrap items-center justify-start gap-1.5">
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => void copyChannelLink()}><Copy className="mr-1.5 h-3.5 w-3.5" />Copy link</Button>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => void shareChannel()}><Share2 className="mr-1.5 h-3.5 w-3.5" />Share</Button>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => { setEditName(channel.name); setEditDescription(channel.description); setDetailsOpen(true); }}><Info className="mr-1.5 h-3.5 w-3.5" />Details</Button>
        {owner && <Button type="button" size="sm" className="h-7 px-2 text-[10px]" onClick={() => { setEditName(channel.name); setEditDescription(channel.description); setDetailsOpen(true); }}><Pencil className="mr-1.5 h-3.5 w-3.5" />Rename</Button>}
      </div>
      {inviteUrl && <p className="mt-2 break-all text-[10px] text-muted-foreground">{inviteUrl}</p>}
    </section>

    {!canViewUpdates ? <section className="shrink-0 rounded-2xl border bg-card p-5 text-center"><Users className="mx-auto mb-2 h-8 w-8 text-violet-400" /><h2 className="font-semibold">Join this channel</h2><p className="mt-1 text-xs text-muted-foreground">Join to receive creator updates and participate where replies are enabled.</p><Button className="mt-4" onClick={() => void join()} disabled={!user || !channel.is_public && !invite}>{channel.is_public ? "Join channel" : "Use invitation link"}</Button></section> : <>
      <section ref={streamRef} className="min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border bg-card/50 p-2.5" aria-label="Channel updates">
        {liveStatus !== "SUBSCRIBED" && <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-[10px] text-muted-foreground"><span>{liveStatus === "CHANNEL_ERROR" || liveStatus === "TIMED_OUT" ? "Live updates are offline. Your feed can still refresh manually." : "Connecting live updates…"}</span><button type="button" className="shrink-0 font-semibold text-violet-400" onClick={() => { setLiveStatus("CONNECTING"); setRealtimeRetry((value) => value + 1); void loadMessages(); }}>Retry</button></div>}
        {messages.length ? messages.map((message) => {
          const messageVotes = votes.filter((vote) => vote.message_id === message.id);
          const myVote = messageVotes.find((vote) => vote.user_id === user?.id);
          const totalVotes = messageVotes.length;
          return <article key={message.id} className={"max-w-[96%] rounded-2xl border px-3 py-2.5 " + (message.sender_id === user?.id ? "ml-auto rounded-tr-sm border-violet-500/20 bg-violet-600/10" : "rounded-tl-sm bg-muted/50")}>
            <p className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold text-violet-400">{message.message_type === "poll" ? <><BarChart3 className="h-3 w-3" />Poll</> : <><Megaphone className="h-3 w-3" />Channel update</>}</p>
            {message.body && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p>}
            {message.post_id && message.author_handle && <a href={"/profile/" + encodeURIComponent(message.author_handle) + "?post=" + encodeURIComponent(message.post_id)} className="mt-2 inline-flex rounded-lg border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-[11px] font-semibold text-violet-300">Open shared post</a>}
            {message.product_tags?.map((product, index) => <div key={message.id + "-product-" + index} className="mt-2 rounded-lg border border-violet-400/20 bg-violet-500/[.06] p-2"><p className="text-[9px] font-bold uppercase tracking-wide text-violet-300">Product details</p><p className="mt-0.5 text-xs font-semibold">{product.name}</p>{product.price && <p className="text-[10px] text-muted-foreground">{product.currency ?? "KES"} {product.price}</p>}{product.url && product.url.startsWith("https://") && <a href={product.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] font-semibold text-cyan-300 underline">View product</a>}</div>)}
            {message.media_type === "image" && (message.media_playback_url ? <MessageAttachment url={message.media_playback_url} fileName="Channel image" mimeType={message.media_content_type ?? "image/jpeg"} /> : <p className="mt-2 rounded-lg bg-muted p-3 text-[10px] text-muted-foreground">Image unavailable</p>)}
            {message.media_type === "video" && (message.media_playback_url ? <MessageAttachment url={message.media_playback_url} fileName="Channel video.mp4" mimeType={message.media_content_type ?? "video/mp4"} /> : <p className="mt-2 rounded-lg bg-muted p-3 text-[10px] text-muted-foreground">Video unavailable</p>)}
            {message.media_type === "audio" && (message.media_playback_url ? <div className="mt-2"><VoiceNotePlayer src={message.media_playback_url} mine={message.sender_id === user?.id} /></div> : <p className="mt-2 rounded-lg bg-muted p-3 text-[10px] text-muted-foreground">Voice message unavailable</p>)}
            {message.message_type === "poll" && <div className="mt-2 space-y-1">{(message.poll_options ?? []).map((option, index) => {
              const count = messageVotes.filter((vote) => vote.option_index === index).length;
              const percent = totalVotes ? Math.round(count / totalVotes * 100) : 0;
              return <button key={index} type="button" onClick={() => void vote(message, index)} disabled={!joined} aria-pressed={myVote?.option_index === index} title={!joined ? "Join this channel to vote" : myVote?.option_index === index ? "Your vote — tap another option to change it" : "Vote for this option"} className={"w-full rounded-xl border px-3 py-2 text-left text-[11px] transition-colors " + (myVote?.option_index === index ? "border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/20" : "bg-background hover:border-violet-500/50")}><span className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{option}</span>{myVote?.option_index === index && <span className="shrink-0 rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-400">YOUR VOTE</span>}</span><span className="shrink-0 tabular-nums font-semibold">{count} · {percent}%</span></span><span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-violet-500 transition-[width] duration-300" style={{ width: percent + "%" }} /></span></button>;
            })}<p className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span>{totalVotes} {totalVotes === 1 ? "vote" : "votes"}{myVote ? " · Your vote is saved" : joined ? " · Choose an option" : " · Join to vote"}</span>{myVote && <span className="font-medium text-violet-400">Change vote anytime</span>}</p></div>}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                {REACTIONS.map((emoji) => { const count = reactions.filter((reaction) => reaction.message_id === message.id && reaction.emoji === emoji).length; const mine = reactions.some((reaction) => reaction.message_id === message.id && reaction.user_id === user?.id && reaction.emoji === emoji); return <button key={emoji} type="button" onClick={() => void react(message.id, emoji)} disabled={!joined} title={!joined ? "Join this channel to react" : "React"} aria-pressed={mine} className={"inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] " + (mine ? "border-violet-500 bg-violet-500/10" : "border-border/60 bg-background/70")}>{emoji}{count > 0 ? " " + count : ""}</button>; })}
              </div>
              <div className="flex shrink-0 items-center gap-1">{owner && message.message_type === "update" && <button type="button" aria-label="Share update to Story" title="Share to Story" onClick={() => shareUpdateToStory(message)} className="inline-flex h-6 items-center gap-1 rounded-full px-1.5 text-[9px] font-semibold text-violet-400 hover:bg-violet-500/10"><Share2 className="h-3 w-3" />Story</button>}<time className="text-[9px] text-muted-foreground">{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>{owner && <span className="text-[9px] text-muted-foreground">{seenInsights.find((item) => item.message_id === message.id)?.seen_count ?? 0}/{seenInsights.find((item) => item.message_id === message.id)?.member_count ?? 0} seen</span>}{(owner || message.sender_id === user?.id) && <button type="button" aria-label="Delete update" title="Delete update" disabled={deletingMessageId === message.id} onClick={() => void deleteMessage(message)} className="grid h-6 w-6 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><Trash2 className="h-3 w-3" /></button>}</div>
            </div>
          </article>;
        }) : <div className="grid min-h-full place-content-center py-8 text-center"><Megaphone className="mx-auto mb-2 h-7 w-7 text-muted-foreground" /><p className="text-sm font-medium">No updates yet</p><p className="mt-1 text-xs text-muted-foreground">{owner ? "Publish your first update or poll below." : "The creator's posts will appear here."}</p></div>}
      </section>
      {canPost ? <form onSubmit={(event) => void send(event)} className="shrink-0 space-y-1.5 border-t border-border/70 bg-background/95 pt-2">
        <div className="flex items-center gap-1.5">
          <button type="button" aria-pressed={composerMode === "update"} onClick={() => setComposerMode("update")} className={"rounded-full px-3 py-1 text-[11px] font-semibold " + (composerMode === "update" ? "bg-violet-600 text-white" : "bg-muted text-muted-foreground")}><Megaphone className="mr-1 inline h-3 w-3" />Update</button>
          <button type="button" aria-pressed={composerMode === "poll"} onClick={() => setComposerMode("poll")} disabled={Boolean(pendingMedia) || uploadProgress !== null || recording} className={"rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-40 " + (composerMode === "poll" ? "bg-violet-600 text-white" : "bg-muted text-muted-foreground")}><BarChart3 className="mr-1 inline h-3 w-3" />Poll</button>
        </div>
        {composerMode === "poll" && <div className="grid grid-cols-2 gap-1.5">{pollOptions.map((option, index) => <div key={index} className="flex min-w-0 gap-1"><input value={option} onChange={(e) => setPollOptions((current) => current.map((value, i) => i === index ? e.target.value : value))} maxLength={100} placeholder={"Option " + (index + 1)} className="min-w-0 w-full rounded-lg border bg-card px-2 py-1.5 text-[11px]" />{pollOptions.length > 2 && <button type="button" aria-label={"Remove option " + (index + 1)} onClick={() => setPollOptions((current) => current.filter((_, i) => i !== index))} className="px-1 text-xs text-muted-foreground">×</button>}</div>)}{pollOptions.length < 6 && <button type="button" onClick={() => setPollOptions((current) => [...current, ""])} className="col-span-2 text-left text-[10px] text-violet-400">+ Add poll option</button>}</div>}
        {composerMode === "update" && <div className="flex items-center gap-2">
          <input ref={fileInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleAttachmentChange} />
          <input ref={documentInputRef} type="file" className="hidden" aria-label="Choose a channel file" onChange={handleAttachmentChange} />
          <Button type="button" size="sm" variant="outline" className="h-8 text-[10px]" disabled={uploadProgress !== null || recording} onClick={() => fileInputRef.current?.click()}><ImagePlus className="mr-1 h-3.5 w-3.5" />Gallery / Photos</Button>
          <Button type="button" size="sm" variant="outline" className="h-8 text-[10px]" disabled={uploadProgress !== null || recording} onClick={() => documentInputRef.current?.click()}><FileText className="mr-1 h-3.5 w-3.5" />Files</Button>
          {!recording ? <Button type="button" size="sm" variant="outline" className="h-8 text-[10px]" disabled={uploadProgress !== null} onClick={() => void startVoiceRecording()}><Mic className="mr-1 h-3.5 w-3.5" />Record voice</Button> : <Button type="button" size="sm" variant="destructive" className="h-8 text-[10px]" onClick={stopVoiceRecording}><Square className="mr-1 h-3 w-3" />Stop recording</Button>}
          {recording && <span className="flex items-center gap-1 text-[10px] text-rose-500"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />Recording</span>}
        </div>}
        {uploadProgress !== null && <div className="space-y-1 text-[10px] text-muted-foreground"><div className="flex items-center justify-between"><span>{uploadProgress === 100 ? "Upload verified" : "Uploading securely…"}</span><span>{uploadProgress}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: uploadProgress + "%" }} /></div></div>}
        {pendingMedia && <div className="flex items-center gap-2 rounded-xl border bg-muted/40 p-2">
          {pendingMedia.mediaType === "image" ? <img src={pendingMedia.previewUrl} alt="Attachment preview" className="h-14 w-14 rounded-lg object-cover" /> : pendingMedia.mediaType === "video" ? <video src={pendingMedia.previewUrl} className="h-14 w-20 rounded-lg object-cover" muted playsInline /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-violet-500/10 text-violet-400"><Mic className="h-5 w-5" /></span>}
          <div className="min-w-0 flex-1"><p className="text-xs font-medium">{pendingMedia.mediaType === "audio" ? "Voice message" : pendingMedia.mediaType === "video" ? "Video attachment" : "Photo attachment"}</p><p className="text-[10px] text-muted-foreground">{(pendingMedia.size / (1024 * 1024)).toFixed(1)} MB · Securely uploaded</p></div>
          <button type="button" aria-label="Remove attachment" onClick={() => void clearPendingMedia()} className="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>}
        <div className="flex items-end gap-2">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} maxLength={4000} placeholder={composerMode === "poll" ? "Ask your members a question…" : owner ? "Share an update with your members…" : "Reply to the channel…"} className="max-h-24 min-h-10 min-w-0 flex-1 resize-none rounded-2xl border bg-card px-3 py-2.5 text-xs leading-4" />
          <Button type="submit" size="icon" aria-label="Publish update" className="h-10 w-10 shrink-0 rounded-full" disabled={sending || uploadProgress !== null && uploadProgress !== 100 || !body.trim() && !pendingMedia || composerMode === "poll" && pollOptions.filter((option) => option.trim()).length < 2}><Send className="h-4 w-4" /></Button>
        </div>
        {sending && <p className="text-[10px] text-muted-foreground">Publishing…</p>}
      </form> : <p className="shrink-0 rounded-xl border p-2 text-center text-[11px] text-muted-foreground">Member replies are off. The creator can enable them in Channel settings.</p>}
    </>}

    {detailsOpen && <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/70 p-0" role="presentation" onClick={() => setDetailsOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="channel-details-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-2xl space-y-3 rounded-t-2xl border border-border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center justify-between border-b pb-3"><div><h2 id="channel-details-title" className="text-sm font-bold">Channel details</h2><p className="text-xs text-muted-foreground">Update the name and description shown to members.</p></div><button type="button" onClick={() => setDetailsOpen(false)} aria-label="Close details" className="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button></div>
        {owner ? <form onSubmit={(event) => { event.preventDefault(); void saveChannelDetails(); }} className="space-y-3">
          <label className="block text-xs font-medium">Channel name<input value={editName} onChange={(event) => setEditName(event.target.value)} minLength={2} maxLength={60} required className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 text-sm" /></label>
          <label className="block text-xs font-medium">Description<textarea value={editDescription} onChange={(event) => setEditDescription(event.target.value)} maxLength={240} rows={3} className="mt-1 w-full resize-none rounded-xl border bg-background px-3 py-2.5 text-sm" /></label>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setDetailsOpen(false)}>Cancel</Button><Button type="submit" disabled={savingSettings || editName.trim().length < 2}>{savingSettings ? "Saving…" : "Save changes"}</Button></div>
        </form> : <div className="space-y-2"><p className="text-base font-semibold">{channel.name}</p><p className="text-sm text-muted-foreground">{channel.description || "No description provided."}</p><p className="text-xs text-muted-foreground">{channel.is_public ? "Public" : "Private"} · {channel.allow_member_replies ? "Member replies enabled" : "Creator-only updates"}</p></div>}
      </section>
    </div>}

    {settingsOpen && (owner || joined) && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-0" role="presentation" onClick={() => setSettingsOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="channel-settings-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-2xl space-y-3 rounded-t-2xl border border-border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center justify-between border-b pb-3"><div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-violet-400" /><h2 id="channel-settings-title" className="text-sm font-bold">Channel settings</h2></div><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings" className="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button></div>
        <div className="flex items-center justify-between gap-3 py-1"><div><p className="text-sm font-medium">In-app channel updates</p><p className="text-xs text-muted-foreground">Choose whether this channel appears in your in-app notifications.</p></div><Button size="sm" variant={muted ? "outline" : "default"} disabled={savingSettings || !joined} onClick={() => void toggleMute()}>{savingSettings ? "Saving…" : muted ? "Muted" : "On"}</Button></div>
        <div className="flex items-center justify-between gap-3 border-t pt-3"><div className="min-w-0"><p className="text-sm font-medium">Browser push notifications</p><p className="text-xs text-muted-foreground">Receive channel updates when Nexora is closed. Your browser will ask permission only after you enable this.</p></div><Button size="sm" variant={pushEnabled ? "default" : "outline"} disabled={savingSettings || !joined || muted} onClick={() => void togglePushNotifications()}>{savingSettings ? "Saving…" : pushEnabled ? "Enabled" : "Enable"}</Button></div>
        {owner && <><div className="flex items-center justify-between gap-3 border-t pt-3"><div><p className="text-sm font-medium">Enable replies</p><p className="text-xs text-muted-foreground">Allow members to reply to your updates.</p></div><Button size="sm" variant={channel.allow_member_replies ? "default" : "outline"} disabled={savingSettings} onClick={() => void toggleReplies()}>{savingSettings ? "Saving…" : channel.allow_member_replies ? "Replies on" : "Replies off"}</Button></div>
        <div className="flex items-center justify-between gap-3 border-t pt-3"><div><p className="text-sm font-medium">Channel visibility</p><p className="text-xs text-muted-foreground">{channel.is_public ? "Public channel · updates visible to everyone" : "Private channel · invitation required for new members"}</p></div><Button size="sm" variant={channel.is_public ? "outline" : "default"} disabled={savingSettings} onClick={() => void toggleVisibility()}>{savingSettings ? "Saving…" : channel.is_public ? <><Lock className="mr-1 h-3.5 w-3.5" />Make private</> : <><Globe className="mr-1 h-3.5 w-3.5" />Make public</>}</Button></div>
        {!channel.is_public && <div className="border-t pt-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">Invite followers with your private link</p><Button size="sm" variant="outline" onClick={() => void copyInvite()}><Copy className="mr-1 h-3.5 w-3.5" />Copy invite</Button></div>{inviteUrl && <p className="mt-2 break-all text-[11px] text-muted-foreground">{inviteUrl}</p>}</div>}
        </>}
        {owner && <div className="border-t pt-3"><Button variant="destructive" size="sm" disabled={deleting} onClick={() => void deleteChannel()}><Trash2 className="mr-1.5 h-4 w-4" />{deleting ? "Deleting…" : "Delete channel"}</Button></div>}
      </section>
    </div>}
  </main>;
}