export type ShippingLine = { product_type: "physical" | "service" };
export type ShippingDraft = { carrier?: string; trackingNumber?: string; trackingUrl?: string };

export function requiresShipmentTracking(lines: ShippingLine[]): boolean {
  return lines.some((line) => line.product_type === "physical");
}

export function isSafeTrackingUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function getShippingDetailsError(lines: ShippingLine[], draft: ShippingDraft): string | null {
  const carrier = draft.carrier?.trim() ?? "";
  const trackingNumber = draft.trackingNumber?.trim() ?? "";
  const trackingUrl = draft.trackingUrl?.trim() ?? "";
  if (requiresShipmentTracking(lines) && (!carrier || !trackingNumber)) {
    return "Enter the delivery carrier and tracking number before marking this physical order as shipped.";
  }
  if (carrier.length > 80 || trackingNumber.length > 120 || trackingUrl.length > 1000) {
    return "Shipping details are too long.";
  }
  if (!isSafeTrackingUrl(trackingUrl)) return "Tracking links must use a valid HTTP or HTTPS address.";
  return null;
}
