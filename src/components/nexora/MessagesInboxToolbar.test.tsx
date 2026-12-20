import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  return {
    Link: ({ to, ...props }: { to: string; [key: string]: any }) => React.createElement("a", { ...props, href: to }),
  };
});
import { MessagesInboxToolbar, type MessagesInboxToolbarProps } from "./MessagesInboxToolbar";

function setup(overrides: Partial<MessagesInboxToolbarProps> = {}) {
  const props: MessagesInboxToolbarProps = {
    messagesTheme: "dark",
    onToggleTheme: vi.fn(),
    showStarredMessages: false,
    onToggleStarredMessages: vi.fn(),
    onShowArchived: vi.fn(),
    onGoToStatus: vi.fn(),
    inboxSearch: "",
    onInboxSearchChange: vi.fn(),
    inboxFilter: "all",
    onInboxFilterChange: vi.fn(),
    requestCount: 3,
    unreadCount: 2,
    groupCount: 1,
    channelCount: 1,
    children: <div>Stories status content</div>,
    actions: <button type="button">+ Group</button>,
    ...overrides,
  };
  render(<MessagesInboxToolbar {...props} />);
  return props;
}

describe("MessagesInboxToolbar", () => {
  it("keeps the NEXORA header, shortcuts, status strip, and all inbox filters available", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText("NEXORA")).toBeInTheDocument();
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "LIVE" })).toHaveAttribute("href", "/live");
    expect(screen.getByRole("button", { name: "Show starred messages" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show archived chats" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to Status" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Calls" })).toHaveAttribute("href", "/calls");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.getByRole("button", { name: "+ Group" })).toBeInTheDocument();
    expect(screen.getByText("Stories status content")).toBeInTheDocument();
    for (const name of ["Chats", "Unread", "Groups", "Channels", "Requests", "Hidden", "Archived"]) {
      expect(screen.getByRole("button", { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.getByRole("searchbox", { name: "Search conversations" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Filter conversations" })).toHaveClass("overflow-x-auto");
  });

  it("routes shortcuts, theme, search, and filter interactions to their existing handlers", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Show starred messages" }));
    fireEvent.click(screen.getByRole("button", { name: "Show archived chats" }));
    fireEvent.click(screen.getByRole("button", { name: "Go to Status" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search conversations" }), { target: { value: "Nexora" } });
    fireEvent.click(screen.getByRole("button", { name: "Hidden" }));
    expect(props.onToggleStarredMessages).toHaveBeenCalledOnce();
    expect(props.onShowArchived).toHaveBeenCalledOnce();
    expect(props.onGoToStatus).toHaveBeenCalledOnce();
    expect(props.onToggleTheme).toHaveBeenCalledOnce();
    expect(props.onInboxSearchChange).toHaveBeenCalledWith("Nexora");
    expect(props.onInboxFilterChange).toHaveBeenCalledWith("hidden");
  });

  it("shows live counts and the active filter", () => {
    setup({ inboxFilter: "requests", requestCount: 120, unreadCount: 2, groupCount: 1, channelCount: 1 });
    expect(screen.getByRole("button", { name: "Requests" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("uses the opposite theme action label when light mode is active", () => {
    setup({ messagesTheme: "light" });
    expect(screen.getByRole("button", { name: "Switch to dark mode" })).toBeInTheDocument();
  });
});
