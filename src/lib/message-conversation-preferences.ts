export type ConversationKind = "direct" | "group";

export type ConversationPreference = {
  conversationKind: ConversationKind;
  conversationId: string;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
};

type ConversationPreferenceRow = {
  conversation_kind?: unknown;
  conversation_id?: unknown;
  pinned?: unknown;
  muted?: unknown;
  archived?: unknown;
};

export function normalizeConversationPreferences(
  rows: readonly ConversationPreferenceRow[] | null | undefined,
): ConversationPreference[] {
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((row) => {
    const kind = row.conversation_kind;
    const id = typeof row.conversation_id === "string" ? row.conversation_id.trim() : "";
    if ((kind !== "direct" && kind !== "group") || !id) return [];

    return [{
      conversationKind: kind,
      conversationId: id,
      pinned: row.pinned === true,
      muted: row.muted === true,
      archived: row.archived === true,
    }];
  });
}

export function applyConversationPreference(
  current: ConversationPreference,
  key: "pinned" | "muted" | "archived",
  value: boolean,
): ConversationPreference {
  return { ...current, [key]: value };
}

type InboxConversationIdentity =
  | { kind: "direct"; userId: string; lastMessageAt: string }
  | { kind: "group"; groupId: string; lastMessageAt: string };

function preferenceFor(
  conversation: InboxConversationIdentity,
  preferences: readonly ConversationPreference[],
): ConversationPreference | undefined {
  const id = conversation.kind === "direct" ? conversation.userId : conversation.groupId;
  return preferences.find((item) => item.conversationKind === conversation.kind && item.conversationId === id);
}

export function sortConversationsByPreference<T extends InboxConversationIdentity>(
  conversations: readonly T[],
  preferences: readonly ConversationPreference[],
  view: "active" | "archived" = "active",
): T[] {
  return conversations
    .filter((conversation) => {
      const archived = preferenceFor(conversation, preferences)?.archived === true;
      return view === "archived" ? archived : !archived;
    })
    .slice()
    .sort((a, b) => {
      const aPinned = preferenceFor(a, preferences)?.pinned === true;
      const bPinned = preferenceFor(b, preferences)?.pinned === true;
      if (aPinned !== bPinned) return aPinned ? -1 : 1;
      return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    });
}
