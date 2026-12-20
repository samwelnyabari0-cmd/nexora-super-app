import { fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { describe, expect, it, vi } from "vitest";
import { ProfileCommandHub } from "./ProfileCommandHub";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: PropsWithChildren<{ to: string }>) => <a href={to} {...props}>{children}</a>,
}));

const slots = {
  identity: <div>Profile identity</div>,
  postCount: 12,
  followers: 20,
  following: 7,
  nexPoints: 8200,
  notificationCount: 3,
  status: "Online" as const,
  accentTheme: "violet" as const,
  onStatusChange: vi.fn(),
  gridFilter: "posts" as const,
  onGridFilterChange: vi.fn(),
  gridContent: <div>Post grid</div>,
  insightsContent: <div>Creator insights</div>,
  networkContent: <div>Network list</div>,
  savedContent: <div>Saved collection</div>,
  settingsContent: <div>Profile settings</div>,
};

describe("ProfileCommandHub", () => {
  it("starts with the grid and provides all five command tabs", () => {
    render(<ProfileCommandHub {...slots} />);
    expect(screen.getByTestId("profile-command-hub")).toHaveClass("h-[100dvh]", "bg-[#0b0714]");
    expect(screen.getByRole("banner")).toHaveClass("bg-[#090612]/80");
    expect(screen.getByRole("tab", { name: "Grid" })).toHaveAttribute("aria-selected", "true");
    for (const tab of ["Insights", "Network", "Saved", "Settings"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
    expect(screen.getByText("Post grid")).toBeInTheDocument();
    expect(screen.queryByText("Creator insights")).not.toBeInTheDocument();
  });

  it("links the top-right shortcut to Tools and Services", () => {
    render(<ProfileCommandHub {...slots} />);
    expect(screen.getByRole("link", { name: "Tools and Services" })).toHaveAttribute("href", "/profile");
    expect(screen.queryByRole("button", { name: "Open profile settings" })).not.toBeInTheDocument();
  });

  it("switches between the dedicated insights, network, saved and settings panels", () => {
    render(<ProfileCommandHub {...slots} />);
    fireEvent.click(screen.getByRole("tab", { name: "Insights" }));
    expect(screen.getByText("Creator insights")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Network" }));
    expect(screen.getByText("Network list")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Saved" }));
    expect(screen.getByText("Saved collection")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByText("Profile settings")).toBeInTheDocument();
  });

  it("cycles status choices through the explicit status menu and reports the selection", () => {
    const onStatusChange = vi.fn();
    render(<ProfileCommandHub {...slots} onStatusChange={onStatusChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Online/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "DND" }));
    expect(onStatusChange).toHaveBeenCalledWith("DND");
  });

  it("updates the grid sub-filter and shows the real notification count", () => {
    const onGridFilterChange = vi.fn();
    render(<ProfileCommandHub {...slots} onGridFilterChange={onGridFilterChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Reels" }));
    expect(onGridFilterChange).toHaveBeenCalledWith("reels");
    expect(screen.getByRole("link", { name: "Notifications, 3 unread" })).toBeInTheDocument();
  });
});
