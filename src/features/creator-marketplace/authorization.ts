export type CreatorMarketplaceEligibilitySnapshot = {
  accountType: string | null;
  category: string | null;
  createdAt: string | null;
  privateProfile: boolean;
  discoverable: boolean;
  followers: number;
  publicPosts: number;
  recentPublicPosts: number;
  openForCampaigns: boolean;
};

export type CreatorMarketplaceEligibilityCheck = {
  key: string;
  label: string;
  passed: boolean;
  actual: string;
  required: string;
};

export type CreatorMarketplaceEligibility = {
  eligible: boolean;
  checks: CreatorMarketplaceEligibilityCheck[];
};

export function evaluateCreatorMarketplaceEligibility(
  snapshot: CreatorMarketplaceEligibilitySnapshot,
  now = new Date(),
): CreatorMarketplaceEligibility {
  const ageDays = snapshot.createdAt
    ? Math.max(0, Math.floor((now.getTime() - new Date(snapshot.createdAt).getTime()) / 86_400_000))
    : 0;
  const checks: CreatorMarketplaceEligibilityCheck[] = [
    {
      key: "account",
      label: "Creator or Business account with a category",
      passed: ["creator", "business"].includes((snapshot.accountType ?? "").toLowerCase()) && Boolean(snapshot.category?.trim()),
      actual: snapshot.category?.trim() || "No category",
      required: "Creator/Business + category",
    },
    {
      key: "followers",
      label: "At least 1,000 followers",
      passed: snapshot.followers >= 1000,
      actual: String(snapshot.followers),
      required: "1,000",
    },
    {
      key: "account_age",
      label: "Account at least 30 days old",
      passed: ageDays >= 30,
      actual: `${ageDays} days`,
      required: "30 days",
    },
    {
      key: "public_posts",
      label: "At least 10 public posts",
      passed: snapshot.publicPosts >= 10,
      actual: String(snapshot.publicPosts),
      required: "10",
    },
    {
      key: "recent_posts",
      label: "At least 3 public posts in the last 30 days",
      passed: snapshot.recentPublicPosts >= 3,
      actual: String(snapshot.recentPublicPosts),
      required: "3",
    },
    {
      key: "profile_visibility",
      label: "Public and discoverable profile",
      passed: !snapshot.privateProfile && snapshot.discoverable,
      actual: snapshot.privateProfile ? "Private profile" : snapshot.discoverable ? "Public and discoverable" : "Discovery disabled",
      required: "Public + discoverable",
    },
    {
      key: "campaign_availability",
      label: "Open for brand campaigns",
      passed: snapshot.openForCampaigns,
      actual: snapshot.openForCampaigns ? "Open" : "Not open",
      required: "Open",
    },
  ];
  return { eligible: checks.every((check) => check.passed), checks };
}

export async function getCreatorMarketplaceEligibility(userId: string, supabase: any) {
  const [{ data: profile, error: profileError }, followersResult, postsResult, recentPostsResult, mediaKitResult] = await Promise.all([
    supabase.from("profiles")
      .select("account_type,profile_category,private_profile,discoverable,created_at")
      .eq("id", userId).maybeSingle(),
    supabase.from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", userId),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", userId).neq("audience", "private"),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", userId)
      .neq("audience", "private").gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()),
    supabase.from("creator_marketplace_profiles").select("is_open_for_campaigns").eq("user_id", userId).maybeSingle(),
  ]);
  if (profileError || followersResult.error || postsResult.error || recentPostsResult.error || mediaKitResult.error) {
    throw new Error("Could not verify Creator Marketplace eligibility. Please try again.");
  }
  const snapshot: CreatorMarketplaceEligibilitySnapshot = {
    accountType: profile?.account_type ?? null,
    category: profile?.profile_category ?? null,
    createdAt: profile?.created_at ?? null,
    privateProfile: Boolean(profile?.private_profile),
    discoverable: Boolean(profile?.discoverable),
    followers: followersResult.count ?? 0,
    publicPosts: postsResult.count ?? 0,
    recentPublicPosts: recentPostsResult.count ?? 0,
    openForCampaigns: Boolean(mediaKitResult.data?.is_open_for_campaigns),
  };
  return evaluateCreatorMarketplaceEligibility(snapshot);
}

export async function assertCreatorMarketplaceEligible(userId: string, supabase: any) {
  const eligibility = await getCreatorMarketplaceEligibility(userId, supabase);
  if (!eligibility.eligible) {
    const missing = eligibility.checks.filter((check) => !check.passed).map((check) => check.label);
    throw new Error(`Creator Marketplace eligibility requirements not met: ${missing.join(", ")}.`);
  }
  return eligibility;
}

export async function assertMarketplaceEnabled(supabase: any) {
  const { data, error } = await supabase.from("nexora_feature_flags")
    .select("enabled").eq("flag_key", "creator_marketplace_enabled").maybeSingle();
  if (error || data?.enabled !== true) {
    throw new Error("Creator Marketplace is currently unavailable.");
  }
}

export async function assertApprovedMarketplaceBrand(userId: string, supabase: any) {
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("account_type").eq("id", userId).maybeSingle();
  if (profileError || profile?.account_type !== "business") {
    throw new Error("A Business account is required to use Brand Marketplace.");
  }

  // Approval is written only by Nexora Admin. Never use merchant_accounts.is_verified.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: approval, error } = await (supabaseAdmin as any)
    .from("creator_marketplace_brand_approvals")
    .select("status")
    .eq("business_id", userId)
    .maybeSingle();
  if (error || approval?.status !== "approved") {
    throw new Error("Your business must be approved by Nexora Admin before using Brand Marketplace.");
  }
}
