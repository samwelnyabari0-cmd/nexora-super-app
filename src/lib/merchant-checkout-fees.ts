/**
 * Merchant storefront fees are a separate commercial policy from creator
 * earnings commissions. This function deliberately accepts no subscription
 * tier and only uses the merchant account's configured platform fee.
 */
export type MerchantCheckoutFee = {
  totalKobo: number;
  platformFeeKobo: number;
  merchantNetKobo: number;
  platformFeePercentage: number;
};

export function calculateMerchantCheckoutFee(
  amountKes: number,
  platformFeePercentage: number,
): MerchantCheckoutFee {
  if (!Number.isFinite(amountKes) || amountKes < 10) {
    throw new Error("Store checkout amount must be at least KES 10.");
  }
  if (
    !Number.isFinite(platformFeePercentage) ||
    platformFeePercentage < 2 ||
    platformFeePercentage > 5
  ) {
    throw new Error("Merchant storefront platform fee must be between 2% and 5%.");
  }

  const totalKobo = Math.round(amountKes * 100);
  if (!Number.isSafeInteger(totalKobo) || totalKobo <= 0) {
    throw new Error("Store checkout amount is invalid.");
  }

  const platformFeeKobo = Math.round(totalKobo * platformFeePercentage / 100);
  return {
    totalKobo,
    platformFeeKobo,
    merchantNetKobo: totalKobo - platformFeeKobo,
    platformFeePercentage,
  };
}
