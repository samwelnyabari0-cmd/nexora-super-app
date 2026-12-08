import { describe, expect, it } from "vitest";
import {
  assertApplicationCanBeReviewed,
  assertCampaignAcceptsApplications,
  assertInvitationCanBeAnswered,
} from "./creatorOpportunities";

const now = Date.parse("2026-12-08T00:00:00.000Z");

describe("Creator Marketplace opportunity rules", () => {
  it("allows applications to published public campaigns before deadline", () => {
    expect(() => assertCampaignAcceptsApplications("published", "public", "2026-12-20T00:00:00.000Z", now)).not.toThrow();
  });

  it.each([
    ["draft", "public", null],
    ["published", "invitation_only", null],
    ["published", "public", "2026-12-01T00:00:00.000Z"],
  ])("blocks campaign application for %s / %s / %s", (status, visibility, deadline) => {
    expect(() => assertCampaignAcceptsApplications(status, visibility, deadline, now)).toThrow();
  });

  it("allows a creator to answer their pending, unexpired invitation", () => {
    expect(() => assertInvitationCanBeAnswered("pending", "2026-12-20T00:00:00.000Z", now)).not.toThrow();
  });

  it("blocks expired or terminal invitations", () => {
    expect(() => assertInvitationCanBeAnswered("pending", "2026-12-01T00:00:00.000Z", now)).toThrow("expired");
    expect(() => assertInvitationCanBeAnswered("accepted", null, now)).toThrow("no longer awaiting");
  });

  it("allows brands to review submitted or shortlisted applications only", () => {
    expect(() => assertApplicationCanBeReviewed("submitted")).not.toThrow();
    expect(() => assertApplicationCanBeReviewed("shortlisted")).not.toThrow();
    expect(() => assertApplicationCanBeReviewed("accepted")).toThrow();
  });
});
