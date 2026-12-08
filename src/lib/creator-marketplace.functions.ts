import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  assertApprovedMarketplaceBrand,
  assertMarketplaceEnabled,
} from "@/features/creator-marketplace/authorization";

const brandProfileInput = z.object({
  brandName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).default(""),
  websiteUrl: z.union([z.string().url(), z.literal("")]).optional().default(""),
  topicTags: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
});

const campaignDraftInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(10).max(5000),
  objective: z.string().trim().max(300).optional().default(""),
  deliverables: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  platforms: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  topicTags: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
  budgetMin: z.number().min(0).max(100000000),
  budgetMax: z.number().min(0).max(100000000),
  currency: z.enum(["KES", "USD"]).default("KES"),
  applicationDeadline: z.string().datetime().nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  visibility: z.enum(["public", "invitation_only"]).default("public"),
  requirements: z.string().max(3000).default(""),
}).refine((value) => value.budgetMax >= value.budgetMin, {
  message: "Maximum budget must be at least the minimum budget.",
  path: ["budgetMax"],
}).refine((value) => !value.endsAt || !value.startsAt || value.endsAt >= value.startsAt, {
  message: "Campaign end date must be on or after the start date.",
  path: ["endsAt"],
});

export const getMyMarketplaceBrand = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const [profileResult, flagResult, brandResult, approvalResult] = await Promise.all([
      context.supabase.from("profiles").select("account_type,display_name,handle").eq("id", context.userId).maybeSingle(),
      context.supabase.from("nexora_feature_flags").select("enabled").eq("flag_key", "creator_marketplace_enabled").maybeSingle(),
      admin.from("creator_marketplace_brands").select("business_id,brand_name,description,website_url,topic_tags").eq("business_id", context.userId).maybeSingle(),
      admin.from("creator_marketplace_brand_approvals").select("status,review_note,reviewed_at").eq("business_id", context.userId).maybeSingle(),
    ]);
    if (profileResult.error || flagResult.error || brandResult.error || approvalResult.error) {
      throw new Error("Could not load your Brand Marketplace status.");
    }
    return {
      accountType: profileResult.data?.account_type ?? "personal",
      displayName: profileResult.data?.display_name ?? "",
      handle: profileResult.data?.handle ?? "",
      featureEnabled: flagResult.data?.enabled === true,
      brand: brandResult.data ?? null,
      approval: approvalResult.data ?? { status: "not_submitted", review_note: null, reviewed_at: null },
    };
  });

export const saveMarketplaceBrandProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => brandProfileInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    const { data: profile, error: profileError } = await context.supabase.from("profiles")
      .select("account_type").eq("id", context.userId).maybeSingle();
    if (profileError || profile?.account_type !== "business") {
      throw new Error("A Business account is required to create a brand profile.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: brand, error } = await admin.from("creator_marketplace_brands").upsert({
      business_id: context.userId,
      brand_name: data.brandName,
      description: data.description,
      website_url: data.websiteUrl || null,
      topic_tags: data.topicTags,
    }, { onConflict: "business_id" }).select("business_id,brand_name,description,website_url,topic_tags").single();
    if (error) throw new Error("Could not save your brand profile.");
    return { success: true, brand };
  });

export const listMyMarketplaceCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("creator_marketplace_campaigns")
      .select("id,title,description,budget_min,budget_max,currency,visibility,status,application_deadline,created_at,updated_at")
      .eq("brand_id", context.userId).order("updated_at", { ascending: false }).limit(100);
    if (error) throw new Error("Could not load your campaign briefs.");
    return { campaigns: data ?? [] };
  });

export const saveMarketplaceCampaignDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => campaignDraftInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: brand, error: brandError } = await admin.from("creator_marketplace_brands")
      .select("business_id").eq("business_id", context.userId).maybeSingle();
    if (brandError || !brand) throw new Error("Save your brand profile before creating a campaign brief.");

    const payload = {
      brand_id: context.userId,
      title: data.title,
      description: data.description,
      objective: data.objective || null,
      deliverables: data.deliverables,
      platforms: data.platforms,
      topic_tags: data.topicTags,
      budget_min: data.budgetMin,
      budget_max: data.budgetMax,
      currency: data.currency,
      application_deadline: data.applicationDeadline ?? null,
      starts_at: data.startsAt ?? null,
      ends_at: data.endsAt ?? null,
      visibility: data.visibility,
      requirements: data.requirements,
      status: "draft",
    };

    const result = data.id
      ? await admin.from("creator_marketplace_campaigns").update(payload)
          .eq("id", data.id).eq("brand_id", context.userId).eq("status", "draft")
          .select("id,title,status,visibility,budget_min,budget_max,currency,application_deadline").maybeSingle()
      : await admin.from("creator_marketplace_campaigns").insert(payload)
          .select("id,title,status,visibility,budget_min,budget_max,currency,application_deadline").single();

    if (result.error || !result.data) throw new Error("Could not save the campaign draft. Check that it is still a draft owned by your brand.");
    return { success: true, campaign: result.data };
  });

export const publishMarketplaceCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: campaign, error: campaignError } = await admin.from("creator_marketplace_campaigns")
      .select("id,status,application_deadline").eq("id", data.campaignId)
      .eq("brand_id", context.userId).maybeSingle();
    if (campaignError || !campaign) throw new Error("Campaign not found for your brand.");
    if (!["draft", "paused"].includes(campaign.status)) throw new Error("Only draft or paused campaigns can be published.");
    if (campaign.application_deadline && new Date(campaign.application_deadline).getTime() <= Date.now()) {
      throw new Error("Choose an application deadline in the future before publishing.");
    }
    const { data: updated, error } = await admin.from("creator_marketplace_campaigns")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", campaign.id).eq("brand_id", context.userId)
      .select("id,title,status,visibility,application_deadline").single();
    if (error || !updated) throw new Error("Could not publish this campaign.");
    return { success: true, campaign: updated };
  });
