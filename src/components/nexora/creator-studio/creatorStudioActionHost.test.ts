import { describe, expect, it } from "vitest";
import { CREATOR_STUDIO_ACTION_HOST_CLASS } from "./creatorStudioActionHost";

describe("Creator Studio mobile action host", () => {
  it("keeps the desktop form mounted and programmatically clickable on mobile", () => {
    expect(CREATOR_STUDIO_ACTION_HOST_CLASS.split(" ")).not.toContain("hidden");
    expect(CREATOR_STUDIO_ACTION_HOST_CLASS).toContain("fixed");
    expect(CREATOR_STUDIO_ACTION_HOST_CLASS).toContain("lg:static");
  });
});
