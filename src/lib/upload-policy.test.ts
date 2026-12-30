import { describe, expect, it } from "vitest";
import { accountTierFromUser, MAX_REEL_DURATION_SECONDS, uploadFormat, validateUpload } from "./upload-policy";

describe("strict short-form upload policy", () => {
  it("allows vertical clips up to and including 90 seconds as Shorts", () => {
    expect(uploadFormat("video/mp4", MAX_REEL_DURATION_SECONDS, 1080, 1920)).toBe("short");
    expect(validateUpload({ size: 1024, type: "video/mp4" }, "personal", 90, 1080, 1920)).toBeNull();
  });

  it("classifies vertical clips longer than 90 seconds as long-form", () => {
    expect(uploadFormat("video/mp4", 91, 1080, 1920)).toBe("long_form");
  });

  it("classifies horizontal and square clips as long-form regardless of duration", () => {
    expect(uploadFormat("video/mp4", 30, 1920, 1080)).toBe("long_form");
    expect(uploadFormat("video/mp4", 30, 1080, 1080)).toBe("long_form");
  });

  it("keeps images in the feed upload category", () => {
    expect(uploadFormat("image/jpeg", 30, 1080, 1920)).toBe("feed");
  });

  it("still enforces each plan's maximum long-form duration", () => {
    expect(validateUpload({ size: 1024, type: "video/mp4" }, "personal", 601, 1920, 1080))
      .toContain("up to 10 minutes");
  });
});

describe("account upload tier resolution", () => {
  it("uses the profile role when auth app metadata does not include account_type", () => {
    expect(accountTierFromUser({ app_metadata: {} }, "creator")).toBe("creator");
    expect(accountTierFromUser({ app_metadata: {} }, "business")).toBe("creator");
  });

  it("keeps Personal limits for personal profiles", () => {
    expect(accountTierFromUser({ app_metadata: {} }, "personal")).toBe("personal");
  });

  it("preserves an unexpired paid tier over the free profile role", () => {
    expect(accountTierFromUser({
      app_metadata: {
        account_tier: "creator_pro",
        subscription_expires_at: "2099-01-01T00:00:00Z",
      },
    }, "personal")).toBe("creator_pro");
  });

  it("falls back to the free Creator allowance when a paid Creator plan expires", () => {
    expect(accountTierFromUser({
      app_metadata: {
        account_tier: "creator_pro",
        subscription_expires_at: "2000-01-01T00:00:00Z",
      },
    }, "creator")).toBe("creator");
  });

  it("falls back to the free Personal allowance when a paid Studio plan expires", () => {
    expect(accountTierFromUser({
      app_metadata: {
        account_tier: "studio_vip",
        subscription_expires_at: "2000-01-01T00:00:00Z",
      },
    }, "personal")).toBe("personal");
  });
});
