import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: mocks.getSession },
    functions: { invoke: mocks.invoke },
  },
}));

import { blockUser, getBlockedUserIds, unblockUser } from "./user-blocks";

const viewerId = "11111111-1111-4111-8111-111111111111";
const targetId = "22222222-2222-4222-8222-222222222222";

describe("user block client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: viewerId } } },
      error: null,
    });
    mocks.invoke.mockResolvedValue({
      data: { success: true, blockedUserIds: [targetId] },
      error: null,
    });
  });

  it("loads blocked account IDs and reuses the short-lived in-memory cache", async () => {
    await expect(getBlockedUserIds()).resolves.toEqual([targetId]);
    await expect(getBlockedUserIds()).resolves.toEqual([targetId]);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("manage-user-blocks", { method: "GET" });
  });

  it("does not call the block service when the viewer is signed out", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(getBlockedUserIds()).resolves.toEqual([]);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("blocks another account through the authenticated server function", async () => {
    await expect(blockUser(targetId)).resolves.toEqual([targetId]);
    expect(mocks.invoke).toHaveBeenCalledWith("manage-user-blocks", {
      body: { action: "block", targetUserId: targetId },
    });
  });

  it("unblocks an account through the authenticated server function", async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: { success: true, blockedUserIds: [] },
      error: null,
    });
    await expect(unblockUser(targetId)).resolves.toEqual([]);
    expect(mocks.invoke).toHaveBeenCalledWith("manage-user-blocks", {
      body: { action: "unblock", targetUserId: targetId },
    });
  });

  it("rejects self-blocks and malformed account IDs before making a request", async () => {
    await expect(blockUser(viewerId)).rejects.toThrow("Choose a valid account.");
    await expect(blockUser("not-a-uuid")).rejects.toThrow("Choose a valid account.");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
