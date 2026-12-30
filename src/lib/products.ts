export type SubscriptionTier = "free" | "pro" | "studio";

export interface SubscriptionProduct {
  id: SubscriptionTier;
  name: string;
  description: string;
  priceInCents: number;
  interval: "month";
  highlights: string[];
  platformCut: string;
}

export const SUBSCRIPTION_PRODUCTS: SubscriptionProduct[] = [
  {
    id: "pro",
    name: "NEXORA Pro",
    description: "More publishing capacity and precision creator controls.",
    priceInCents: 999,
    interval: "month",
    highlights: ["15 uploads per day", "50GB storage", "Up to 5GB per file", "60-minute long-form videos", "Creator Forge Edits mode", "15-item decks and 5 collaborators"],
    platformCut: "10%",
  },
  {
    id: "studio",
    name: "NEXORA Studio",
    description: "Advanced editing tools and higher publishing capacity for professional creators.",
    priceInCents: 2499,
    interval: "month",
    highlights: ["30 uploads per day", "250GB storage", "Up to 10GB per file", "Advanced timeline editor", "Voiceover and audio mixing", "30-item decks and unlimited collaborators", "Studio Channel and Ad creation formats"],
    platformCut: "5%",
  },
];

export function getSubscriptionProduct(id: string) {
  return SUBSCRIPTION_PRODUCTS.find((product) => product.id === id);
}
