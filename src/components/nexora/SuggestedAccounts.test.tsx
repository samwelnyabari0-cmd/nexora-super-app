import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SuggestedAccounts } from "./SuggestedAccounts";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params, to, ...props }: any) => (
    <a href={String(to).replace("$userId", params?.userId ?? "")} {...props}>{children}</a>
  ),
}));

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  toggleFollow: vi.fn(),
  getBlockedUserIds: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));
vi.mock("@/lib/user-blocks", () => ({
  getBlockedUserIds: mocks.getBlockedUserIds,
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ user: { id: "viewer-1" } }),
}));
vi.mock("@/features/social/useSocialGraph", () => ({
  useSocialGraph: () => ({
    loading: false,
    isFollowing: false,
    isPending: false,
    error: null,
    toggleFollow: mocks.toggleFollow,
  }),
}));
vi.mock("@/components/nexora/ui", () => ({
  Avatar: ({ name }: { name: string }) => <span role="img" aria-label={name}>avatar</span>,
}));

describe("SuggestedAccounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getBlockedUserIds.mockResolvedValue(["blocked-1"]);
    mocks.rpc.mockResolvedValue({
      data: [
        { id: "viewer-1", handle: "me", display_name: "Me", private_profile: false },
        { id: "followed-1", handle: "already", display_name: "Already followed", private_profile: false },
        { id: "private-1", handle: "private", display_name: "Private", private_profile: true },
        { id: "blocked-1", handle: "blocked", display_name: "Blocked Account", private_profile: false },
        { id: "new-1", handle: "newcreator", display_name: "New Creator", private_profile: false, account_type: "creator" },
      ],
      error: null,
    });
    mocks.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: [{ following_id: "followed-1" }], error: null }),
        }),
      }),
    });
  });

  it("shows only other public discoverable accounts the viewer does not already follow", async () => {
    render(<SuggestedAccounts variant="list" />);
    expect(await screen.findByText("New Creator")).toBeInTheDocument();
    expect(screen.queryByText("Already followed")).not.toBeInTheDocument();
    expect(screen.queryByText("Private")).not.toBeInTheDocument();
    expect(screen.queryByText("Blocked Account")).not.toBeInTheDocument();
    expect(screen.queryByText("Me")).not.toBeInTheDocument();
  });

  it("lets the viewer dismiss a suggested account", async () => {
    render(<SuggestedAccounts variant="list" />);
    expect(await screen.findByText("New Creator")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss suggestion for @newcreator" }));
    await waitFor(() => expect(screen.queryByText("New Creator")).not.toBeInTheDocument());
  });
});
