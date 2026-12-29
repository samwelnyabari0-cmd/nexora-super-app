import { describe, expect, it } from "vitest";
import { mobileNav, shouldRenderMobileDock } from "@/components/nexora/AppShell";

describe("NEXORA primary navigation", () => {
  it("keeps the requested social destinations in a predictable mobile order", () => {
    expect(mobileNav).toEqual([
      "/", "/explore", "/reels", "/create", "/videos", "/messages", "/profile",
    ]);
  });
});


describe("mobile navigation keyboard behavior", () => {
  it("hides the dock while the keyboard is open and restores it afterward", () => {
    expect(shouldRenderMobileDock(false, true)).toBe(false);
    expect(shouldRenderMobileDock(false, false)).toBe(true);
    expect(shouldRenderMobileDock(true, false)).toBe(false);
  });

  it("gives full-screen creation and editing routes the entire mobile viewport", () => {
    for (const path of ["/create", "/chrono", "/edits", "/editor", "/new-post"]) {
      expect(shouldRenderMobileDock(false, false, path), path).toBe(false);
    }
    expect(shouldRenderMobileDock(false, false, "/")).toBe(true);
    expect(shouldRenderMobileDock(false, false, "/reels")).toBe(true);
  });
});
