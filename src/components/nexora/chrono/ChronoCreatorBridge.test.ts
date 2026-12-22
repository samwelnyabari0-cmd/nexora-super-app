import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumeChronoReturn,
  readChronoHandoff,
  saveChronoHandoff,
  saveChronoReturn,
} from "./ChronoCreatorBridge";

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const clip = {
  id: "clip-1",
  assetId: "asset-1",
  type: "image" as const,
  src: "asset://asset-1",
  aspectRatio: "4:5",
  trim: { start: 0, end: 5 },
  filter: "cinema",
  duration: 5,
  start: 0,
};

describe("Chrono Creator Studio bridge", () => {
  it("preserves the selected clip and originating draft in a versioned handoff", () => {
    saveChronoHandoff("draft-1", "track", clip, 2);
    expect(readChronoHandoff()).toEqual({
      version: 1,
      returnTo: "/create",
      draftId: "draft-1",
      slot: "track",
      mediaIndex: 2,
      clip,
    });
  });

  it("returns the edited clip once and clears the pending handoff", () => {
    const handoff = {
      version: 1 as const,
      returnTo: "/create" as const,
      draftId: "draft-1",
      slot: "cover" as const,
      mediaIndex: undefined,
      clip,
    };
    saveChronoReturn(handoff, { ...clip, filter: "vivid" }, "return-1");
    const result = consumeChronoReturn();
    expect(result?.correlationId).toBe("return-1");
    expect(result?.clip.filter).toBe("vivid");
    expect(consumeChronoReturn()).toBeNull();
  });

  it("ignores malformed handoff data", () => {
    sessionStorage.setItem("nexora:chrono:handoff:v1", "{broken");
    expect(readChronoHandoff()).toBeNull();
  });
});
