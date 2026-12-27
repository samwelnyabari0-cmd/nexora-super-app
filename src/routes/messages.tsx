
import { createFileRoute, Link, useNavigate, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, X, Mic, Square, Radio, Phone, Video, Star, Sun, Moon, Archive, Pin, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NexoraConfirmDialog } from "@/components/nexora/NexoraConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { CreateGroupDialog } from "@/components/nexora/CreateGroupDialog";
import { NexoraStories } from "@/components/nexora/NexoraStories";
import { MessagesInboxToolbar } from "@/components/nexora/MessagesInboxToolbar";
import { MessagesConversationPreview } from "@/components/nexora/MessagesConversationPreview";
import { GroupChat } from "@/components/nexora/GroupChat";
import { formatMessageTime, getMessageDateLabel, shouldShowDateDivider } from "@/components/nexora/message-format";
import { applyConversationPreference, normalizeConversationPreferences, sortConversationsByPreference, type ConversationPreference } from "@/lib/message-conversation-preferences";
import { VoiceNotePlayer } from "@/components/nexora/VoiceNotePlayer";
import { useChatActivity } from "@/hooks/useChatActivity";
import { MessageReactions, type MessageReaction, type MessageReactionEmoji } from "@/components/nexora/MessageReactions";
import { MessageAttachment } from "@/components/nexora/MessageAttachment";
import { resolveChatAttachment, safeAttachmentName, uploadThenInsertAttachment } from "@/components/nexora/message-attachments";
import { LocationShareCard } from "@/components/nexora/LocationShareCard";
import { useChatLocationSharing } from "@/hooks/useChatLocationSharing";
import type { ChatLocationPayload } from "@/components/nexora/location-sharing";
import { ShareContentDialog } from "@/components/nexora/ShareContentDialog";
import { SharedContentCard } from "@/components/nexora/SharedContentCard";
import { sharedContentLabel, type SharedContentReference } from "@/components/nexora/shared-content";
import { ConversationDetailsSheet } from "@/components/nexora/ConversationDetailsSheet";
import { ChatAttachmentTray } from "@/components/nexora/ChatAttachmentTray";
import { NexoraChatComposer } from "@/components/nexora/NexoraChatComposer";
import { isMessageExpired, messageExpiryDelay } from "@/components/nexora/message-expiry";
import { buildSmartReplyPrompt, parseSmartReplySuggestions } from "@/components/nexora/smart-replies";
import { aiChat } from "@/lib/ai.functions";
import { ChatLockPanel } from "@/components/nexora/ChatLockPanel";
import { hasStoredChatLock } from "@/components/nexora/chat-lock";
import { useChatLock } from "@/hooks/useChatLock";
import { flushOfflineMessages, isLikelyNetworkFailure, queueTextMessage } from "@/lib/offline-messages";
import { enqueueOfflineAction, type OfflineActionBlob } from "@/lib/offline-storage";
import { toast } from "sonner";
import { uploadAccountStorageFile, deleteAccountStorageFile } from "@/lib/account-storage-upload";
import { isSafeProfileReturnPath } from "@/lib/profile-navigation";
import type { CallInvite } from "@/components/nexora/CallSession";

type DirectMessage = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  media_path?: string | null;
  media_type?: "image" | "video" | "audio" | "document" | null;
  attachment_name?: string | null;
  attachment_mime_type?: string | null;
  attachment_size_bytes?: number | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
  location_accuracy_m?: number | null;
  location_captured_at?: string | null;
  location_session_id?: string | null;
  shared_content_source?: "posts" | "user_media_posts" | null;
  shared_content_id?: string | null;
  shared_content_type?: "post" | "reel" | "video" | null;
  expires_at?: string | null;
  delivered_at?: string | null;
  seen_at?: string | null;
  created_at: string;
  reply_to_message_id?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
};

type RecipientProfile = {
  display_name: string | null;
  handle: string;
  avatar_url: string | null;
};
type InboxConversation = {
  userId: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  isOnline: boolean;
};
type CreatorInquiryInboxItem = {
  id: string;
  senderId: string;
  recipientId: string;
  otherUserId: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  intent: "rates" | "details" | "collab";
  scope: string;
  budget: string;
  timeline: string;
  notes: string;
  createdAt: string;
};
type DmRequestInboxConversation = {
  conversationId: string;
  userId: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  lastMessage: string;
  createdAt: string;
  intent: "dm" | "rates" | "details" | "collab";
  sentByMe: boolean;
};
type GroupInboxConversation = {
  groupId: string;
  name: string;
  avatarUrl: string | null;
  lastMessage: string;
  lastMessageAt: string;
};
type ChannelInboxConversation = {
  channelId: string;
  name: string;
  avatarUrl: string | null;
  avatarIcon: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
};
export const Route = createFileRoute("/messages")({
  validateSearch: (search: Record<string, unknown>) => ({
    recipient:
      typeof search.recipient === "string" ? search.recipient : "",
    group: typeof search.group === "string" ? search.group : "",
    prompt: typeof search.prompt === "string" ? search.prompt.slice(0, 500) : "",
    intent: search.intent === "rates" || search.intent === "details" || search.intent === "collab" ? search.intent : "dm",
    returnTo: isSafeProfileReturnPath(
      typeof search.returnTo === "string" ? search.returnTo : null,
    )
      ? search.returnTo as string
      : "/profile",
  }),
  head: () => ({
    meta: [{ title: "Messages — NEXORA" }],
  }),
  errorComponent: MessagesErrorComponent,
  component: Messages,
});

function MessagesErrorComponent({ error }: ErrorComponentProps) {
  console.error("NEXORA conversation route crashed:", error);
  const detail = error instanceof Error ? error.message : String(error ?? "Unknown error");
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">We couldn't open this conversation</h1>
      <p className="text-sm text-muted-foreground">
        Your messages are safe. Try loading the conversation again or return to your inbox.
      </p>
      <details className="w-full rounded-lg border p-3 text-left text-xs">
        <summary className="cursor-pointer font-medium">Technical error details</summary>
        <pre className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{detail}</pre>
      </details>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={() => window.location.reload()}>Try again</Button>
        <Button asChild type="button" variant="outline">
          <Link to="/messages" search={{ recipient: "", group: "", prompt: "", returnTo: "/profile" }}>Back to messages</Link>
        </Button>
      </div>
    </main>
  );
}

