import { describe, expect, it } from "vitest";
import { selectLastClickAttribution } from "./promotion-attribution";

describe("selectLastClickAttribution", () => {
  const now = "2026-11-30T12:00:00.000Z";
  const click = (id: string, promoterId: string, clickedAt: string, visitorId: string | null = "visitor-1") => ({
    clickId: id, promoterId, clickedAt, visitorId,
  });

  it("credits the most recent eligible promoter click within the 24-hour window", () => {
    const result = selectLastClickAttribution({
      clicks: [
        click("old", "promoter-a", "2026-11-30T08:00:00.000Z"),
        click("last", "promoter-b", "2026-11-30T11:30:00.000Z"),
      ],
      conversionAt: now,
      conversionActorId: "visitor-1",
      campaignOwnerId: "owner-1",
    });
    expect(result?.clickId).toBe("last");
    expect(result?.promoterId).toBe("promoter-b");
  });

  it("rejects clicks older than 24 hours, after conversion, and self-attributed activity", () => {
    const result = selectLastClickAttribution({
      clicks: [
        click("expired", "promoter-a", "2026-11-29T11:59:59.000Z"),
        click("future", "promoter-b", "2026-11-30T12:00:01.000Z"),
        click("owner-self", "promoter-c", "2026-11-30T11:59:00.000Z", "owner-1"),
        click("promoter-self", "promoter-d", "2026-11-30T11:58:00.000Z", "promoter-d"),
      ],
      conversionAt: now,
      conversionActorId: "visitor-1",
      campaignOwnerId: "owner-1",
    });
    expect(result).toBeNull();
  });

  it("does not credit a conversion made by the campaign owner or the promoter", () => {
    const clicks = [click("c1", "promoter-a", "2026-11-30T11:00:00.000Z")];
    expect(selectLastClickAttribution({
      clicks, conversionAt: now, conversionActorId: "owner-1", campaignOwnerId: "owner-1",
    })).toBeNull();
    expect(selectLastClickAttribution({
      clicks, conversionAt: now, conversionActorId: "promoter-a", campaignOwnerId: "owner-1",
    })).toBeNull();
  });

  it("uses click time as a deterministic tie-breaker when timestamps are equal", () => {
    const result = selectLastClickAttribution({
      clicks: [
        click("z-click", "promoter-z", "2026-11-30T11:00:00.000Z"),
        click("a-click", "promoter-a", "2026-11-30T11:00:00.000Z"),
      ],
      conversionAt: now,
      conversionActorId: "visitor-1",
      campaignOwnerId: "owner-1",
    });
    expect(result?.clickId).toBe("a-click");
  });
});
