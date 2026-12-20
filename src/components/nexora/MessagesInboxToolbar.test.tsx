import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
    children: <div>Stories status content</div>,
    ...overrides,
  };
  render(<MessagesInboxToolbar {...props} />);
  return props;
}

describe("MessagesInboxToolbar", () => {
  it("keeps primary shortcuts, status content, and all inbox filters available", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show starred messages" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show archived chats" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to Status" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Calls" })).toHaveAttribute("href", "/calls");
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/profile-settings");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.getByText("Stories status content")).toBeInTheDocument();
    for (const name of ["Chats", "Unread", "Groups", "Requests", "Hidden", "Archived"]) {
      expect(screen.getByRole("button", { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.getByRole("textbox", { name: "Search conversations" })).toBeInTheDocument();
  });

  it("routes shortcut, theme, search, and filter interactions to their existing handlers", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Show starred messages" }));
    fireEvent.click(screen.getByRole("button", { name: "Show archived chats" }));
    fireEvent.click(screen.getByRole("button", { name: "Go to Status" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search conversations" }), { target: { value: "Nexora" } });
    fireEvent.click(screen.getByRole("button", { name: "Hidden" }));
    expect(props.onToggleStarredMessages).toHaveBeenCalledOnce();
    expect(props.onShowArchived).toHaveBeenCalledOnce();
    expect(props.onGoToStatus).toHaveBeenCalledOnce();
    expect(props.onToggleTheme).toHaveBeenCalledOnce();
    expect(props.onInboxSearchChange).toHaveBeenCalledWith("Nexora");
    expect(props.onInboxFilterChange).toHaveBeenCalledWith("hidden");
  });

  it("shows the active filter and request count accessibly", () => {
    setup({ inboxFilter: "requests", requestCount: 12 });
    expect(screen.getByRole("button", { name: /Requests/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("12")).toBeInTheDocument();
  });
});
