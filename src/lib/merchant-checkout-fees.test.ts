import { describe, expect, it } from "vitest";
import { calculateMerchantCheckoutFee } from "./merchant-checkout-fees";

describe("merchant storefront checkout fees", () => {
  it("keeps the default 3% merchant checkout fee separate from creator plan rates", () => {
    expect(calculateMerchantCheckoutFee(1000, 3)).toEqual({
      totalKobo: 100000,
      platformFeeKobo: 3000,
      merchantNetKobo: 97000,
      platformFeePercentage: 3,
    });
  });

  it("uses the merchant account's configured 2% or 5% storefront fee", () => {
    expect(calculateMerchantCheckoutFee(1000, 2).platformFeeKobo).toBe(2000);
    expect(calculateMerchantCheckoutFee(1000, 5).platformFeeKobo).toBe(5000);
  });

  it("rejects merchant fees outside the storefront policy range", () => {
    expect(() => calculateMerchantCheckoutFee(1000, 1)).toThrow("between 2% and 5%");
    expect(() => calculateMerchantCheckoutFee(1000, 15)).toThrow("between 2% and 5%");
  });

  it("rejects invalid checkout amounts", () => {
    expect(() => calculateMerchantCheckoutFee(0, 3)).toThrow("at least KES 10");
    expect(() => calculateMerchantCheckoutFee(Number.NaN, 3)).toThrow("at least KES 10");
  });
});
