import { beforeEach, describe, expect, it, vi } from "vitest";

const { flushOfflineActionQueue } = vi.hoisted(() => ({
  flushOfflineActionQueue: vi.fn(),
}));

vi.mock("./offline-action-sync", () => ({ flushOfflineActionQueue }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { syncNexoraOfflineActions } from "./offline-social-sync";

describe("offline social action replay", () => {
  beforeEach(() => {
    flushOfflineActionQueue.mockReset();
    flushOfflineActionQueue.mockResolvedValue({
      synced: 0,
      deferred: 0,
      conflicts: 0,
      stoppedOffline: false,
    });
  });

  it("registers repost and unrepost actions with the durable replay queue", async () => {
    await syncNexoraOfflineActions("user-1");

    const handlers = flushOfflineActionQueue.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(handlers).toHaveProperty("post.repost");
    expect(handlers).toHaveProperty("post.unrepost");
    expect(typeof handlers["post.repost"]).toBe("function");
    expect(typeof handlers["post.unrepost"]).toBe("function");
  });
});
