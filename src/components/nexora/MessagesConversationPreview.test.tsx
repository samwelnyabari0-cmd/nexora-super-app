import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessagesConversationPreview } from "./MessagesConversationPreview";

describe("MessagesConversationPreview", () => {
  it("aligns the identity, preview, timestamp, and unread count in a compact row", () => {
    render(
      <MessagesConversationPreview
        title="Nexora Creator"
        avatarUrl={null}
        isGroup={false}
        isOnline
        lastMessage="The latest message preview"
        lastMessageTime="Today at 10:45"
        unreadCount={7}
      />,
    );
    expect(screen.getByText("Nexora Creator")).toBeInTheDocument();
    expect(screen.getByText("The latest message preview")).toHaveClass("truncate");
    expect(screen.getByText("Today at 10:45")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByLabelText("Online")).toBeInTheDocument();
    expect(screen.getByTestId("messages-conversation-preview")).toHaveClass("min-w-0", "flex-1");
  });

  it("caps unread counts and keeps group avatars visually distinct", () => {
    render(
      <MessagesConversationPreview
        title="Creator Group"
        avatarUrl={null}
        isGroup
        isOnline={false}
        lastMessage="Shared a photo"
        lastMessageTime="Yesterday"
        unreadCount={120}
      />,
    );
    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByTestId("messages-conversation-preview").querySelector("[data-conversation-avatar]")).toHaveClass("rounded-2xl");
    expect(screen.queryByLabelText("Online")).not.toBeInTheDocument();
  });

  it("does not render an unread badge when there are no unread messages", () => {
    render(
      <MessagesConversationPreview
        title="Quiet conversation"
        avatarUrl="https://example.com/avatar.png"
        isGroup={false}
        isOnline={false}
        lastMessage="All caught up"
        lastMessageTime="10:30"
        unreadCount={0}
      />,
    );
    expect(screen.getByTestId("messages-conversation-preview").querySelector("[data-conversation-avatar]")).toHaveClass("rounded-full");
    expect(screen.queryByText("99+")).not.toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
});
