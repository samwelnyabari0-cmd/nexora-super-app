import { describe, expect, it } from "vitest";
import { normalizeCreatorMembershipOffer } from "./creator-monetization-offer";

describe("normalizeCreatorMembershipOffer", () => {
  it("trims the tier name and rounds the monthly price to cents", () => {
    expect(normalizeCreatorMembershipOffer("  Catalyst  ", 9.999)).toEqual({
      tierName: "Catalyst",
      monthlyPriceUsd: 10,
    });
  });

  it("accepts both supported price boundaries", () => {
    expect(normalizeCreatorMembershipOffer("Starter", 2.99)?.monthlyPriceUsd).toBe(2.99);
    expect(normalizeCreatorMembershipOffer("VIP", 49.99)?.monthlyPriceUsd).toBe(49.99);
  });

  it("rejects prices outside the supported membership range", () => {
    expect(normalizeCreatorMembershipOffer("Starter", 2.98)).toBeNull();
    expect(normalizeCreatorMembershipOffer("VIP", 50)).toBeNull();
  });

  it("rejects empty or excessively long tier names and non-finite prices", () => {
    expect(normalizeCreatorMembershipOffer("   ", 9.99)).toBeNull();
    expect(normalizeCreatorMembershipOffer("x".repeat(61), 9.99)).toBeNull();
    expect(normalizeCreatorMembershipOffer("Starter", Number.POSITIVE_INFINITY)).toBeNull();
  });
});
