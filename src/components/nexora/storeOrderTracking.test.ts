import { describe, expect, it } from "vitest";
import { getShippingDetailsError, isSafeTrackingUrl, requiresShipmentTracking } from "./storeOrderTracking";

describe("merchant shipment tracking", () => {
  it("requires carrier and tracking number for physical orders", () => {
    const physical = [{ product_type: "physical" as const }];
    expect(requiresShipmentTracking(physical)).toBe(true);
    expect(getShippingDetailsError(physical, {})).toMatch(/carrier and tracking number/i);
    expect(getShippingDetailsError(physical, { carrier: "G4S", trackingNumber: "NX-123" })).toBeNull();
  });

  it("does not block service-only orders when no courier is involved", () => {
    const services = [{ product_type: "service" as const }];
    expect(requiresShipmentTracking(services)).toBe(false);
    expect(getShippingDetailsError(services, {})).toBeNull();
  });

  it("accepts only HTTP(S) tracking links and rejects unsafe schemes", () => {
    expect(isSafeTrackingUrl("https://carrier.example/track/123")).toBe(true);
    expect(isSafeTrackingUrl("http://carrier.example/track/123")).toBe(true);
    expect(isSafeTrackingUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeTrackingUrl("not a url")).toBe(false);
  });
});
