import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertApprovedMarketplaceBrand,
  assertMarketplaceEnabled,
  evaluateCreatorMarketplaceEligibility,
  type CreatorMarketplaceEligibilitySnapshot,
} from "./authorization";

const { adminFrom } = vi.hoisted(() => ({ adminFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: (...args: unknown[]) => adminFrom(...args) },
}));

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

describe("Creator Marketplace feature and brand gates", () => {
  beforeEach(() => adminFrom.mockReset());

  it("fails closed when the feature flag is off", async () => {
    const supabase = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { enabled: false }, error: null }) }) }) }),
    };
    await expect(assertMarketplaceEnabled(supabase)).rejects.toThrow("currently unavailable");
  });

  it("fails closed when the feature flag cannot be read", async () => {
    const supabase = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: new Error("offline") }) }) }) }),
    };
    await expect(assertMarketplaceEnabled(supabase)).rejects.toThrow("currently unavailable");
  });

  it("does not treat a Business account as an approved marketplace brand", async () => {
    const supabase = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { account_type: "business" }, error: null }) }) }) }),
    };
    adminFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "pending" }, error: null }) }) }),
    });
    await expect(assertApprovedMarketplaceBrand("business-id", supabase)).rejects.toThrow("must be approved");
  });

  it("fails closed if the trusted approval record cannot be read", async () => {
    const supabase = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { account_type: "business" }, error: null }) }) }) }),
    };
    adminFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: new Error("offline") }) }) }),
    });
    await expect(assertApprovedMarketplaceBrand("business-id", supabase)).rejects.toThrow("must be approved");
  });
});
