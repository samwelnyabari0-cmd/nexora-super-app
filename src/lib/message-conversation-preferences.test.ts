import { describe, expect, it } from "vitest";
import {
  applyConversationPreference,
  normalizeConversationPreferences,
  sortConversationsByPreference,
  type ConversationPreference,
} from "./message-conversation-preferences";

describe("message conversation preferences", () => {
  it("normalizes only valid preference rows and defaults missing flags to false", () => {
    expect(normalizeConversationPreferences([
      { conversation_kind: "direct", conversation_id: "user-1", pinned: true },
      { conversation_kind: "group", conversation_id: "group-1", muted: true },
      { conversation_kind: "channel", conversation_id: "channel-1", pinned: true },
      { conversation_kind: "direct", conversation_id: "", archived: true },
    ])).toEqual([
      { conversationKind: "direct", conversationId: "user-1", pinned: true, muted: false, archived: false },
      { conversationKind: "group", conversationId: "group-1", pinned: false, muted: true, archived: false },
    ]);
  });

  it("updates one preference without changing the other flags", () => {
    const current: ConversationPreference = {
      conversationKind: "direct",
      conversationId: "user-1",
      pinned: true,
      muted: false,
      archived: false,
    };
    expect(applyConversationPreference(current, "muted", true)).toEqual({
      ...current,
      muted: true,
    });
  });

  it("sorts pinned conversations first and keeps newest-first order within each group", () => {
    const conversations = [
      { kind: "direct" as const, userId: "a", lastMessageAt: "2026-12-20T10:00:00Z" },
      { kind: "group" as const, groupId: "g", lastMessageAt: "2026-12-20T12:00:00Z" },
      { kind: "direct" as const, userId: "b", lastMessageAt: "2026-12-20T11:00:00Z" },
    ];
    const preferences = [
      { conversationKind: "direct" as const, conversationId: "a", pinned: true, muted: false, archived: false },
      { conversationKind: "direct" as const, conversationId: "b", pinned: false, muted: false, archived: false },
      { conversationKind: "group" as const, conversationId: "g", pinned: true, muted: false, archived: false },
    ];
    expect(sortConversationsByPreference(conversations, preferences).map((item) =>
      item.kind === "group" ? item.groupId : item.userId
    )).toEqual(["g", "a", "b"]);
  });

  it("excludes archived conversations from the primary inbox but returns them in archive view", () => {
    const conversations = [
      { kind: "direct" as const, userId: "a", lastMessageAt: "2026-12-20T10:00:00Z" },
      { kind: "direct" as const, userId: "b", lastMessageAt: "2026-12-20T11:00:00Z" },
    ];
    const preferences = [
      { conversationKind: "direct" as const, conversationId: "a", pinned: false, muted: false, archived: true },
    ];
    expect(sortConversationsByPreference(conversations, preferences, "active").map((item) => item.userId)).toEqual(["b"]);
    expect(sortConversationsByPreference(conversations, preferences, "archived").map((item) => item.userId)).toEqual(["a"]);
  });
});
