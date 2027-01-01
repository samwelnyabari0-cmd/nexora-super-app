export type CreatorMembershipOffer = {
  tierName: string;
  monthlyPriceUsd: number;
};

export function normalizeCreatorMembershipOffer(
  _tierName: string,
  _monthlyPriceUsd: number,
): CreatorMembershipOffer | null {
  return null;
}
