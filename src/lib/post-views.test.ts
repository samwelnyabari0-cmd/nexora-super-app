import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { recordUserMediaPostImpression, recordUserMediaPostView } from "./post-views";

describe("creator content event attribution", () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ error: null });
    vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  });

  afterEach(() => vi.restoreAllMocks());

  it("does not record events for an empty post id", async () => {
    await recordUserMediaPostView("");
    await recordUserMediaPostImpression("");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("records a view counter and source-attributed view event", async () => {
    await recordUserMediaPostView("post-1", "reels");
    expect(rpc).toHaveBeenNthCalledWith(1, "increment_post_views", { target_post_id: "post-1" });
    expect(rpc).toHaveBeenNthCalledWith(2, "record_creator_content_event", {
      p_post_id: "post-1",
      p_event_type: "view",
      p_source: "reels",
      p_event_key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
  });

  it("does not attribute a view when the canonical view counter fails", async () => {
    rpc.mockResolvedValueOnce({ error: { message: "not allowed" } });
    await recordUserMediaPostView("post-1", "profile");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("records impressions separately from playback views", async () => {
    await recordUserMediaPostImpression("post-2", "explore");
    expect(rpc).toHaveBeenCalledWith("record_creator_content_event", {
      p_post_id: "post-2",
      p_event_type: "impression",
      p_source: "explore",
      p_event_key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
  });
});
