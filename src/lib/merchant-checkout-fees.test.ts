import { describe, expect, it } from "vitest";
import { calculateMerchantCheckoutFee } from "./merchant-checkout-fees";

describe("merchant storefront checkout fees", () => {
  it("keeps the default 6% merchant checkout fee separate from creator plan rates", () => {
    expect(calculateMerchantCheckoutFee(1000, 6)).toEqual({
      totalKobo: 100000,
      platformFeeKobo: 6000,
      merchantNetKobo: 94000,
      platformFeePercentage: 6,
    });
  });

  it("uses the merchant account's configured 5% or 7% storefront fee", () => {
    expect(calculateMerchantCheckoutFee(1000, 7).platformFeeKobo).toBe(7000);
    expect(calculateMerchantCheckoutFee(1000, 5).platformFeeKobo).toBe(5000);
  });

  it("rejects merchant fees outside the storefront policy range", () => {
    expect(() => calculateMerchantCheckoutFee(1000, 4)).toThrow("between 5% and 7%");
    expect(() => calculateMerchantCheckoutFee(1000, 8)).toThrow("between 5% and 7%");
  });

  it("rejects invalid checkout amounts", () => {
    expect(() => calculateMerchantCheckoutFee(0, 3)).toThrow("at least KES 10");
    expect(() => calculateMerchantCheckoutFee(Number.NaN, 3)).toThrow("at least KES 10");
  });
});
