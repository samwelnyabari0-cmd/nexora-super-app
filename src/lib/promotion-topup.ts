export interface PromotionalTopUpVerificationInput {
  status?: string;
  reference?: string;
  amount?: number;
  currency?: string;
  metadata?: Record<string, unknown>;
}

export function getVerifiedPromotionalTopUpAmount(
  transaction: PromotionalTopUpVerificationInput,
  expectedReference: string,
  expectedUserId: string,
): number | null {
  const metadata = transaction.metadata ?? {};
  const amount = Number(transaction.amount);
  const expectedAmount = Number(metadata.expected_amount_minor);

  if (
    transaction.status !== "success" ||
    transaction.reference !== expectedReference ||
    transaction.currency !== "KES" ||
    metadata.app !== "nexora" ||
    metadata.kind !== "nexora_promotional_balance_top_up" ||
    metadata.user_id !== expectedUserId ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !Number.isSafeInteger(expectedAmount) ||
    expectedAmount !== amount
  ) return null;

  return amount;
}
