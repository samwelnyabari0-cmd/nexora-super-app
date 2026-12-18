import { describe, expect, it } from "vitest";
import { createUniqueRealtimeChannelName } from "./realtime-channel-name";

describe("createUniqueRealtimeChannelName", () => {
  it("returns a distinct topic for every subscription lifecycle", () => {
    const first = createUniqueRealtimeChannelName("home-feed-live-user");
    const second = createUniqueRealtimeChannelName("home-feed-live-user");

    expect(first).toMatch(/^home-feed-live-user-\d+$/);
    expect(second).toMatch(/^home-feed-live-user-\d+$/);
    expect(second).not.toBe(first);
  });
});
