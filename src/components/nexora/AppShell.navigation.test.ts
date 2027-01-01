import { describe, expect, it } from "vitest";
import {
  isCallsHubRoute,
  mobileNav,
  moreLinks,
  shouldRenderMobileDock,
} from "@/components/nexora/AppShell";

describe("NEXORA primary navigation", () => {
  it("keeps the requested social destinations in a predictable mobile order", () => {
    expect(mobileNav).toEqual([
      "/",
      "/explore",
      "/reels",
      "/create",
      "/videos",
      "/messages",
      "/profile",
    ]);
  });
});

describe("mobile navigation keyboard behavior", () => {
  it("keeps the dock visible while the keyboard is open on ordinary app routes", () => {
    expect(shouldRenderMobileDock(false, true)).toBe(true);
    expect(shouldRenderMobileDock(false, false)).toBe(true);
    expect(shouldRenderMobileDock(true, true)).toBe(false);
  });

  it("gives full-screen creation and editing routes the entire mobile viewport", () => {
    for (const path of ["/create", "/chrono", "/edits", "/editor", "/new-post", "/cutstudio"]) {
      expect(shouldRenderMobileDock(false, false, path), path).toBe(false);
    }
    expect(shouldRenderMobileDock(false, false, "/")).toBe(true);
    expect(shouldRenderMobileDock(false, false, "/reels")).toBe(true);
  });
});

describe("Calls Hub shell routing", () => {
  it("identifies only the Calls Hub route for its dedicated viewport shell", () => {
    expect(isCallsHubRoute("/calls")).toBe(true);
    expect(isCallsHubRoute("/calls/")).toBe(false);
    expect(isCallsHubRoute("/messages")).toBe(false);
  });
});

describe("NEXORA creator economy navigation", () => {
  it("keeps commerce and monetization tools reachable outside the fixed mobile dock", () => {
    const destinations = moreLinks.map((item) => item.to);
    expect(destinations).toContain("/wallet");
    expect(destinations).toContain("/subscriptions");
    expect(destinations).toContain("/creator-marketplace");
    expect(destinations).toContain("/promote-content");
    expect(mobileNav).toEqual([
      "/",
      "/explore",
      "/reels",
      "/create",
      "/videos",
      "/messages",
      "/profile",
    ]);
  });
});