function Messages() {
  const navigate = useNavigate();
  const { recipient, group, returnTo, prompt, intent } = Route.useSearch();
  const { user, ready } = useSession();
  const chatLock = useChatLock(user?.id ?? "", "direct", recipient);

  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [pendingDeleteMessage, setPendingDeleteMessage] = useState<DirectMessage | null>(null);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [replyTarget, setReplyTarget] = useState<DirectMessage | null>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const touchStartX = useRef<number | null>(null);
  const [inbox, setInbox] = useState<InboxConversation[]>([]);
  const [groupInbox, setGroupInbox] = useState<GroupInboxConversation[]>([]);
  const [channelInbox, setChannelInbox] = useState<ChannelInboxConversation[]>([]);
  const [inboxLoading, setInboxLoading] = useState(true);
  const [inboxSearch, setInboxSearch] = useState("");
  const [inboxFilter, setInboxFilter] = useState<"all" | "unread" | "groups" | "channels" | "requests" | "hidden" | "archived">("all");
  const [conversationPreferences, setConversationPreferences] = useState<ConversationPreference[]>([]);
  const [starredMessageIds, setStarredMessageIds] = useState<string[]>([]);
  const [starredMessages, setStarredMessages] = useState<DirectMessage[]>([]);
  const [showStarredMessages, setShowStarredMessages] = useState(false);
  const [messagesTheme, setMessagesTheme] = useState<"dark" | "light">("dark");
  const [requestInbox, setRequestInbox] = useState<DmRequestInboxConversation[]>([]);
  const [sentRequestInbox, setSentRequestInbox] = useState<DmRequestInboxConversation[]>([]);
  const [hiddenInbox, setHiddenInbox] = useState<DmRequestInboxConversation[]>([]);
  const [creatorInquiryInbox, setCreatorInquiryInbox] = useState<CreatorInquiryInboxItem[]>([]);
  const [sentCreatorInquiries, setSentCreatorInquiries] = useState<CreatorInquiryInboxItem[]>([]);
  const [hiddenCreatorInquiries, setHiddenCreatorInquiries] = useState<CreatorInquiryInboxItem[]>([]);
  const [profile, setProfile] = useState<RecipientProfile | null>(null);
  const [dmConversationStatus, setDmConversationStatus] = useState<"accepted" | "pending" | "declined" | "hidden" | null>(null);
  const [dmBlockStatus, setDmBlockStatus] = useState<"loading" | "none" | "blocked_by_me" | "blocked_you" | "unknown">("loading");
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blockActionLoading, setBlockActionLoading] = useState(false);
  const [draft, setDraft] = useState(prompt);
  const [inquiryDeliverable, setInquiryDeliverable] = useState("");
  const [inquiryBudget, setInquiryBudget] = useState("");
  const [inquiryTimeline, setInquiryTimeline] = useState("");
  const [inquiryNotes, setInquiryNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [shareContentOpen, setShareContentOpen] = useState(false);
  const [startingCall, setStartingCall] = useState(false);
  const [smartReplies, setSmartReplies] = useState<string[]>([]);
  const [smartRepliesLoading, setSmartRepliesLoading] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<DirectMessage | null>(null);
  const [forwardContacts, setForwardContacts] = useState<Array<{ userId: string; displayName: string; handle: string }>>([]);
  const [forwardRecipient, setForwardRecipient] = useState("");
  const [forwarding, setForwarding] = useState(false);
  const loadedConversationRef = useRef("");

  useEffect(() => {
    if (prompt) setDraft(prompt);
  }, [recipient, prompt]);

  useEffect(() => {
    setDmConversationStatus(null);
  }, [recipient]);

  useEffect(() => {
    if (!user?.id || !recipient) {
      setDmBlockStatus("none");
      return;
    }
    let active = true;
    setDmBlockStatus("loading");
    void (supabase as any).rpc("get_dm_block_status", { p_other_user_id: recipient })
      .then(({ data, error }: { data: string | null; error: unknown }) => {
        if (!active) return;
        if (error) {
          console.error("Direct-message block status could not be loaded:", error);
          setDmBlockStatus("unknown");
          return;
        }
        setDmBlockStatus(data === "blocked_by_me" || data === "blocked_you" ? data : "none");
      });
    return () => { active = false; };
  }, [user?.id, recipient]);

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase.channel(`dm-request-state-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_conversations" }, (payload: any) => {
        const row = payload.new;
        if (payload.eventType === "DELETE") { setDmConversationStatus(null); setRefresh((value) => value + 1); return; }
        if (!row?.id) return;
        if (recipient) {
          const a = [user.id, recipient].sort()[0];
          const b = [user.id, recipient].sort()[1];
          if (row.participant_a === a && row.participant_b === b) {
            setDmConversationStatus(row.status ?? null);
            setRefresh((value) => value + 1);
          }
        } else {
          setRefresh((value) => value + 1);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "creator_inquiries" }, () => {
        if (!recipient) setRefresh((value) => value + 1);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, recipient]);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const timers = messages.flatMap((message) => {
      const delay = messageExpiryDelay(message.expires_at);
      if (delay === null) return [];
      if (delay === 0 || isMessageExpired(message.expires_at)) {
        setMessages((current) => current.filter((item) => item.id !== message.id));
        setMediaUrls((current) => {
          const next = { ...current };
          delete next[message.id];
          return next;
        });
        return [];
      }
      return [window.setTimeout(() => {
        setMessages((current) => current.filter((item) => item.id !== message.id));
        setMediaUrls((current) => {
          const next = { ...current };
          delete next[message.id];
          return next;
        });
      }, delay + 25)];
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [messages]);
  const visibleMessages = messages.filter((message) => !isMessageExpired(message.expires_at));
  useEffect(() => {
    if (chatLock.status === "unlocked") return;
    loadedConversationRef.current = "";
    setMessages([]);
    setReactions([]);
    setReplyTarget(null);
    setMediaUrls({});
    setProfile(null);
    setRecipientPresence(null);
    setSmartReplies([]);
  }, [chatLock.status]);
  useEffect(() => {
    if (replyTarget && isMessageExpired(replyTarget.expires_at)) setReplyTarget(null);
  }, [replyTarget]);
  const fileInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!user?.id) { setStarredMessageIds([]); setStarredMessages([]); setConversationPreferences([]); return; }
    let active = true;
    void (supabase as any).from("message_stars").select("message_id").eq("user_id", user.id)
      .then(async ({ data, error }: { data: { message_id: string }[] | null; error: unknown }) => {
        if (!active) return;
        if (error) { console.error("Starred messages could not be loaded:", error); return; }
        const ids = (data ?? []).map((row) => row.message_id);
        setStarredMessageIds(ids);
        if (!ids.length) { setStarredMessages([]); return; }
        const { data: rows, error: messagesError } = await (supabase as any).from("direct_messages").select("*").in("id", ids).order("created_at", { ascending: false });
        if (active && !messagesError) setStarredMessages((rows ?? []) as DirectMessage[]);
      });
    return () => { active = false; };
  }, [user?.id, refresh]);

  useEffect(() => {
    if (!user?.id || typeof window === "undefined") return;
    setMessagesTheme(window.localStorage.getItem(`nexora-messages-theme:${user.id}`) === "light" ? "light" : "dark");
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || typeof window === "undefined") return;
    window.localStorage.setItem(`nexora-messages-theme:${user.id}`, messagesTheme);
  }, [messagesTheme, user?.id]);

  const toggleMessageStar = async (message: DirectMessage) => {
    if (!user?.id) return;
    const isStarred = starredMessageIds.includes(message.id);
    const query = (supabase as any).from("message_stars");
    const result = isStarred
      ? await query.delete().eq("user_id", user.id).eq("message_id", message.id)
      : await query.insert({ user_id: user.id, message_id: message.id });
    if (result.error) { toast.error(isStarred ? "Could not remove this star." : "Could not star this message."); return; }
    setStarredMessageIds((current) => isStarred ? current.filter((id) => id !== message.id) : [...current, message.id]);
    setStarredMessages((current) => isStarred ? current.filter((item) => item.id !== message.id) : [message, ...current]);
    toast.success(isStarred ? "Message removed from Starred." : "Message added to Starred.");
  };

  const toggleMessagesTheme = () => setMessagesTheme((current) => current === "dark" ? "light" : "dark");

  useEffect(() => {
    if (!user?.id) { setConversationPreferences([]); return; }
    let active = true;
    void (supabase as any).from("message_conversation_preferences")
      .select("conversation_kind, conversation_id, pinned, muted, archived")
      .eq("owner_id", user.id)
      .then(({ data, error }: { data: unknown[] | null; error: unknown }) => {
        if (!active) return;
        if (error) { console.error("Message inbox preferences could not be loaded:", error); setConversationPreferences([]); return; }
        setConversationPreferences(normalizeConversationPreferences(data as any[] | null));
      });
    return () => { active = false; };
  }, [user?.id, refresh]);
  const [recipientPresence, setRecipientPresence] = useState<{
    show_online: boolean;
    show_last_seen: boolean;
    last_seen: string | null;
  } | null>(null);

  const log = useRef<HTMLDivElement>(null);
  const directActivityTopic = user?.id && recipient
    ? `dm:${[user.id, recipient].sort().join(":")}`
    : "";
  const { remoteActivity, publishActivity } = useChatActivity({
    topic: directActivityTopic,
    userId: user?.id ?? "",
    enabled: Boolean(user?.id && recipient && !group && chatLock.status === "unlocked" && dmConversationStatus === "accepted"),
  });
  const locationSharing = useChatLocationSharing({
    chatKind: "direct",
    chatId: recipient,
    userId: user?.id ?? "",
    enabled: Boolean(user?.id && recipient && !group && chatLock.status === "unlocked" && dmConversationStatus === "accepted"),
    onShareOnce: async (payload: ChatLocationPayload) => {
      if (!user?.id || !recipient) return false;
      const { error: insertError } = await (supabase as any).from("direct_messages").insert({
        sender_id: user.id,
        recipient_id: recipient,
        body: "Shared a location",
        location_latitude: payload.latitude,
        location_longitude: payload.longitude,
        location_accuracy_m: payload.accuracyM,
        location_captured_at: payload.capturedAt,
      });
      if (!insertError) setRefresh((value) => value + 1);
      return !insertError;
    },
    onLiveSession: async (sessionId: string) => {
      if (!user?.id || !recipient) return false;
      const { error: insertError } = await (supabase as any).from("direct_messages").insert({
        sender_id: user.id,
        recipient_id: recipient,
        body: "Started live location sharing",
        location_session_id: sessionId,
      });
      if (!insertError) setRefresh((value) => value + 1);
      return !insertError;
    },
  });

  useEffect(() => {
    publishActivity(recording ? "recording" : draft.trim() ? "typing" : null);
  }, [draft, recording, publishActivity]);

  // Presence is returned only for people who have exchanged direct messages.
  useEffect(() => {
    if (!user?.id || !recipient || recipient === user.id || chatLock.status !== "unlocked" || dmConversationStatus !== "accepted") {
      setRecipientPresence(null);
      return;
    }

    let cancelled = false;
    const loadPresence = async () => {
      const { data, error } = await (supabase as any).rpc(
        "get_chat_presence_status",
        { p_user_id: recipient }
      );

      if (cancelled) return;
      if (error) {
        setRecipientPresence(null);
        return;
      }

      const row = Array.isArray(data) ? data[0] : data;
      setRecipientPresence(
        row
          ? {
              show_online: row.show_online ?? true,
              show_last_seen: row.show_last_seen ?? true,
              last_seen: row.last_seen ?? null,
            }
          : null
      );
    };

    void loadPresence();
    const interval = window.setInterval(() => void loadPresence(), 30000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [user?.id, recipient, chatLock.status, dmConversationStatus]);

  async function updateConversationPreference(kind: "direct" | "group", conversationId: string, key: "pinned" | "muted" | "archived") {
    if (!user?.id) return;
    const current = conversationPreferences.find((item) => item.conversationKind === kind && item.conversationId === conversationId) ?? { conversationKind: kind, conversationId, pinned: false, muted: false, archived: false };
    const next = applyConversationPreference(current, key, !current[key]);
    const { error: saveError } = await (supabase as any).from("message_conversation_preferences").upsert({ owner_id: user.id, conversation_kind: kind, conversation_id: conversationId, pinned: next.pinned, muted: next.muted, archived: next.archived, updated_at: new Date().toISOString() }, { onConflict: "owner_id,conversation_kind,conversation_id" });
    if (saveError) { toast.error("Could not update this conversation."); return; }
    setConversationPreferences((items) => [...items.filter((item) => !(item.conversationKind === kind && item.conversationId === conversationId)), next]);
    toast.success(key === "pinned" ? (next.pinned ? "Chat pinned." : "Chat unpinned.") : key === "muted" ? (next.muted ? "Chat muted." : "Chat unmuted.") : (next.archived ? "Chat archived." : "Chat restored."));
  }

  const recipientIsOnline =
    !!recipientPresence?.show_online &&
    !!recipientPresence.last_seen &&
    Date.now() - new Date(recipientPresence.last_seen).getTime() < 90000;

  const recipientStatus = recipientIsOnline
    ? "Online"
    : recipientPresence?.show_last_seen && recipientPresence.last_seen
      ? `Last seen ${new Date(recipientPresence.last_seen).toLocaleString()}`
      : "Offline";

  useEffect(() => {
    let cancelled = false;

    async function loadChat() {
      if (!ready) return;

      if (!user) {
        setLoading(false);
        return;
      }

      if (group) {
        setLoading(false);
        return;
      }

      if (recipient && intent !== "dm") {
        const { data: inquiryProfile, error: inquiryProfileError } = await (supabase as any).rpc("get_chat_recipient_profile", { p_user_id: recipient });
        if (cancelled) return;
        if (inquiryProfileError) setError("Could not load this creator profile.");
        else setProfile(Array.isArray(inquiryProfile) ? inquiryProfile[0] ?? null : inquiryProfile);
        setDmConversationStatus(null);
        setMessages([]);
        setLoading(false);
        return;
      }

      if (recipient && chatLock.status !== "unlocked") {
        setLoading(chatLock.status === "checking");
        return;
      }

      if (!recipient) {
  setInboxLoading(true);

  const { data, error: inboxError } = await (supabase as any)
    .from("direct_messages")
    .select("id, sender_id, recipient_id, body, media_path, media_type, delivered_at, seen_at, created_at, reply_to_message_id, attachment_name, attachment_mime_type, attachment_size_bytes, location_latitude, location_longitude, location_accuracy_m, location_captured_at, location_session_id, shared_content_source, shared_content_id, shared_content_type, expires_at, edited_at, deleted_at")
    .order("created_at", { ascending: false });

  if (cancelled) return;

  if (inboxError) {
    setError("Could not load your conversations.");
    setInbox([]);
    setRequestInbox([]);
    setSentRequestInbox([]);
    setHiddenInbox([]);
    setCreatorInquiryInbox([]);
    setSentCreatorInquiries([]);
    setHiddenCreatorInquiries([]);
  } else {
    const { data: dmRows } = await (supabase as any)
      .from("dm_conversations")
      .select("id, participant_a, participant_b, initiator_id, status, intent, created_at")
      .or(`participant_a.eq.${user.id},participant_b.eq.${user.id}`);
    const dmByUser = new Map<string, any>();
    for (const row of dmRows ?? []) {
      const otherId = row.participant_a === user.id ? row.participant_b : row.participant_a;
      dmByUser.set(otherId, row);
    }
    const hydrateRequests = async (rows: any[], sentByMe = false) => Promise.all(rows.map(async (row) => {
      const otherId = row.participant_a === user.id ? row.participant_b : row.participant_a;
      const firstMessage = ((data ?? []) as DirectMessage[]).find((message) => sentByMe ? message.sender_id === user.id && message.recipient_id === otherId : message.sender_id === otherId && message.recipient_id === user.id);
      const { data: profileData } = await (supabase as any).rpc("get_chat_recipient_profile", { p_user_id: otherId });
      const profile = Array.isArray(profileData) ? profileData[0] : profileData;
      return { conversationId: row.id, userId: otherId, displayName: profile?.display_name || "NEXORA User", handle: profile?.handle || "", avatarUrl: profile?.avatar_url || null, lastMessage: firstMessage?.body || "Message request", createdAt: row.created_at, intent: row.intent || "dm", sentByMe } as DmRequestInboxConversation;
    }));
    const { data: inquiryRows } = await (supabase as any).from("creator_inquiries")
      .select("id, sender_id, recipient_id, intent, scope, budget, timeline, notes, status, created_at")
      .or(`recipient_id.eq.${user.id},sender_id.eq.${user.id}`)
      .order("created_at", { ascending: false });
    const hydrateInquiries = async (rows: any[]) => Promise.all(rows.map(async (row) => {
      const otherUserId = row.sender_id === user.id ? row.recipient_id : row.sender_id;
      const { data: profileData } = await (supabase as any).rpc("get_chat_recipient_profile", { p_user_id: otherUserId });
      const person = Array.isArray(profileData) ? profileData[0] : profileData;
      return { id: row.id, senderId: row.sender_id, recipientId: row.recipient_id, otherUserId,
        displayName: person?.display_name || "NEXORA User", handle: person?.handle || "", avatarUrl: person?.avatar_url || null,
        intent: row.intent, scope: row.scope, budget: row.budget || "", timeline: row.timeline, notes: row.notes || "", createdAt: row.created_at } as CreatorInquiryInboxItem;
    }));
    const [requests, sentRequests, hidden, incomingInquiries, outgoingInquiries, hiddenInquiries] = await Promise.all([
      hydrateRequests((dmRows ?? []).filter((row: any) => row.status === "pending" && row.initiator_id !== user.id)),
      hydrateRequests((dmRows ?? []).filter((row: any) => row.status === "pending" && row.initiator_id === user.id), true),
      hydrateRequests((dmRows ?? []).filter((row: any) => row.status === "hidden" && row.initiator_id !== user.id)),
      hydrateInquiries((inquiryRows ?? []).filter((row: any) => row.status === "pending" && row.recipient_id === user.id)),
      hydrateInquiries((inquiryRows ?? []).filter((row: any) => row.status === "pending" && row.sender_id === user.id)),
      hydrateInquiries((inquiryRows ?? []).filter((row: any) => row.status === "hidden" && row.recipient_id === user.id)),
    ]);
    if (!cancelled) { setRequestInbox(requests); setSentRequestInbox(sentRequests); setHiddenInbox(hidden); setCreatorInquiryInbox(incomingInquiries); setSentCreatorInquiries(outgoingInquiries); setHiddenCreatorInquiries(hiddenInquiries); }

    const receivedUndelivered = ((data ?? []) as DirectMessage[])
      .filter(
        (message) =>
          message.recipient_id === user.id && !message.delivered_at && dmByUser.get(message.sender_id)?.status === "accepted"
      )
      .map((message) => message.id);

    if (receivedUndelivered.length > 0) {
      const deliveredTime = new Date().toISOString();
      const { error: inboxReceiptError } = await (supabase as any)
        .from("direct_messages")
        .update({ delivered_at: deliveredTime })
        .in("id", receivedUndelivered);
      if (inboxReceiptError) {
        console.error("Inbox delivery receipts could not be saved:", inboxReceiptError);
      }
    }

    const latestByUser = new Map<string, DirectMessage>();
    const unreadByUser = new Map<string, number>();

    for (const message of (data ?? []) as DirectMessage[]) {
      const otherUser =
        message.sender_id === user.id
          ? message.recipient_id
          : message.sender_id;

      if (otherUser !== user.id && !latestByUser.has(otherUser) && dmByUser.get(otherUser)?.status === "accepted") {
        latestByUser.set(otherUser, message);
      }
      if (message.recipient_id === user.id && !message.seen_at && dmByUser.get(otherUser)?.status === "accepted") {
        unreadByUser.set(otherUser, (unreadByUser.get(otherUser) ?? 0) + 1);
      }
    }

    const conversations = await Promise.all(
      Array.from(latestByUser.entries()).map(async ([userId, message]) => {
        const { data: profileData } = await (supabase as any)
          .rpc("get_chat_recipient_profile", { p_user_id: userId });

        const profile = Array.isArray(profileData)
          ? profileData[0]
          : profileData;
        const { data: presenceData } = await (supabase as any).rpc(
          "get_chat_presence_status",
          { p_user_id: userId },
        );
        const presence = Array.isArray(presenceData) ? presenceData[0] : presenceData;
        const isOnline = Boolean(
          presence?.show_online && presence?.last_seen &&
          Date.now() - new Date(presence.last_seen).getTime() < 90000
        );

        return {
          userId,
          displayName: profile?.display_name || "NEXORA User",
          handle: profile?.handle || "",
          avatarUrl: profile?.avatar_url || null,
          lastMessage: hasStoredChatLock(user.id, "direct", userId) ? "🔒 Locked chat" : message.deleted_at ? "This message was deleted" : message.body || (message.media_type === "video" ? "🎥 Video" : message.media_type === "image" ? "📷 Photo" : message.media_type === "audio" ? "🎤 Voice message" : message.media_type === "document" ? "📄 Document" : ""),
          lastMessageAt: message.created_at,
          unreadCount: unreadByUser.get(userId) ?? 0,
          isOnline,
        };
      })
    );

    if (!cancelled) setInbox(conversations);
  }

  // Load groups where the signed-in user is currently a member.
  const { data: memberships, error: membershipError } = await (supabase as any)
    .from("chat_group_members")
    .select("group_id")
    .eq("user_id", user.id);

  if (!cancelled) {
    if (membershipError || !memberships?.length) {
      setGroupInbox([]);
    } else {
      const groupIds = [...new Set(memberships.map((row: { group_id: string }) => row.group_id))];
      const [{ data: groups }, { data: groupMessages }] = await Promise.all([
        (supabase as any)
          .from("chat_groups")
          .select("id, name, avatar_url, created_at")
          .in("id", groupIds),
        (supabase as any)
          .from("chat_group_messages")
          .select("id, group_id, body, media_type, created_at, location_latitude, location_session_id, deleted_at")
          .in("group_id", groupIds)
          .order("created_at", { ascending: false }),
      ]);

      const latestByGroup = new Map<string, any>();
      for (const message of groupMessages ?? []) {
        if (!latestByGroup.has(message.group_id)) {
          latestByGroup.set(message.group_id, message);
        }
      }

      const groupRows = await Promise.all((groups ?? []).map(async (item: any) => {
        const latest = latestByGroup.get(item.id);
        let signedAvatar: string | null = null;
        if (item.avatar_url) {
          const { data: signed } = await supabase.storage
            .from("chat-media")
            .createSignedUrl(item.avatar_url, 3600);
          signedAvatar = signed?.signedUrl ?? null;
        }
        return {
          groupId: item.id,
          name: item.name,
          avatarUrl: signedAvatar,
          lastMessage: hasStoredChatLock(user.id, "group", item.id) ? "🔒 Locked group" : latest?.deleted_at ? "This message was deleted" : latest?.body || (
            latest?.media_type === "video" ? "🎥 Video" :
            latest?.media_type === "image" ? "📷 Photo" :
            latest?.media_type === "audio" ? "🎤 Voice message" :
            latest?.media_type === "document" ? "📄 Document" :
            "No messages yet"
          ),
          lastMessageAt: latest?.created_at || item.created_at,
        } as GroupInboxConversation;
      }));
      if (!cancelled) setGroupInbox(groupRows);
    }
  }

  // Broadcast channels are first-class inbox threads for every joined member.
  const { data: channelMemberships, error: channelMembershipError } = await (supabase as any)
    .from("channel_members").select("channel_id,last_read_at,muted").eq("user_id", user.id);
  if (!cancelled) {
    if (channelMembershipError || !channelMemberships?.length) {
      setChannelInbox([]);
    } else {
      const channelIds = [...new Set(channelMemberships.map((row: { channel_id: string }) => row.channel_id))];
      const [{ data: channelRows }, { data: channelMessages }] = await Promise.all([
        (supabase as any).from("channels")
          .select("id,name,avatar_url,avatar_icon,created_at").in("id", channelIds),
        (supabase as any).from("channel_messages")
          .select("id,channel_id,body,created_at,sender_id").in("channel_id", channelIds)
          .order("created_at", { ascending: false }),
      ]);
      const latestByChannel = new Map<string, any>();
      for (const message of channelMessages ?? []) if (!latestByChannel.has(message.channel_id)) latestByChannel.set(message.channel_id, message);
      const membershipByChannel = new Map(channelMemberships.map((row: any) => [row.channel_id, row]));
      const rows = (channelRows ?? []).map((channel: any) => {
        const latest = latestByChannel.get(channel.id);
        const membership: any = membershipByChannel.get(channel.id);
        const unreadCount = (channelMessages ?? []).filter((message: any) =>
          message.channel_id === channel.id &&
          message.sender_id !== user.id &&
          new Date(message.created_at).getTime() > new Date(membership?.last_read_at ?? 0).getTime()
        ).length;
        return {
          channelId: channel.id,
          name: channel.name,
          avatarUrl: channel.avatar_url ?? null,
          avatarIcon: channel.avatar_icon ?? "📣",
          lastMessage: latest?.body ?? "No updates yet",
          lastMessageAt: latest?.created_at ?? channel.created_at,
          unreadCount,
        } as ChannelInboxConversation;
      }).sort((a: ChannelInboxConversation, b: ChannelInboxConversation) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
      if (!cancelled) setChannelInbox(rows);
    }
  }

  setInboxLoading(false);
  setLoading(false);
  return;
}

if (recipient === user.id) {
  setLoading(false);
  return;
}

      const participantA = [user.id, recipient].sort()[0];
      const participantB = [user.id, recipient].sort()[1];
      const { data: gateRow, error: gateError } = await (supabase as any)
        .from("dm_conversations")
        .select("id, initiator_id, status, intent")
        .eq("participant_a", participantA)
        .eq("participant_b", participantB)
        .maybeSingle();
      if (cancelled) return;
      if (gateError) {
        setError("Could not verify this conversation’s message-request status.");
        setLoading(false);
        return;
      }
      setDmConversationStatus(gateRow?.status ?? null);
      if (gateRow?.status === "pending" && gateRow.initiator_id !== user.id) {
        setMessages([]);
        setLoading(false);
        return;
      }
      if (gateRow?.status === "declined" || gateRow?.status === "hidden") {
        setMessages([]);
        setLoading(false);
        return;
      }

      if (loadedConversationRef.current !== recipient) {
        setLoading(true);
        loadedConversationRef.current = recipient;
      }
      setError("");

      const [sentResult, receivedResult, profileResult] =
        await Promise.all([
          (supabase as any)
            .from("direct_messages")
            .select("id, sender_id, recipient_id, body, media_path, media_type, delivered_at, seen_at, created_at, reply_to_message_id, attachment_name, attachment_mime_type, attachment_size_bytes, location_latitude, location_longitude, location_accuracy_m, location_captured_at, location_session_id, shared_content_source, shared_content_id, shared_content_type, expires_at, edited_at, deleted_at")
            .eq("sender_id", user.id)
            .eq("recipient_id", recipient)
            .order("created_at", { ascending: true }),

          (supabase as any)
            .from("direct_messages")
            .select("id, sender_id, recipient_id, body, media_path, media_type, delivered_at, seen_at, created_at, reply_to_message_id, attachment_name, attachment_mime_type, attachment_size_bytes, location_latitude, location_longitude, location_accuracy_m, location_captured_at, location_session_id, shared_content_source, shared_content_id, shared_content_type, expires_at, edited_at, deleted_at")
            .eq("sender_id", recipient)
            .eq("recipient_id", user.id)
            .order("created_at", { ascending: true }),

          (supabase as any)
  .rpc("get_chat_recipient_profile", {
    p_user_id: recipient,
  })
  .maybeSingle(),
        ]);

      if (cancelled) return;

      if (sentResult.error || receivedResult.error) {
        setError("Could not load this conversation. Please try again.");
        setMessages([]);
      } else {
        const combined = [
          ...(sentResult.data ?? []),
          ...(receivedResult.data ?? []),
        ] as DirectMessage[];

        combined.sort(
          (a, b) =>
            new Date(a.created_at).getTime() -
            new Date(b.created_at).getTime()
        );

        const incomingMessages = combined.filter(
          (message) => message.sender_id === recipient && message.recipient_id === user.id
        );
        if (incomingMessages.length > 0) {
          const receiptTime = new Date().toISOString();
          const undeliveredIds = incomingMessages
            .filter((message) => !message.delivered_at)
            .map((message) => message.id);
          const unseenIds = incomingMessages
            .filter((message) => !message.seen_at)
            .map((message) => message.id);

          let deliveredReceiptSaved = undeliveredIds.length === 0;
          let seenReceiptSaved = unseenIds.length === 0;

          if (undeliveredIds.length > 0) {
            const { error: deliveredError } = await (supabase as any)
              .from("direct_messages")
              .update({ delivered_at: receiptTime })
              .in("id", undeliveredIds);
            deliveredReceiptSaved = !deliveredError;
            if (deliveredError) {
              console.error("Message delivery receipts could not be saved:", deliveredError);
            }
          }
          if (unseenIds.length > 0) {
            const { error: seenError } = await (supabase as any)
              .from("direct_messages")
              .update({ seen_at: receiptTime })
              .in("id", unseenIds);
            seenReceiptSaved = !seenError;
            if (seenError) {
              console.error("Message read receipts could not be saved:", seenError);
            }
          }

          // Never display a delivered/seen receipt locally unless its server write succeeded.
          const incomingIds = new Set(incomingMessages.map((message) => message.id));
          setMessages(
            combined.map((message) =>
              incomingIds.has(message.id)
                ? {
                    ...message,
                    delivered_at: message.delivered_at || (deliveredReceiptSaved ? receiptTime : null),
                    seen_at: message.seen_at || (seenReceiptSaved ? receiptTime : null),
                  }
                : message
            )
          );
        } else {
          setMessages(combined);
        }
      }

      setProfile(profileResult.data ?? null);
      setLoading(false);
    }

    void loadChat().catch((reason: unknown) => {
      if (cancelled) return;
      console.error("Conversation loading failed:", reason);
      setError(reason instanceof Error ? reason.message : "This conversation could not be loaded. Please try again.");
      setMessages([]);
      setLoading(false);
      setInboxLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [ready, user?.id, recipient, group, refresh, chatLock.status, intent]);

  useEffect(() => {
    if (!user?.id || !recipient || chatLock.status !== "unlocked") return;
    let active = true;
    const syncQueuedMessages = async () => {
      try {
        const result = await flushOfflineMessages(supabase as any, user.id, "direct", recipient);
        if (active && result.sent > 0) {
          setRefresh((value) => value + 1);
          window.dispatchEvent(new Event("nexora:outbox-updated"));
        }
      } catch (reason) {
        if (active) console.warn("Could not sync queued direct messages:", reason);
      }
    };
    void syncQueuedMessages();
    window.addEventListener("online", syncQueuedMessages);
    window.addEventListener("nexora:outbox-sync", syncQueuedMessages);
    return () => {
      active = false;
      window.removeEventListener("online", syncQueuedMessages);
      window.removeEventListener("nexora:outbox-sync", syncQueuedMessages);
    };
  }, [user?.id, recipient, chatLock.status]);

  useEffect(() => {
    if (!user?.id || !recipient || group || chatLock.status !== "unlocked" || dmConversationStatus !== "accepted") return;

    const channel = supabase
      .channel(`direct-message-sync-${[user.id, recipient].sort().join(":")}`, { config: { private: true } })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `recipient_id=eq.${user.id}`,
        },
        async (payload) => {
          const message = payload.new as DirectMessage;
          if (message.sender_id === recipient && message.recipient_id === user.id) {
            const receiptTime = new Date().toISOString();
            const isVisible = document.visibilityState === "visible";
            const needsDeliveredReceipt = !message.delivered_at;
            const needsSeenReceipt = isVisible && !message.seen_at;
            let receiptWriteSucceeded = !needsDeliveredReceipt && !needsSeenReceipt;
            if (needsDeliveredReceipt || needsSeenReceipt) {
              const { error: receiptError } = await (supabase as any).from("direct_messages")
                .update({
                  ...(needsDeliveredReceipt ? { delivered_at: receiptTime } : {}),
                  ...(needsSeenReceipt ? { seen_at: receiptTime } : {}),
                })
                .eq("id", message.id)
                .eq("recipient_id", user.id);
              receiptWriteSucceeded = !receiptError;
              if (receiptError) {
                console.error("Live message receipts could not be saved:", receiptError);
              }
            }
            const nextMessage = {
              ...message,
              delivered_at: message.delivered_at || (needsDeliveredReceipt && receiptWriteSucceeded ? receiptTime : null),
              seen_at: message.seen_at || (needsSeenReceipt && receiptWriteSucceeded ? receiptTime : null),
            };
            setMessages((current) => {
              if (current.some((item) => item.id === message.id)) {
                return current.map((item) => item.id === message.id
                  ? { ...item, delivered_at: nextMessage.delivered_at, seen_at: nextMessage.seen_at }
                  : item);
              }
              return [...current, nextMessage].sort((a, b) =>
                new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
              );
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `sender_id=eq.${user.id}`,
        },
        (payload) => {
          const message = payload.new as DirectMessage;
          if (message.sender_id === user.id && message.recipient_id === recipient) {
            setMessages((current) => {
              if (current.some((item) => item.id === message.id)) return current;
              return [...current, message].sort((a, b) =>
                new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
              );
            });
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, recipient, group, chatLock.status, dmConversationStatus]);

  useEffect(() => {
    if (!user?.id || !recipient || chatLock.status !== "unlocked") return;

    const channel = supabase
      .channel(`message-receipts-${user.id}-${recipient}`, { config: { private: true } })
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "direct_messages",
          filter: `recipient_id=eq.${recipient}`,
        },
        (payload) => {
          const updated = payload.new as DirectMessage;
          setMessages((current) =>
            current.map((message) =>
              message.id === updated.id
                ? {
                    ...message,
                    delivered_at: updated.delivered_at,
                    seen_at: updated.seen_at,
                  }
                : message
            )
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, recipient, chatLock.status]);

  useEffect(() => {
    if (!user?.id || recipient || group) return;

    const channel = supabase
      .channel(`messages-inbox-${user.id}`, { config: { private: true } })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_group_messages",
        },
        () => setRefresh((value) => value + 1),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `recipient_id=eq.${user.id}`,
        },
        () => setRefresh((value) => value + 1),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `sender_id=eq.${user.id}`,
        },
        () => setRefresh((value) => value + 1),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_group_members",
          filter: `user_id=eq.${user.id}`,
        },
        () => setRefresh((value) => value + 1),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, recipient, group]);

  useEffect(() => {
    if (messages.length === 0) {
      setReactions([]);
      return;
    }
    let cancelled = false;
    const ids = messages.map((message) => message.id);
    void (supabase as any).from("direct_message_reactions")
      .select("message_id, user_id, emoji")
      .in("message_id", ids)
      .then(({ data, error }: { data: MessageReaction[] | null; error: unknown }) => {
        if (!cancelled && !error) setReactions(data ?? []);
      });
    return () => { cancelled = true; };
  }, [messages]);

  useEffect(() => {
    if (!recipient || !user?.id || chatLock.status !== "unlocked") return;
    const channel = supabase.channel(`direct-reactions-${user.id}-${recipient}`, { config: { private: true } })
      .on("postgres_changes", { event: "*", schema: "public", table: "direct_message_reactions" }, async () => {
        const ids = messages.map((message) => message.id);
        if (ids.length === 0) return;
        const { data } = await (supabase as any).from("direct_message_reactions")
          .select("message_id, user_id, emoji").in("message_id", ids);
        setReactions(data ?? []);
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [recipient, user?.id, messages, chatLock.status]);

  async function editMessage(message: DirectMessage) {
    const nextBody = window.prompt("Edit your message", message.body);
    if (nextBody === null || !nextBody.trim() || nextBody.trim() === message.body) return;
    const { data, error: editError } = await (supabase as any).rpc("edit_direct_message", {
      p_message_id: message.id,
      p_body: nextBody.trim(),
    });
    if (editError) { setError(editError.message || "Your message could not be edited."); return; }
    setMessages((current) => current.map((item) => item.id === message.id ? { ...item, body: nextBody.trim(), edited_at: data } : item));
  }

  async function deleteMessage(message: DirectMessage) {
    const { data, error: deleteError } = await (supabase as any).rpc("delete_direct_message", { p_message_id: message.id });
    if (deleteError) { setError(deleteError.message || "Your message could not be deleted."); return; }
    if (message.media_path) {
      try { await deleteAccountStorageFile("chat-media", message.media_path); }
      catch { toast.error("Message deleted, but its attachment could not be removed. Its storage remains charged until cleanup succeeds."); }
    }
    setMessages((current) => current.map((item) => item.id === message.id ? { ...item, body: "", media_path: null, media_type: null, attachment_name: null, attachment_mime_type: null, attachment_size_bytes: null, location_latitude: null, location_longitude: null, location_accuracy_m: null, location_captured_at: null, location_session_id: null, shared_content_source: null, shared_content_id: null, shared_content_type: null, deleted_at: data } : item));
    setMediaUrls((current) => { const next = { ...current }; delete next[message.id]; return next; });
  }

  async function toggleReaction(messageId: string, emoji: MessageReactionEmoji) {
    if (!user) return;
    const existing = reactions.find((item) => item.message_id === messageId && item.user_id === user.id);
    let result;
    if (existing?.emoji === emoji) {
      result = await (supabase as any).from("direct_message_reactions")
        .delete().eq("message_id", messageId).eq("user_id", user.id);
    } else if (existing) {
      result = await (supabase as any).from("direct_message_reactions")
        .update({ emoji }).eq("message_id", messageId).eq("user_id", user.id);
    } else {
      result = await (supabase as any).from("direct_message_reactions")
        .insert({ message_id: messageId, user_id: user.id, emoji });
    }
    if (result.error) { setError("Your reaction could not be saved."); return; }
    setReactions((current) => [
      ...current.filter((item) => !(item.message_id === messageId && item.user_id === user.id)),
      ...(existing?.emoji === emoji ? [] : [{ message_id: messageId, user_id: user.id, emoji }]),
    ]);
  }

  useEffect(() => {
    const node = log.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  useEffect(() => {
    let cancelled = false;

    async function loadMediaUrls() {
      const mediaMessages = messages.filter((message) => message.media_path && !isMessageExpired(message.expires_at));
      const entries = await Promise.all(
        mediaMessages.map(async (message) => {
          const { data } = await supabase.storage
            .from("chat-media")
            .createSignedUrl(message.media_path!, 60);
          return [message.id, data?.signedUrl || ""] as const;
        })
      );

      if (!cancelled) {
        setMediaUrls((current) => ({
          ...current,
          ...Object.fromEntries(entries.filter(([, url]) => Boolean(url))),
        }));
      }
    }

    void loadMediaUrls();
    const refreshTimer = window.setInterval(() => void loadMediaUrls(), 45_000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [messages]);

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      setError("");
      // Microphone permission prompts can background Android browsers. Treat
      // that transition like the system attachment picker so it does not
      // immediately re-lock the conversation before recording can begin.
      chatLock.beginAttachmentPicker();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } finally {
        chatLock.endAttachmentPicker();
      }
      recordingStreamRef.current = stream;

      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"]
        .find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? "";

      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );
      recorderRef.current = recorder;
      recordingChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        setError("Voice recording failed. Please try again.");
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
      };

      recorder.onstop = () => {
        const type = (recorder.mimeType || mimeType || "audio/webm").split(";", 1)[0].trim().toLowerCase();
        const extension = type === "audio/mp4" ? "m4a" : type === "audio/ogg" ? "ogg" : "webm";
        const blob = new Blob(recordingChunksRef.current, { type });
        if (blob.size > 0) {
          setSelectedFile(new File([blob], `voice-message.${extension}`, { type }));
          if (fileInput.current) fileInput.current.value = "";
        } else {
          setError("No audio was recorded. Please try again.");
        }
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
      };

      recorder.start();
      setRecording(true);
    } catch {
      setError("Microphone access was denied or unavailable.");
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
      setRecording(false);
    }
  }

  function stopVoiceRecording() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
  }


  useEffect(() => {
    if (!user?.id || !recipient || chatLock.status !== "unlocked") {
      setForwardContacts([]);
      return;
    }
    let cancelled = false;
    const loadForwardContacts = async () => {
      const { data, error: contactError } = await (supabase as any)
        .from("direct_messages")
        .select("sender_id, recipient_id")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (cancelled || contactError) return;
      const ids = new Set<string>();
      for (const row of data ?? []) {
        const otherId = row.sender_id === user.id ? row.recipient_id : row.sender_id;
        if (otherId && otherId !== user.id && otherId !== recipient) ids.add(otherId);
      }
      const contacts = await Promise.all([...ids].map(async (userId) => {
        const { data: profileData } = await (supabase as any).rpc("get_chat_recipient_profile", { p_user_id: userId });
        const profile = Array.isArray(profileData) ? profileData[0] : profileData;
        return {
          userId,
          displayName: profile?.display_name || "NEXORA User",
          handle: profile?.handle || "",
        };
      }));
      if (!cancelled) setForwardContacts(contacts.sort((a, b) => a.displayName.localeCompare(b.displayName)));
    };
    void loadForwardContacts();
    return () => { cancelled = true; };
  }, [user?.id, recipient, chatLock.status]);

  async function forwardMessage() {
    const message = forwardingMessage;
    if (!message || !user?.id || !forwardRecipient || forwarding) return;
    if (message.deleted_at || isMessageExpired(message.expires_at)) {
      setError("This message can no longer be forwarded.");
      setForwardingMessage(null);
      return;
    }
    setForwarding(true);
    setError("");
    let copiedMediaPath: string | null = null;
    try {
      if (message.media_path) {
        const { data: file, error: downloadError } = await supabase.storage
          .from("chat-media")
          .download(message.media_path);
        if (downloadError || !file) throw new Error("The attachment could not be copied for forwarding.");
        const extension = message.media_path.split(".").pop()?.toLowerCase() || "bin";
        copiedMediaPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        await uploadAccountStorageFile("chat-media", copiedMediaPath, file, {
          contentType: message.attachment_mime_type || file.type || "application/octet-stream",
          upsert: false,
        });
      }
      const payload = {
        sender_id: user.id,
        recipient_id: forwardRecipient,
        body: message.body ? `↪ Forwarded\n${message.body}` : "↪ Forwarded attachment",
        media_path: copiedMediaPath,
        media_type: message.media_type ?? null,
        attachment_name: message.attachment_name ?? null,
        attachment_mime_type: message.attachment_mime_type ?? null,
        attachment_size_bytes: message.attachment_size_bytes ?? null,
        location_latitude: message.location_latitude ?? null,
        location_longitude: message.location_longitude ?? null,
        location_accuracy_m: message.location_accuracy_m ?? null,
        location_captured_at: message.location_captured_at ?? null,
        shared_content_source: message.shared_content_source ?? null,
        shared_content_id: message.shared_content_id ?? null,
        shared_content_type: message.shared_content_type ?? null,
      };
      const { data, error: insertError } = await (supabase as any)
        .from("direct_messages")
        .insert(payload)
        .select("*")
        .single();
      if (insertError) throw insertError;
      if (forwardRecipient === recipient && data) {
        setMessages((current) => [...current.filter((item) => item.id !== data.id), data as DirectMessage]
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
      }
      toast.success("Message forwarded.");
      setForwardingMessage(null);
    } catch (reason) {
      if (copiedMediaPath) {
        await deleteAccountStorageFile("chat-media", copiedMediaPath).catch(() => undefined);
      }
      setError(reason instanceof Error ? reason.message : "Message could not be forwarded.");
    } finally {
      setForwarding(false);
    }
  }

  async function startDirectCall(kind: "audio" | "video") {
    if (!user?.id || !recipient || group || startingCall || dmConversationStatus !== "accepted") return;
    setStartingCall(true);
    setError("");
    const toastId = toast.loading(kind === "video" ? "Starting video call…" : "Starting voice call…");
    try {
      const { data, error: callError } = await (supabase as any).rpc("start_call", {
        p_callee_id: recipient,
        p_kind: kind,
      });
      if (callError || !data) {
        const message = callError?.message || "The call could not be started.";
        setError(message);
        toast.error(message, { id: toastId });
        return;
      }
      if (data.status === "busy") {
        toast.error("This person or you are already on another call.", { id: toastId });
        return;
      }
      window.dispatchEvent(new CustomEvent("nexora:call-invite-created", {
        detail: { invite: data as CallInvite },
      }));
      toast.success("Calling…", { id: toastId });
    } finally {
      setStartingCall(false);
    }
  }

  async function suggestSmartReplies() {
    if (!user?.id || smartRepliesLoading) return;
    const prompt = buildSmartReplyPrompt(
      messages
        .filter((message) => !isMessageExpired(message.expires_at))
        .map((message) => ({
          sender: message.sender_id === user.id ? "You" as const : "Them" as const,
          body: message.body ?? "",
          media_path: message.media_path ?? null,
          media_type: message.media_type ?? null,
          location_latitude: message.location_latitude ?? null,
          location_longitude: message.location_longitude ?? null,
          location_session_id: message.location_session_id ?? null,
          shared_content_id: message.shared_content_id ?? null,
        })),
    );
    if (!prompt) {
      setError("There is no recent text to use for reply suggestions.");
      return;
    }
    setSmartRepliesLoading(true);
    setError("");
    try {
      const result = await aiChat({ data: { messages: [{ role: "user", content: prompt }] } });
      if (result.error) {
        setError(result.error);
        setSmartReplies([]);
      } else {
        const suggestions = parseSmartReplySuggestions(result.text);
        setSmartReplies(suggestions);
        if (!suggestions.length) setError("No reply suggestions were returned. Please try again.");
      }
    } catch {
      setError("AI reply suggestions are unavailable right now.");
      setSmartReplies([]);
    } finally {
      setSmartRepliesLoading(false);
    }
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const inquiryMode = intent !== "dm";
    const body = inquiryMode
      ? [
          intent === "rates" ? "Rates inquiry" : intent === "details" ? "Details inquiry" : "Collaboration inquiry",
          `Deliverable / scope: ${inquiryDeliverable.trim()}`,
          `Budget: ${inquiryBudget.trim() || "Open to discussion"}`,
          `Timeline: ${inquiryTimeline.trim()}`,
          inquiryNotes.trim() ? `Additional details: ${inquiryNotes.trim()}` : "",
        ].filter(Boolean).join("\n")
      : draft.trim();
    const attachment = selectedFile;

    if ((!body && !attachment) || !user || !recipient || sending) return;
    if (dmBlockStatus !== "none") {
      setError(dmBlockStatus === "blocked_you" ? "This account has blocked messaging with you." : "Messaging is blocked or its privacy status could not be verified.");
      return;
    }
    if (dmConversationStatus === "pending" || dmConversationStatus === "declined" || dmConversationStatus === "hidden") {
      setError("This request is waiting for the recipient. You cannot send another message until it is accepted.");
      return;
    }
    if (inquiryMode && (!inquiryDeliverable.trim() || !inquiryTimeline.trim())) {
      setError("Add the deliverable or scope and your expected timeline before sending.");
      return;
    }

    if (recipient === user.id) {
      setError("You cannot message your own account.");
      return;
    }

    setSending(true);
    setError("");
    if (inquiryMode) {
      if (!navigator.onLine) { setError("Connect to the internet to submit a creator inquiry."); setSending(false); return; }
      const { error: inquiryError } = await (supabase as any).rpc("submit_creator_inquiry", {
        p_recipient_id: recipient, p_intent: intent, p_scope: inquiryDeliverable.trim(),
        p_budget: inquiryBudget.trim(), p_timeline: inquiryTimeline.trim(), p_notes: inquiryNotes.trim(),
      });
      if (inquiryError) { setError(inquiryError.message || "Could not submit your inquiry."); setSending(false); return; }
      toast.success("Your structured inquiry was submitted.");
      setSending(false);
      void navigate({ to: "/messages", search: { recipient: "", group: "", prompt: "", returnTo: "/profile" } });
      return;
    }
    const clientRequestId = attachment ? null : crypto.randomUUID();

    if (attachment && !navigator.onLine) {
      if (dmConversationStatus !== "accepted") {
        setError("Connect to the internet before sending an attachment in a new message request.");
        setSending(false);
        return;
      }
      const resolved = resolveChatAttachment(attachment);
      if (!resolved.ok) {
        setError(resolved.reason);
        setSending(false);
        return;
      }
      const actionId = crypto.randomUUID();
      const mediaPath = user.id + "/" + actionId + "." + resolved.extension;
      const blob: OfflineActionBlob = {
        id: crypto.randomUUID(),
        ownerId: user.id,
        blob: attachment,
        name: attachment.name,
        mimeType: resolved.contentType,
        size: attachment.size,
        bucket: "chat-media",
        path: mediaPath,
      };
      try {
        await enqueueOfflineAction({
          id: actionId,
          ownerId: user.id,
          kind: "message.direct",
          payload: { row: {
            recipient_id: recipient,
            body,
            media_path: mediaPath,
            media_type: resolved.mediaType,
            attachment_name: resolved.mediaType === "document" ? safeAttachmentName(attachment.name) : null,
            attachment_mime_type: resolved.mediaType === "document" ? resolved.contentType : null,
            attachment_size_bytes: resolved.mediaType === "document" ? attachment.size : null,
            reply_to_message_id: replyTarget?.id ?? null,
          } },
          blobs: [blob],
        });
        setDraft("");
        setSelectedFile(null);
        toast.info("Attachment saved on this device. It will upload and send when you reconnect.");
        window.dispatchEvent(new Event("nexora:outbox-updated"));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not save the attachment offline.");
      } finally {
        setSending(false);
      }
      return;
    }

    if (!attachment && !navigator.onLine) {
      if (dmConversationStatus !== "accepted") {
        setError("Connect to the internet to start a new message request securely.");
        setSending(false);
        return;
      }
      if (replyTarget) {
        setError("Reconnect to send a reply. Your reply remains in the composer.");
        setSending(false);
        return;
      }
      try {
        await queueTextMessage({ id: clientRequestId!, ownerId: user.id, kind: "direct", conversationId: recipient, body });
        setDraft("");
        toast.info("Message saved on this device. It will send when you reconnect.");
        window.dispatchEvent(new Event("nexora:outbox-updated"));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not save this message offline.");
      } finally {
        setSending(false);
      }
      return;
    }

    const { data: startedConversationId, error: startError } = await (supabase as any).rpc("start_dm_conversation", {
      p_recipient_id: recipient,
      p_intent: intent,
    });
    if (startError) {
      setError(startError.message || "This message request could not be started.");
      setSending(false);
      return;
    }
    const { data: startRow } = await (supabase as any).from("dm_conversations").select("status").eq("id", startedConversationId).maybeSingle();
    if (startRow?.status === "pending" && attachment) {
      await (supabase as any).rpc("cancel_empty_dm_request", { p_conversation_id: startedConversationId });
      setError("Message requests are text-only until the recipient accepts.");
      setSending(false);
      return;
    }
    let mediaPath: string | null = null;
    let mediaType: "image" | "video" | "audio" | "document" | null = null;
    let attachmentName: string | null = null;
    let attachmentMimeType: string | null = null;
    let attachmentSizeBytes: number | null = null;

    let uploadContentType: string | null = null;
    if (attachment) {
      const resolved = resolveChatAttachment(attachment);
      if (!resolved.ok) {
        setError(resolved.reason);
        setSending(false);
        return;
      }

      mediaType = resolved.mediaType;
      uploadContentType = resolved.contentType;
      mediaPath = `${user.id}/${crypto.randomUUID()}.${resolved.extension}`;
      if (mediaType === "document") {
        attachmentName = safeAttachmentName(attachment.name);
        attachmentMimeType = resolved.contentType;
        attachmentSizeBytes = attachment.size;
      }
    }

    let insertedMessage: DirectMessage | null = null;
    const insertMessage = async () => {
      const { data, error: sendError } = await (supabase as any)
        .from("direct_messages")
        .insert({
          sender_id: user.id,
          recipient_id: recipient,
          body,
          media_path: mediaPath,
          media_type: mediaType,
          attachment_name: attachmentName,
          attachment_mime_type: attachmentMimeType,
          attachment_size_bytes: attachmentSizeBytes,
          reply_to_message_id: replyTarget?.id ?? null,
          ...(clientRequestId ? { client_request_id: clientRequestId } : {}),
        })
        .select("*")
        .single();
      if (!sendError && data) insertedMessage = data as DirectMessage;
      return { error: sendError };
    };

    const optimisticId = `optimistic-${crypto.randomUUID()}`;
    const optimisticCreatedAt = new Date().toISOString();
    const optimisticMessage: DirectMessage = {
      id: optimisticId,
      sender_id: user.id,
      recipient_id: recipient,
      body,
      media_path: mediaPath,
      media_type: mediaType,
      attachment_name: attachmentName,
      attachment_mime_type: attachmentMimeType,
      attachment_size_bytes: attachmentSizeBytes,
      reply_to_message_id: replyTarget?.id ?? null,
      created_at: optimisticCreatedAt,
      delivered_at: null,
      seen_at: null,
    };
    let localPreviewUrl: string | null = null;
    if (attachment) {
      localPreviewUrl = URL.createObjectURL(attachment);
      setMediaUrls((current) => ({ ...current, [optimisticId]: localPreviewUrl! }));
    }
    setMessages((current) => [...current, optimisticMessage]);

    const result = mediaPath
      ? await uploadThenInsertAttachment(
          async () => {
            try {
              await uploadAccountStorageFile("chat-media", mediaPath!, attachment!, {
                contentType: uploadContentType || attachment!.type || "application/octet-stream",
                upsert: false,
              });
              return { error: null };
            } catch (error) {
              return { error };
            }
          },
          insertMessage,
          async () => { await deleteAccountStorageFile("chat-media", mediaPath!); },
        )
      : await insertMessage();

    if (result.error && !mediaPath && clientRequestId && !replyTarget && isLikelyNetworkFailure(result.error)) {
      try {
        await queueTextMessage({ id: clientRequestId, ownerId: user.id, kind: "direct", conversationId: recipient, body });
        setDraft("");
        toast.info("Connection dropped. Your message is saved and will send when you reconnect.");
        window.dispatchEvent(new Event("nexora:outbox-updated"));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "The connection dropped and this message could not be saved.");
      } finally {
        setSending(false);
      }
      return;
    }

    if (result.error) {
      if (startedConversationId) {
        await (supabase as any).rpc("cancel_empty_dm_request", { p_conversation_id: startedConversationId });
      }
      setMessages((current) => current.filter((message) => message.id !== optimisticId));
      setMediaUrls((current) => {
        const next = { ...current };
        delete next[optimisticId];
        return next;
      });
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      const detail = result.error && typeof result.error === "object" && "message" in result.error
        ? String((result.error as { message?: unknown }).message ?? "")
        : "";
      setError(mediaPath
        ? detail ? `Attachment could not be sent: ${detail}` : "Attachment could not be sent. Please try again."
        : detail ? `Message could not be sent: ${detail}` : "Message could not be sent. Please try again.");
      setSending(false);
      return;
    }

    if (startedConversationId) {
      const { data: startedRow } = await (supabase as any).from("dm_conversations").select("status").eq("id", startedConversationId).maybeSingle();
      setDmConversationStatus(startedRow?.status ?? null);
    }
    setDraft("");
    setInquiryDeliverable("");
    setInquiryBudget("");
    setInquiryTimeline("");
    setInquiryNotes("");
    setSelectedFile(null);
    setReplyTarget(null);
    if (fileInput.current) fileInput.current.value = "";
    setSending(false);
    if (mediaPath) {
      void supabase.storage.from("chat-media").createSignedUrl(mediaPath, 3600).then(({ data }) => {
        if (data?.signedUrl) {
          const finalMessageId = insertedMessage?.id ?? optimisticId;
          setMediaUrls((current) => {
            const next = { ...current };
            delete next[optimisticId];
            next[finalMessageId] = data.signedUrl;
            return next;
          });
          if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
        }
      });
    }
    // Replace the optimistic bubble locally; do not refetch or remount the conversation.
    if (insertedMessage) {
      setMessages((current) => [
        ...current.filter((message) => message.id !== optimisticId && message.id !== insertedMessage!.id),
        insertedMessage!,
      ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
    }
  }

  async function respondToCreatorInquiry(inquiryId: string, action: "accept" | "decline" | "hide" | "block") {
    const { error: responseError } = await (supabase as any).rpc("respond_to_creator_inquiry", { p_inquiry_id: inquiryId, p_action: action });
    if (responseError) { toast.error(responseError.message || "Could not update this inquiry."); return; }
    setCreatorInquiryInbox((current) => current.filter((item) => item.id !== inquiryId));
    setSentCreatorInquiries((current) => current.filter((item) => item.id !== inquiryId));
    if (action === "hide") setHiddenCreatorInquiries((current) => [...current, ...creatorInquiryInbox.filter((item) => item.id === inquiryId)]);
    if (action === "accept") { toast.success("Inquiry accepted. A private chat is now available."); setInboxFilter("all"); }
    else if (action === "block") toast.success("This account is blocked from messaging you.");
    else if (action === "hide") toast.success("Inquiry moved out of your Requests.");
    else toast.success("Inquiry declined silently.");
    setRefresh((value) => value + 1);
  }

  async function blockCurrentConversation() {
    if (!user?.id || !recipient || blockActionLoading) return;
    setBlockActionLoading(true);
    const { error: blockError } = await (supabase as any).rpc("block_dm_contact", { p_other_user_id: recipient });
    if (blockError) {
      toast.error(blockError.message || "Could not block this account from messaging you.");
      setBlockActionLoading(false);
      return;
    }
    setDmBlockStatus("blocked_by_me");
    setDmConversationStatus("hidden");
    setMessages([]);
    setShareContentOpen(false);
    setBlockConfirmOpen(false);
    setRefresh((value) => value + 1);
    toast.success("This account is blocked from messaging you.");
    setBlockActionLoading(false);
  }

  async function unblockCurrentConversation() {
    if (!user?.id || !recipient || blockActionLoading) return;
    setBlockActionLoading(true);
    const { error: unblockError } = await (supabase as any).rpc("unblock_dm_contact", { p_other_user_id: recipient });
    if (unblockError) {
      toast.error(unblockError.message || "Could not unblock this account.");
      setBlockActionLoading(false);
      return;
    }
    setDmBlockStatus("none");
    // Unblocking does not silently reopen an old conversation; a fresh request is required.
    setDmConversationStatus("hidden");
    setRefresh((value) => value + 1);
    toast.success("Messaging block removed. Start a new request to reopen contact.");
    setBlockActionLoading(false);
  }

  async function respondToDmRequest(conversationId: string, action: "accept" | "decline" | "hide" | "block") {
    const { data, error: responseError } = await (supabase as any).rpc("respond_to_dm_request", { p_conversation_id: conversationId, p_action: action });
    if (responseError) { toast.error(responseError.message || "Could not update this request."); return; }
    setRequestInbox((current) => current.filter((item) => item.conversationId !== conversationId));
    setHiddenInbox((current) => action === "hide" ? current : current.filter((item) => item.conversationId !== conversationId));
    if (action === "hide") toast.success("Request moved to Hidden.");
    else if (action === "block") toast.success("Messages between these accounts are blocked.");
    else if (action === "decline") toast.success("Request declined silently.");
    else { toast.success("Request accepted. You can now chat normally."); setInboxFilter("all"); }
    setRefresh((value) => value + 1);
  }

  if (!ready) {
    return <div className="p-8 text-center">Checking your account...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-8 text-center">
        <h1 className="text-xl font-bold">Sign in to send messages</h1>
        <Button asChild>
          <a href="/auth">Sign in</a>
        </Button>
      </div>
    );
  }
if (recipient && chatLock.status !== "unlocked") {
  return <ChatLockPanel lock={chatLock} />;
}
if (group) {
  return (
    <GroupChat
      groupId={group}
      userId={user.id}
      onBack={() => { void navigate({ to: "/messages", search: { recipient: "", group: "", prompt: "", returnTo: "/profile" } }); }}
    />
  );
}

if (!recipient && !group) {
  const combinedInbox = [
    ...groupInbox.map((item) => ({ kind: "group" as const, ...item, unreadCount: 0, isOnline: false })),
    ...inbox.map((item) => ({
      kind: "direct" as const,
      userId: item.userId,
      displayName: item.displayName,
      handle: item.handle,
      avatarUrl: item.avatarUrl,
      lastMessage: item.lastMessage,
      lastMessageAt: item.lastMessageAt,
      unreadCount: item.unreadCount,
      isOnline: item.isOnline,
    })),
  ];
  const orderedInbox = sortConversationsByPreference(combinedInbox, conversationPreferences, inboxFilter === "archived" ? "archived" : "active");

  const normalizedSearch = inboxSearch.trim().toLowerCase();
  const visibleChannelInbox = channelInbox.filter((channel) =>
    !normalizedSearch || (channel.name + " " + channel.lastMessage).toLowerCase().includes(normalizedSearch)
  );
  const visibleInbox = orderedInbox.filter((conversation) => {
    if (inboxFilter === "requests" || inboxFilter === "hidden" || inboxFilter === "channels") return false;
    const isGroup = conversation.kind === "group";
    if (inboxFilter === "groups" && !isGroup) return false;
    if (inboxFilter === "unread" && (isGroup || conversation.unreadCount === 0)) return false;
    if (!normalizedSearch) return true;
    return [isGroup ? conversation.name : conversation.displayName, !isGroup ? conversation.handle : "", conversation.lastMessage]
      .join(" ").toLowerCase().includes(normalizedSearch);
  });

  return (
    <main className={`messages-theme-root mx-auto flex h-full min-h-0 w-full max-w-none flex-col overflow-hidden bg-[#080611] px-0 py-0 text-[#f8fafc] ${messagesTheme === "light" ? "messages-theme-light" : ""}`}>
      <style>{`
        .messages-theme-light { background:#f8fafc!important; color:#0f172a!important; }
        .messages-theme-light [class*="bg-[#202c33]"], .messages-theme-light [class*="bg-[#111b21]"], .messages-theme-light [class*="bg-[#0b141a]"] { background:#fff!important; color:#0f172a!important; border-color:#e2e8f0!important; }
        .messages-theme-light [class*="text-[#e9edef]"], .messages-theme-light [class*="text-[#c3cbd0]"], .messages-theme-light [class*="text-[#aebac1]"] { color:#334155!important; }
        .messages-theme-light [class*="bg-[#005c4b]"] { background:#d1fae5!important; color:#065f46!important; }
        .messages-theme-light input, .messages-theme-light textarea { background:#f8fafc!important; color:#0f172a!important; border-color:#cbd5e1!important; }
        .messages-theme-light .messages-inbox-toolbar h1 { color:#0f172a!important; }
        .messages-theme-light .messages-inbox-toolbar [class*="bg-[#17242b]"] { background:#f1f5f9!important; border-color:#cbd5e1!important; }
        .messages-theme-light .messages-inbox-toolbar [class*="text-[#dce5e9]"] { color:#334155!important; }
        .messages-theme-root #messages-status [aria-label="Stories"] { margin:0!important; border:0!important; padding:0!important; }
        .messages-theme-root #messages-status > div { margin:0!important; }
        .messages-theme-root #messages-status button > span:first-child { width:64px!important;height:64px!important; }
        .messages-theme-root #messages-status img { width:100%!important;height:100%!important; }
        .messages-theme-root #messages-status { border:0!important;background:transparent!important;padding:2px 14px 0!important; }
        .messages-theme-root .messages-scroll-body { scrollbar-width:thin;scrollbar-color:rgba(139,92,246,.45) transparent; }
        .messages-theme-root .messages-scroll-body::-webkit-scrollbar { width:4px; }
        .messages-theme-root .messages-scroll-body::-webkit-scrollbar-thumb { background:rgba(139,92,246,.45);border-radius:999px; }
      `}</style>
      <div className="messages-scroll-body min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
      <MessagesInboxToolbar
        messagesTheme={messagesTheme}
        onToggleTheme={toggleMessagesTheme}
        showStarredMessages={showStarredMessages}
        onToggleStarredMessages={() => setShowStarredMessages((value) => !value)}
        onShowArchived={() => setInboxFilter("archived")}
        onGoToStatus={() => document.getElementById("messages-status")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        inboxSearch={inboxSearch}
        onInboxSearchChange={setInboxSearch}
        inboxFilter={inboxFilter}
        onInboxFilterChange={setInboxFilter}
        requestCount={requestInbox.length + creatorInquiryInbox.length}
        unreadCount={inbox.reduce((total, item) => total + item.unreadCount, 0)}
        groupCount={groupInbox.length}
        channelCount={channelInbox.length}
        actions={<CreateGroupDialog
          userId={user.id}
          onCreated={(groupId) => {
            void navigate({ to: "/messages", search: { recipient: "", group: groupId, prompt: "", returnTo: "/profile" } });
          }}
        />}
      >
      <div id="messages-status" className="shrink-0 scroll-mt-3">
        <NexoraStories />
      </div>

      {showStarredMessages && (
        <section aria-label="Starred messages" className="shrink-0 border-b border-[#26343b] bg-[#111b21] px-3 py-2 sm:px-5">
          <div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><Star className="h-4 w-4 fill-current text-amber-400" /> Starred messages</h2><button type="button" onClick={() => setShowStarredMessages(false)} className="text-xs text-muted-foreground hover:underline">Close</button></div>
          {starredMessages.length === 0 ? <p className="py-4 text-center text-xs text-muted-foreground">No starred messages yet. Tap the star on a message to save it here.</p> : <div className="max-h-48 space-y-1.5 overflow-y-auto">
            {starredMessages.map((message) => {
              const otherUserId = message.sender_id === user.id ? message.recipient_id : message.sender_id;
              return <button key={message.id} type="button" onClick={() => { setShowStarredMessages(false); void navigate({ to: "/messages", search: { recipient: otherUserId, group: "", prompt: "", returnTo: "/profile" } }); }} className="flex w-full items-center gap-3 rounded-lg border border-[#34434a] p-3 text-left hover:bg-[#202c33]">
                <Star className="h-4 w-4 shrink-0 fill-current text-amber-400" /><span className="min-w-0 flex-1 truncate text-sm">{message.body || (message.media_type ? `Shared ${message.media_type}` : "Message")}</span><span className="shrink-0 text-[10px] text-muted-foreground">{formatMessageTime(message.created_at)}</span>
              </button>;
            })}
          </div>}
        </section>
      )}
      </MessagesInboxToolbar>
      <div className="px-[14px] pb-6 pt-0">
      {!inboxLoading && (inboxFilter === "all" || inboxFilter === "channels") && visibleChannelInbox[0] && (
        <section className="mt-3 flex min-h-[52px] items-center justify-between gap-3 rounded-t-[18px] border border-violet-400/20 bg-violet-700/20 px-3.5 py-3" aria-label="Featured broadcast channel">
          <Link to="/channels/$channelId" params={{ channelId: visibleChannelInbox[0].channelId }} className="flex min-w-0 items-center gap-2 text-[13px] font-bold text-[#f8fafc]">
            <Radio className="h-4 w-4 shrink-0 text-violet-300" />
            <span className="min-w-0 truncate">{visibleChannelInbox[0].name}: {visibleChannelInbox[0].lastMessage}</span>
          </Link>
          <Link to="/channels" className="shrink-0 text-[13px] font-bold text-sky-400">Broadcast ›</Link>
        </section>
      )}
      {inboxFilter === "requests" && !inboxLoading && (
        <section className="mb-5 space-y-2" aria-label="Message requests">
          {requestInbox.length === 0 && sentRequestInbox.length === 0 && creatorInquiryInbox.length === 0 && sentCreatorInquiries.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No message requests.</p> : <>
          {requestInbox.length === 0 ? <p className="py-3 text-xs text-muted-foreground">No incoming requests.</p> : requestInbox.map((request) => (
            <article key={request.conversationId} className="rounded-xl border bg-card p-3">
              <div className="flex items-center gap-3">
                {request.avatarUrl ? <img src={request.avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/15 font-semibold">{request.displayName.charAt(0).toUpperCase()}</span>}
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{request.displayName}</p><p className="text-xs text-muted-foreground">@{request.handle || "nexora-member"} · Message request</p></div>
                <span className="text-[10px] text-muted-foreground">{formatMessageTime(request.createdAt)}</span>
              </div>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-primary">{request.intent === "rates" ? "Rates inquiry" : request.intent === "details" ? "Details inquiry" : request.intent === "collab" ? "Collaboration inquiry" : "Direct message request"}</p>
              <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">{request.lastMessage}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" className="flex-1" onClick={() => void respondToDmRequest(request.conversationId, "accept")}>Accept</Button>
                <Button size="sm" variant="outline" className="flex-1" onClick={() => void respondToDmRequest(request.conversationId, "decline")}>Decline</Button>
                <Button size="sm" variant="ghost" onClick={() => void respondToDmRequest(request.conversationId, "hide")}>Restrict</Button>
                <Button size="sm" variant="destructive" onClick={() => void respondToDmRequest(request.conversationId, "block")}>Block DMs</Button>
              </div>
            </article>
          ))}
          {creatorInquiryInbox.length > 0 && <div className="space-y-2 pt-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Creator inquiries</h3>{creatorInquiryInbox.map((inquiry) => <article key={inquiry.id} className="rounded-xl border border-primary/20 bg-card p-3"><div className="flex items-center gap-3">{inquiry.avatarUrl ? <img src={inquiry.avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/15 font-semibold">{inquiry.displayName.charAt(0).toUpperCase()}</span>}<div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{inquiry.displayName}</p><p className="text-xs text-muted-foreground">@{inquiry.handle || "nexora-member"} · {inquiry.intent === "rates" ? "Rates inquiry" : inquiry.intent === "details" ? "Details inquiry" : "Collaboration inquiry"}</p></div><span className="text-[10px] text-muted-foreground">{formatMessageTime(inquiry.createdAt)}</span></div><div className="mt-3 space-y-1 rounded-lg bg-muted/50 p-3 text-sm"><p><span className="font-semibold">Scope:</span> {inquiry.scope}</p><p><span className="font-semibold">Budget:</span> {inquiry.budget || "Open to discussion"}</p><p><span className="font-semibold">Timeline:</span> {inquiry.timeline}</p>{inquiry.notes && <p className="whitespace-pre-wrap"><span className="font-semibold">Details:</span> {inquiry.notes}</p>}</div><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" className="flex-1" onClick={() => void respondToCreatorInquiry(inquiry.id, "accept")}>Accept & chat</Button><Button size="sm" variant="outline" className="flex-1" onClick={() => void respondToCreatorInquiry(inquiry.id, "decline")}>Decline</Button><Button size="sm" variant="ghost" onClick={() => void respondToCreatorInquiry(inquiry.id, "hide")}>Hide</Button><Button size="sm" variant="destructive" onClick={() => void respondToCreatorInquiry(inquiry.id, "block")}>Block</Button></div></article>)}</div>}
          {sentCreatorInquiries.length > 0 && <div className="space-y-2 pt-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sent inquiries</h3>{sentCreatorInquiries.map((inquiry) => <div key={inquiry.id} className="flex items-center gap-3 rounded-xl border p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-muted font-semibold">{inquiry.displayName.charAt(0).toUpperCase()}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{inquiry.displayName}</p><p className="text-xs text-muted-foreground">Awaiting response · {inquiry.intent} inquiry</p></div></div>)}</div>}
          {sentRequestInbox.length > 0 && <div className="space-y-2 pt-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sent requests</h3>{sentRequestInbox.map((request) => <div key={request.conversationId} className="flex items-center gap-3 rounded-xl border p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-muted font-semibold">{request.displayName.charAt(0).toUpperCase()}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{request.displayName}</p><p className="text-xs text-muted-foreground">Awaiting response · one message sent</p></div></div>)}</div>}
          </>}
        </section>
      )}
      {inboxFilter === "hidden" && !inboxLoading && (
        <section className="mb-5 space-y-2" aria-label="Hidden message requests">
          {hiddenInbox.length === 0 && hiddenCreatorInquiries.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No hidden requests.</p> : <>{hiddenInbox.map((request) => <div key={request.conversationId} className="flex items-center gap-3 rounded-xl border p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-muted font-semibold">{request.displayName.charAt(0).toUpperCase()}</span><div className="min-w-0"><p className="truncate text-sm font-semibold">{request.displayName}</p><p className="text-xs text-muted-foreground">Hidden message request · preview concealed</p></div></div>)}{hiddenCreatorInquiries.map((inquiry) => <div key={inquiry.id} className="flex items-center gap-3 rounded-xl border p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-muted font-semibold">{inquiry.displayName.charAt(0).toUpperCase()}</span><div className="min-w-0"><p className="truncate text-sm font-semibold">{inquiry.displayName}</p><p className="text-xs text-muted-foreground">Hidden creator inquiry · preview concealed</p></div></div>)}</>}
        </section>
      )}
      {!inboxLoading && (inboxFilter === "all" || inboxFilter === "channels") && visibleChannelInbox.length > 1 && (
        <section className="mb-3 overflow-hidden rounded-b-[18px] border border-t-0 border-violet-400/20 bg-[#140f24]/95" aria-label="Broadcast channels">
          {visibleChannelInbox.slice(1).map((channel) => (
            <Link key={channel.channelId} to="/channels/$channelId" params={{ channelId: channel.channelId }} className="flex items-center gap-3 rounded-xl border bg-card p-3 transition hover:bg-muted/50">
              <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/15 text-violet-300">{channel.avatarUrl ? <img src={channel.avatarUrl} alt="" className="h-full w-full object-cover" /> : <span className="text-xl">{channel.avatarIcon || "📣"}</span>}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{channel.name}</span><span className="block truncate text-xs text-muted-foreground">{channel.unreadCount > 0 ? `${channel.unreadCount} new updates · ` : ""}{channel.lastMessage}</span></span>
              {channel.unreadCount > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{channel.unreadCount > 99 ? "99+" : channel.unreadCount}</span>}
              <Radio className="h-4 w-4 shrink-0 text-violet-400" />
            </Link>
          ))}
        </section>
      )}
      <div className="mt-2 flex justify-center py-1"><button type="button" onClick={() => setInboxFilter("hidden")} className="text-xs text-muted-foreground underline-offset-4 hover:underline">Hidden requests ({hiddenInbox.length + hiddenCreatorInquiries.length})</button></div>
      {inboxLoading ? (
        <p className="py-10 text-center text-muted-foreground">
          Loading conversations...
        </p>
      ) : error && inbox.length === 0 && groupInbox.length === 0 && channelInbox.length === 0 ? (
        <p className="py-10 text-center text-destructive">{error}</p>
      ) : combinedInbox.length === 0 && visibleChannelInbox.length === 0 && (inboxFilter === "requests" ? requestInbox.length === 0 && sentRequestInbox.length === 0 && creatorInquiryInbox.length === 0 && sentCreatorInquiries.length === 0 : inboxFilter === "hidden" ? hiddenInbox.length === 0 && hiddenCreatorInquiries.length === 0 : true) ? (
        <div className="py-12 text-center">
          <h2 className="font-semibold">No conversations yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Visit someone's public profile and tap Message to start chatting.
          </p>
          <Button asChild className="mt-4">
            <a href="/explore">Explore people</a>
          </Button>
        </div>
      ) : (
        <div className="mt-3 overflow-hidden rounded-[22px] border border-violet-400/20 bg-[#140f24]/95">
          {inboxFilter === "requests" || inboxFilter === "hidden" || inboxFilter === "channels" ? null : visibleInbox.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#a6a3c2]">No conversations match this search or filter.</p>
          ) : visibleInbox.map((conversation) => {
            const isGroup = conversation.kind === "group";
            const title = isGroup ? conversation.name : conversation.displayName;
            const search = isGroup
              ? { recipient: "", group: conversation.groupId, prompt: "", returnTo: "/profile" }
              : { recipient: conversation.userId, group: "", prompt: "", returnTo: "/profile" };
            return (
              <div key={isGroup ? "group-" + conversation.groupId : "direct-" + conversation.userId} className="flex items-center gap-2 border-b border-violet-400/[0.12] px-[14px] py-[14px] transition last:border-b-0 hover:bg-white/[0.035]">
                <Link to="/messages" search={search} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-[#f8fafc]">
                  <MessagesConversationPreview
                    title={title}
                    avatarUrl={conversation.avatarUrl}
                    isGroup={isGroup}
                    isOnline={!isGroup && conversation.isOnline}
                    lastMessage={conversation.lastMessage}
                    lastMessageTime={formatMessageTime(conversation.lastMessageAt)}
                    unreadCount={isGroup ? 0 : conversation.unreadCount}
                  />
                </Link>
                <div className="flex shrink-0 items-center gap-0 sm:gap-0.5">
                  <button type="button" aria-label={`Toggle pin for ${title}`} title="Pin / unpin" onClick={() => void updateConversationPreference(isGroup ? "group" : "direct", isGroup ? conversation.groupId : conversation.userId, "pinned")} className={`rounded-lg p-1.5 hover:bg-[#34434a] ${conversationPreferences.some((item) => item.conversationKind === (isGroup ? "group" : "direct") && item.conversationId === (isGroup ? conversation.groupId : conversation.userId) && item.pinned) ? "text-[#00a884]" : "text-[#8696a0]"}`}><Pin className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Toggle mute for ${title}`} title="Mute / unmute" onClick={() => void updateConversationPreference(isGroup ? "group" : "direct", isGroup ? conversation.groupId : conversation.userId, "muted")} className={`rounded-lg p-1.5 hover:bg-[#34434a] ${conversationPreferences.some((item) => item.conversationKind === (isGroup ? "group" : "direct") && item.conversationId === (isGroup ? conversation.groupId : conversation.userId) && item.muted) ? "text-[#00a884]" : "text-[#8696a0]"}`}><VolumeX className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Toggle archive for ${title}`} title="Archive / restore" onClick={() => void updateConversationPreference(isGroup ? "group" : "direct", isGroup ? conversation.groupId : conversation.userId, "archived")} className="rounded-lg p-1.5 text-[#8696a0] hover:bg-[#34434a]"><Archive className="h-4 w-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>
      </div>
    </main>
  );
}

if (recipient === user.id) {
  return (
    <div className="p-8 text-center">
      Invalid conversation.
    </div>
  );
}
  
  const recipientName = profile?.display_name || "NEXORA User";

  return (
    <main className={`messages-theme-root mx-auto flex h-[calc(100dvh-4rem)] min-h-0 min-w-0 w-full max-w-5xl flex-col gap-0 overflow-hidden bg-[#0b141a] px-0 pb-0 pt-0 text-[#e9edef] sm:px-0 ${messagesTheme === "light" ? "messages-theme-light" : ""}`}>
      <style>{`
        .messages-theme-light { background:#f8fafc!important; color:#0f172a!important; }
        .messages-theme-light [class*="bg-[#202c33]"], .messages-theme-light [class*="bg-[#111b21]"], .messages-theme-light [class*="bg-[#0b141a]"] { background:#fff!important; color:#0f172a!important; border-color:#e2e8f0!important; }
        .messages-theme-light [class*="text-[#e9edef]"], .messages-theme-light [class*="text-[#c3cbd0]"], .messages-theme-light [class*="text-[#aebac1]"] { color:#334155!important; }
        .messages-theme-light input, .messages-theme-light textarea { background:#f8fafc!important; color:#0f172a!important; border-color:#cbd5e1!important; }
      `}</style>
      <header className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b border-[#26343b] bg-[#202c33]/95 px-3 py-3 backdrop-blur sm:px-5">
        <Button variant="ghost" size="icon" asChild>
          <a href={returnTo} aria-label="Back to profile">
            <ArrowLeft />
          </a>
        </Button>

        <ConversationDetailsSheet
          title={recipientName}
          subtitle={remoteActivity.some((activity) => activity.activity === "recording")
            ? "Recording audio…"
            : remoteActivity.some((activity) => activity.activity === "typing")
              ? "Typing…"
              : recipientStatus}
          avatarUrl={profile?.avatar_url}
          initials={recipientName.charAt(0).toUpperCase()}
          chatKind="direct"
          chatId={recipient}
          lock={chatLock}
          profileHref={recipient ? `/u/${recipient}` : undefined}
          trailing={(
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={dmConversationStatus !== "accepted" || dmBlockStatus !== "none"} onClick={() => setShareContentOpen(true)}>Share Nexora content</Button>
              {dmBlockStatus === "none" && (
                <Button type="button" variant="outline" size="sm" disabled={blockActionLoading} onClick={() => setBlockConfirmOpen(true)}>Block account</Button>
              )}
              {dmBlockStatus === "blocked_by_me" && (
                <Button type="button" variant="outline" size="sm" disabled={blockActionLoading} onClick={() => void unblockCurrentConversation()}>
                  {blockActionLoading ? "Updating…" : "Unblock account"}
                </Button>
              )}
              {dmBlockStatus === "blocked_you" && <span className="text-xs text-muted-foreground">This account has blocked you.</span>}
              {(dmBlockStatus === "loading" || dmBlockStatus === "unknown") && <span className="text-xs text-muted-foreground">Checking messaging privacy…</span>}
              <NexoraConfirmDialog
                open={blockConfirmOpen}
                onOpenChange={setBlockConfirmOpen}
                title={`Block ${recipientName}?`}
                description="They will no longer be able to send you messages or start a new conversation. This chat will move out of your active inbox. You can unblock them later, but the old conversation will not automatically reopen."
                confirmLabel={blockActionLoading ? "Blocking…" : "Block account"}
                confirmDisabled={blockActionLoading}
                onConfirm={() => void blockCurrentConversation()}
              />
            </div>
          )}
        />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button type="button" variant="outline" size="icon" aria-label={messagesTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleMessagesTheme}>{messagesTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
          <Button type="button" variant="outline" size="icon" aria-label="Start voice call" disabled={!user?.id || !recipient || startingCall || dmConversationStatus !== "accepted" || dmBlockStatus !== "none"} onClick={() => void startDirectCall("audio")}>
            <Phone className="h-4 w-4" />
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label="Start video call" disabled={!user?.id || !recipient || startingCall || dmConversationStatus !== "accepted" || dmBlockStatus !== "none"} onClick={() => void startDirectCall("video")}>
            <Video className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {dmConversationStatus === "pending" && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          <p className="font-semibold">Message request pending</p>
          <p className="mt-1 text-xs text-muted-foreground">Only the first message is available until the recipient accepts. Typing, read receipts, media and calls stay off.</p>
        </div>
      )}
      {dmConversationStatus === "declined" && <div className="rounded-xl border p-4 text-center text-sm text-muted-foreground">This message request was declined.</div>}
      {dmConversationStatus === "hidden" && <div className="rounded-xl border p-4 text-center text-sm text-muted-foreground">This message request is hidden.</div>}
      <div
        ref={log}
        className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[#0b141a] px-2 py-4 sm:px-5"
        aria-live="polite"
        role="log"
      >
        {loading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Loading messages...
          </p>
        ) : error && messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-destructive">
            {error}
          </p>
        ) : visibleMessages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No messages yet. Send the first message.
          </p>
        ) : (
          visibleMessages.map((message, index) => {
            const mine = message.sender_id === user.id;
            const showDateDivider = shouldShowDateDivider(message.created_at, visibleMessages[index - 1]?.created_at);

            return (
              <div key={message.id} ref={(node) => { messageRefs.current[message.id] = node; }} onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const start = touchStartX.current; touchStartX.current = null; if (start !== null && (event.changedTouches[0]?.clientX ?? start) - start > 60) setReplyTarget(message); }} className="space-y-2">
                {showDateDivider && (
                  <div className="sticky top-1 z-10 flex justify-center py-1">
                    <span className="rounded-full border bg-background/90 px-3 py-1 text-[10px] font-medium text-muted-foreground shadow-sm backdrop-blur">{getMessageDateLabel(message.created_at)}</span>
                  </div>
                )}
                <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`mx-3 max-w-[82%] min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl px-3 py-2.5 ${
                    mine
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted"
                  }`}
                >
                  {message.deleted_at ? (
                    <p className="py-2 text-sm italic opacity-75">This message was deleted</p>
                  ) : (
                    <>
                  {message.reply_to_message_id && (
                    <button type="button" onClick={() => messageRefs.current[message.reply_to_message_id!]?.scrollIntoView({ behavior: "smooth", block: "center" })} className="mb-2 block w-full rounded-lg border-l-2 border-primary/70 bg-background/20 px-2 py-1 text-left text-xs">
                      <span className="block font-semibold">Replying to</span>
                      <span className="block truncate opacity-80">{messages.find((item) => item.id === message.reply_to_message_id)?.body || "Original message unavailable"}</span>
                    </button>
                  )}
                  {message.media_path && mediaUrls[message.id] && (
                    message.media_type === "document" ? (
                      <MessageAttachment
                        url={mediaUrls[message.id]}
                        fileName={message.attachment_name}
                        mimeType={message.attachment_mime_type}
                        sizeBytes={message.attachment_size_bytes}
                      />
                    ) : message.media_type === "video" ? (
                      <MessageAttachment url={mediaUrls[message.id]} fileName={message.attachment_name ?? "Video attachment.mp4"} mimeType={message.attachment_mime_type ?? "video/mp4"} sizeBytes={message.attachment_size_bytes} />
                    ) : message.media_type === "audio" ? (
                      <VoiceNotePlayer src={mediaUrls[message.id]} mine={mine} />
                    ) : (
                      <MessageAttachment url={mediaUrls[message.id]} fileName={message.attachment_name ?? "Photo attachment.jpg"} mimeType={message.attachment_mime_type ?? "image/jpeg"} sizeBytes={message.attachment_size_bytes} />
                    )
                  )}
                  {message.location_session_id ? (
                    <LocationShareCard sessionId={message.location_session_id} topic={directActivityTopic} />
                  ) : message.location_latitude !== null && message.location_latitude !== undefined
                    && message.location_longitude !== null && message.location_longitude !== undefined
                    && message.location_captured_at ? (
                    <LocationShareCard oneTime={{
                      latitude: message.location_latitude,
                      longitude: message.location_longitude,
                      accuracyM: message.location_accuracy_m ?? null,
                      capturedAt: message.location_captured_at,
                    }} />
                  ) : null}
                  {message.shared_content_source && message.shared_content_id && message.shared_content_type && (
                    <SharedContentCard
                      source={message.shared_content_source}
                      contentId={message.shared_content_id}
                      contentType={message.shared_content_type}
                    />
                  )}
                  {message.body && (
                    <p className="whitespace-pre-wrap text-sm">
                      {message.body}
                    </p>
                  )}
                  <div className="mt-1 flex items-center justify-end gap-2 text-[10px] opacity-80">
                    <button type="button" onClick={() => void toggleMessageStar(message)} aria-label={starredMessageIds.includes(message.id) ? "Remove message from Starred" : "Add message to Starred"} title={starredMessageIds.includes(message.id) ? "Unstar message" : "Star message"} className={`inline-flex items-center gap-1 underline-offset-2 hover:underline ${starredMessageIds.includes(message.id) ? "text-amber-400" : ""}`}><Star className={`h-3.5 w-3.5 ${starredMessageIds.includes(message.id) ? "fill-current" : ""}`} /> {starredMessageIds.includes(message.id) ? "Starred" : "Star"}</button>
                    <button type="button" onClick={() => setReplyTarget(message)} className="underline-offset-2 hover:underline">Reply</button>
                    {!message.deleted_at && (
                      <button type="button" onClick={() => { setForwardingMessage(message); setForwardRecipient(""); }} className="underline-offset-2 hover:underline" aria-label="Forward message">Forward</button>
                    )}
                    {mine && message.body && !message.media_path && message.location_latitude == null && !message.location_session_id && !message.shared_content_id && (
                      <button type="button" onClick={() => void editMessage(message)} className="underline-offset-2 hover:underline" aria-label="Edit message">Edit</button>
                    )}
                    {mine && <><button type="button" onClick={() => setPendingDeleteMessage(message)} className="underline-offset-2 hover:underline" aria-label="Delete message">Delete</button><NexoraConfirmDialog open={pendingDeleteMessage?.id === message.id} onOpenChange={(open) => { if (!open) setPendingDeleteMessage(null); }} title="Delete this message?" description="This removes the message for everyone in this conversation. This action cannot be undone." onConfirm={() => { setPendingDeleteMessage(null); void deleteMessage(message); }} /></>}
                    {message.edited_at && <span>Edited</span>}
                    <span className="flex items-center gap-1">
                    <span>{formatMessageTime(message.created_at)}</span>
                    {mine && (
                      <span
                        className={message.seen_at ? "font-semibold text-sky-300" : ""}
                        aria-label={
                          message.seen_at
                            ? "Seen"
                            : message.delivered_at
                              ? "Delivered"
                              : "Sent"
                        }
                      >
                        {message.seen_at ? "✓✓" : message.delivered_at ? "✓✓" : "✓"}
                      </span>
                    )}
                    </span>
                  </div>
                  <MessageReactions messageId={message.id} userId={user.id} reactions={reactions} onToggle={(id, emoji) => void toggleReaction(id, emoji)} />
                    </>
                  )}
                </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {(error || locationSharing.error) && (
        <p role="alert" className="pb-2 text-sm text-destructive">{error || locationSharing.error}</p>
      )}
      {locationSharing.activeSessionId && (
        <div className="flex items-center justify-between border-t px-3 py-2 text-xs">
          <span className="flex items-center gap-2 text-primary"><Radio className="h-3 w-3" /> Live location is sharing</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void locationSharing.stopLiveSharing()}>Stop sharing</Button>
        </div>
      )}

      {replyTarget && (
        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs">
          <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => messageRefs.current[replyTarget.id]?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            <span className="font-semibold">Replying to {replyTarget.sender_id === user.id ? "yourself" : recipientName}</span>
            <span className="ml-2 text-muted-foreground">{replyTarget.body || "Attachment"}</span>
          </button>
          <Button type="button" variant="ghost" size="icon" aria-label="Cancel reply" onClick={() => setReplyTarget(null)}><X className="h-4 w-4" /></Button>
        </div>
      )}
      {selectedFile && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-2 text-sm">
          <span className="min-w-0 truncate">📎 {selectedFile.name}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove attachment"
            onClick={() => {
              setSelectedFile(null);
              if (fileInput.current) fileInput.current.value = "";
            }}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {smartReplies.length > 0 && (
        <div className="space-y-2 border-t px-3 py-2">
          <p className="text-[11px] text-muted-foreground">AI suggestions · choose one to edit as a draft</p>
          <div className="flex flex-wrap gap-2">
            {smartReplies.map((suggestion) => (
              <Button key={suggestion} type="button" size="sm" variant="outline" onClick={() => { setDraft(suggestion); setSmartReplies([]); }}>
                {suggestion}
              </Button>
            ))}
          </div>
        </div>
      )}
      <form onSubmit={sendMessage} className="shrink-0 space-y-3 border-t border-[#26343b] bg-[#202c33] px-3 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] sm:px-5">
        {intent !== "dm" && messages.length === 0 && (
          <section className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-3" aria-label="Structured creator inquiry">
            <div><p className="text-sm font-semibold">{intent === "rates" ? "Ask about rates" : intent === "details" ? "Request more details" : "Propose a collaboration"}</p><p className="text-xs text-muted-foreground">Send one clear inquiry. The creator can accept it before the conversation opens.</p></div>
            <label className="block space-y-1 text-xs"><span className="font-medium">Deliverable or scope *</span><input value={inquiryDeliverable} onChange={(event) => setInquiryDeliverable(event.target.value)} maxLength={160} placeholder="What are you looking for?" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
            <label className="block space-y-1 text-xs"><span className="font-medium">Budget / scope</span><input value={inquiryBudget} onChange={(event) => setInquiryBudget(event.target.value)} maxLength={80} placeholder="e.g. KSh 5,000–10,000 or flexible" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
            <label className="block space-y-1 text-xs"><span className="font-medium">Timeline *</span><input value={inquiryTimeline} onChange={(event) => setInquiryTimeline(event.target.value)} maxLength={80} placeholder="When do you need this?" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
            <label className="block space-y-1 text-xs"><span className="font-medium">Additional details</span><textarea value={inquiryNotes} onChange={(event) => setInquiryNotes(event.target.value)} maxLength={80} rows={2} placeholder="Add useful context (optional)" className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm" /></label>
          </section>
        )}
        <input
          ref={galleryInput}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          aria-label="Choose photos or videos from gallery"
          onChange={(event) => {
            chatLock.endAttachmentPicker();
            const file = event.target.files?.[0] || null;
            if (file) setSelectedFile(file);
            event.target.value = "";
          }}
        />
        <input
          ref={fileInput}
          type="file"
          className="hidden"
          aria-label="Choose an audio file or document"
          onChange={(event) => {
            chatLock.endAttachmentPicker();
            const file = event.target.files?.[0] || null;
            if (file) setSelectedFile(file);
            event.target.value = "";
          }}
        />
        {intent === "dm" ? (
          <NexoraChatComposer
            value={draft}
            onValueChange={setDraft}
            placeholder="Write a message..."
            disabled={sending || recording || dmBlockStatus !== "none" || dmConversationStatus === "pending" || dmConversationStatus === "declined" || dmConversationStatus === "hidden"}
            canSend={dmBlockStatus === "none" && dmConversationStatus !== "pending" && dmConversationStatus !== "declined" && dmConversationStatus !== "hidden" && Boolean(draft.trim() || selectedFile)}
            sendLabel="Send message"
            leadingAction={
              <ChatAttachmentTray
                disabled={sending || recording || dmConversationStatus !== "accepted" || dmBlockStatus !== "none"}
                actions={{
                  gallery: () => { chatLock.beginAttachmentPicker(); galleryInput.current?.click(); },
                  document: () => { chatLock.beginAttachmentPicker(); fileInput.current?.click(); },
                  location: () => { locationSharing.clearError(); void locationSharing.shareOnce(); },
                  goLive: () => { locationSharing.clearError(); void locationSharing.startLiveSharing(15); },
                  ephemeral: () => { locationSharing.clearError(); void locationSharing.startLiveSharing(60); },
                  aiAssist: () => void suggestSmartReplies(),
                }}
              />
            }
            trailingAction={
              <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={recording ? "Stop voice recording" : "Record voice message"} disabled={sending || dmConversationStatus !== "accepted"} onClick={recording ? stopVoiceRecording : startVoiceRecording}>
                {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </Button>
            }
          />
        ) : (
          <Button type="submit" block disabled={sending || !inquiryDeliverable.trim() || !inquiryTimeline.trim()}>
            {sending ? "Submitting inquiry…" : "Submit inquiry"}
          </Button>
        )}
      </form>
      {forwardingMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !forwarding) setForwardingMessage(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="forward-message-title" className="w-full max-w-sm space-y-4 rounded-2xl border bg-background p-4 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h2 id="forward-message-title" className="font-semibold">Forward message</h2>
              <Button type="button" variant="ghost" size="icon" aria-label="Close forward dialog" disabled={forwarding} onClick={() => setForwardingMessage(null)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="line-clamp-3 rounded-lg bg-muted p-3 text-sm">{forwardingMessage.body || (forwardingMessage.media_type === "audio" ? "Voice message" : forwardingMessage.media_type === "image" ? "Photo" : forwardingMessage.media_type === "video" ? "Video" : forwardingMessage.media_type === "document" ? "Document" : "Shared content")}</p>
            <label className="block space-y-2 text-sm">
              <span className="font-medium">Send to</span>
              <select value={forwardRecipient} onChange={(event) => setForwardRecipient(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" disabled={forwarding}>
                <option value="">Choose a conversation</option>
                {forwardContacts.map((contact) => <option key={contact.userId} value={contact.userId}>{contact.displayName}{contact.handle ? ` (@${contact.handle})` : ""}</option>)}
              </select>
            </label>
            {forwardContacts.length === 0 && <p className="text-xs text-muted-foreground">No other conversations are available to forward to yet.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={forwarding} onClick={() => setForwardingMessage(null)}>Cancel</Button>
              <Button type="button" disabled={!forwardRecipient || forwarding} onClick={() => void forwardMessage()}>{forwarding ? "Forwarding…" : "Forward"}</Button>
            </div>
          </section>
        </div>
      )}
      <ShareContentDialog
        open={shareContentOpen}
        onOpenChange={setShareContentOpen}
        onShare={async (reference: SharedContentReference) => {
          if (!user?.id || !recipient) return false;
          const { error: insertError } = await (supabase as any).from("direct_messages").insert({
            sender_id: user.id,
            recipient_id: recipient,
            body: `Shared a ${sharedContentLabel(reference.contentType)}`,
            shared_content_source: reference.source,
            shared_content_id: reference.contentId,
            shared_content_type: reference.contentType,
          });
          if (!insertError) setRefresh((value) => value + 1);
          return !insertError;
        }}
      />
    </main>
  );
          }
