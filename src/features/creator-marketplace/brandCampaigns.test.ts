import { describe, expect, it } from "vitest";
import {
  assertMarketplaceCampaignCanPublish,
  isValidMarketplaceBudgetRange,
} from "./brandCampaigns";

describe("Creator Marketplace brand campaign rules", () => {
  it("accepts valid budget ranges", () => {
    expect(isValidMarketplaceBudgetRange(1000, 5000)).toBe(true);
    expect(isValidMarketplaceBudgetRange(0, 0)).toBe(true);
  });

  it.each([[5000, 1000], [-1, 100], [0, Number.POSITIVE_INFINITY], [0, 100_000_001]])(
    "rejects invalid budget range %s–%s",
    (minimum, maximum) => {
      expect(isValidMarketplaceBudgetRange(minimum, maximum)).toBe(false);
    },
  );

  it("allows a draft to publish when the deadline is in the future", () => {
    expect(() => assertMarketplaceCampaignCanPublish("draft", "2026-12-20T00:00:00.000Z", Date.parse("2026-12-08T00:00:00.000Z"))).not.toThrow();
  });

  it("rejects a campaign with an expired deadline", () => {
    expect(() => assertMarketplaceCampaignCanPublish("draft", "2026-12-01T00:00:00.000Z", Date.parse("2026-12-08T00:00:00.000Z"))).toThrow("deadline in the future");
  });

  it("rejects terminal campaign states", () => {
    expect(() => assertMarketplaceCampaignCanPublish("closed", null)).toThrow("Only draft or paused");
    expect(() => assertMarketplaceCampaignCanPublish("published", null)).toThrow("Only draft or paused");
  });
});
