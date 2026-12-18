import { describe, expect, it } from "vitest";
import { mobileNav } from "@/components/nexora/AppShell";

describe("NEXORA primary navigation", () => {
  it("keeps the requested social destinations in a predictable mobile order", () => {
    expect(mobileNav).toEqual([
      "/", "/explore", "/reels", "/messages", "/videos", "/profile", "/create",
    ]);
  });
});
