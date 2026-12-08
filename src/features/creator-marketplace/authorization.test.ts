import { describe, expect, it } from "vitest";
import { evaluateCreatorMarketplaceEligibility, type CreatorMarketplaceEligibilitySnapshot } from "./authorization";

const eligibleSnapshot: CreatorMarketplaceEligibilitySnapshot = {
  accountType: "creator",
  category: "Technology",
  createdAt: "2026-10-01T00:00:00.000Z",
  privateProfile: false,
  discoverable: true,
  followers: 1000,
  publicPosts: 10,
  recentPublicPosts: 3,
  openForCampaigns: true,
};

describe("Creator Marketplace eligibility", () => {
  it("accepts a profile that meets every requirement", () => {
    const result = evaluateCreatorMarketplaceEligibility(eligibleSnapshot, new Date("2026-12-08T00:00:00.000Z"));
    expect(result.eligible).toBe(true);
    expect(result.checks.every((check) => check.passed)).toBe(true);
  });

  it.each([
    ["personal account", { accountType: "personal" }],
    ["missing category", { category: null }],
    ["fewer than 1,000 followers", { followers: 999 }],
    ["account younger than 30 days", { createdAt: "2026-11-20T00:00:00.000Z" }],
    ["fewer than 10 public posts", { publicPosts: 9 }],
    ["fewer than 3 recent public posts", { recentPublicPosts: 2 }],
    ["private profile", { privateProfile: true }],
    ["discovery disabled", { discoverable: false }],
    ["not open for campaigns", { openForCampaigns: false }],
  ])("rejects when %s", (_label, override) => {
    const result = evaluateCreatorMarketplaceEligibility(
      { ...eligibleSnapshot, ...override },
      new Date("2026-12-08T00:00:00.000Z"),
    );
    expect(result.eligible).toBe(false);
  });
});
