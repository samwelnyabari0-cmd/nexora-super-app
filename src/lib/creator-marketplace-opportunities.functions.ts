import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertApplicationCanBeReviewed, assertCampaignAcceptsApplications, assertInvitationCanBeAnswered } from "@/features/creator-marketplace/creatorOpportunities";
import {
  assertApprovedMarketplaceBrand,
  assertCreatorMarketplaceEligible,
  assertMarketplaceEnabled,
} from "@/features/creator-marketplace/authorization";

const publicCampaignFilters = z.object({
  topic: z.string().trim().max(40).optional(),
  search: z.string().trim().max(80).optional(),
});

export const listPublicMarketplaceCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => publicCampaignFilters.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    const db = context.supabase as any;
    let query = db.from("creator_marketplace_campaigns")
      .select("id,title,description,objective,deliverables,platforms,topic_tags,budget_min,budget_max,currency,application_deadline,starts_at,ends_at,requirements,brand_id,creator_marketplace_brands(brand_name,logo_url)")
      .eq("status", "published").eq("visibility", "public")
      .order("created_at", { ascending: false }).limit(50);
    if (data.topic) query = query.contains("topic_tags", [data.topic]);
    if (data.search) query = query.ilike("title", `%${data.search}%`);
    const { data: campaigns, error } = await query;
    if (error) throw new Error("Could not load public campaign briefs.");
    return { campaigns: campaigns ?? [] };
  });

export const applyToMarketplaceCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    campaignId: z.string().uuid(),
    proposal: z.string().trim().min(10).max(3000),
    proposedRate: z.number().min(0).max(100000000).nullable().optional(),
    currency: z.enum(["KES", "USD"]).default("KES"),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertCreatorMarketplaceEligible(context.userId, context.supabase);
    const db = context.supabase as any;
    const { data: campaign, error: campaignError } = await db.from("creator_marketplace_campaigns")
      .select("id,status,visibility,application_deadline")
      .eq("id", data.campaignId).maybeSingle();
    if (campaignError || !campaign) throw new Error("This public campaign is no longer accepting applications.");
    assertCampaignAcceptsApplications(campaign.status, campaign.visibility, campaign.application_deadline);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: application, error } = await (supabaseAdmin as any).from("creator_marketplace_applications")
      .insert({
        campaign_id: campaign.id,
        creator_id: context.userId,
        proposal: data.proposal,
        proposed_rate: data.proposedRate ?? null,
        proposed_currency: data.currency,
      }).select("id,campaign_id,status,created_at").single();
    if (error) {
      if (error.code === "23505") throw new Error("You have already applied to this campaign.");
      throw new Error("Could not submit your campaign application.");
    }
    return { success: true, application };
  });

export const listEligibleMarketplaceCreators = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ limit: z.number().int().min(1).max(50).default(30) }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { data: creators, error } = await (context.supabase as any).rpc("get_eligible_marketplace_creators", { p_limit: data.limit });
    if (error) throw new Error("Could not load eligible creators.");
    return { creators: creators ?? [] };
  });

export const sendMarketplaceInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    campaignId: z.string().uuid(),
    creatorId: z.string().uuid(),
    message: z.string().trim().max(2000).default(""),
    offerAmount: z.number().min(0).max(100000000).nullable().optional(),
    currency: z.enum(["KES", "USD"]).default("KES"),
    expiresAt: z.string().datetime().nullable().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: campaign, error: campaignError } = await admin.from("creator_marketplace_campaigns")
      .select("id,status,application_deadline").eq("id", data.campaignId)
      .eq("brand_id", context.userId).maybeSingle();
    if (campaignError || !campaign || !["published"].includes(campaign.status)) {
      throw new Error("Choose a published campaign owned by your approved brand.");
    }
    if (campaign.application_deadline && new Date(campaign.application_deadline).getTime() <= Date.now()) {
      throw new Error("This campaign's application deadline has passed.");
    }
    if (data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now()) {
      throw new Error("Invitation expiry must be in the future.");
    }
    const { data: eligible, error: eligibilityError } = await admin.rpc("is_creator_marketplace_eligible", { p_user_id: data.creatorId });
    if (eligibilityError || eligible !== true) throw new Error("This creator does not currently meet Marketplace eligibility requirements.");
    const { data: invitation, error } = await admin.from("creator_marketplace_invitations").insert({
      campaign_id: data.campaignId,
      brand_id: context.userId,
      creator_id: data.creatorId,
      message: data.message,
      offer_amount: data.offerAmount ?? null,
      offer_currency: data.currency,
      expires_at: data.expiresAt ?? new Date(Date.now() + 7 * 86_400_000).toISOString(),
    }).select("id,campaign_id,creator_id,status,expires_at").single();
    if (error) {
      if (error.code === "23505") throw new Error("An active invitation already exists for this creator and campaign.");
      throw new Error("Could not send the creator invitation.");
    }
    return { success: true, invitation };
  });

export const listMyMarketplaceInbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertMarketplaceEnabled(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const [{ data: invitations, error: invitationError }, { data: applications, error: applicationError }] = await Promise.all([
      admin.from("creator_marketplace_invitations")
        .select("id,campaign_id,brand_id,offer_amount,offer_currency,message,expires_at,status,created_at")
        .eq("creator_id", context.userId).order("created_at", { ascending: false }).limit(100),
      admin.from("creator_marketplace_applications")
        .select("id,campaign_id,proposal,proposed_rate,proposed_currency,status,brand_response,reviewed_at,created_at")
        .eq("creator_id", context.userId).order("created_at", { ascending: false }).limit(100),
    ]);
    if (invitationError || applicationError) throw new Error("Could not load your Creator Marketplace inbox.");
    const campaignIds = [...new Set([...(invitations ?? []).map((item: any) => item.campaign_id), ...(applications ?? []).map((item: any) => item.campaign_id)])];
    const brandIds = [...new Set((invitations ?? []).map((item: any) => item.brand_id))];
    const [{ data: campaigns, error: campaignsError }, { data: brands, error: brandsError }] = await Promise.all([
      campaignIds.length ? admin.from("creator_marketplace_campaigns").select("id,title,brand_id").in("id", campaignIds) : Promise.resolve({ data: [], error: null }),
      brandIds.length ? admin.from("creator_marketplace_brands").select("business_id,brand_name,logo_url").in("business_id", brandIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (campaignsError || brandsError) throw new Error("Could not load campaign context for your inbox.");
    const campaignMap = new Map((campaigns ?? []).map((item: any) => [item.id, item]));
    const brandMap = new Map((brands ?? []).map((item: any) => [item.business_id, item]));
    return {
      invitations: (invitations ?? []).map((item: any) => ({
        ...item,
        campaign: campaignMap.get(item.campaign_id) ?? null,
        brand: brandMap.get(item.brand_id) ?? null,
      })),
      applications: (applications ?? []).map((item: any) => ({
        ...item,
        campaign: campaignMap.get(item.campaign_id) ?? null,
      })),
    };
  });

export const respondToMarketplaceInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    invitationId: z.string().uuid(),
    decision: z.enum(["accepted", "declined"]),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    if (data.decision === "accepted") await assertCreatorMarketplaceEligible(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: invitation, error: invitationError } = await admin.from("creator_marketplace_invitations")
      .select("id,status,expires_at").eq("id", data.invitationId)
      .eq("creator_id", context.userId).maybeSingle();
    if (invitationError || !invitation) throw new Error("This invitation is no longer awaiting your response.");
    if (invitation.expires_at && new Date(invitation.expires_at).getTime() <= Date.now()) {
      await admin.from("creator_marketplace_invitations").update({ status: "expired" })
        .eq("id", invitation.id).eq("creator_id", context.userId).eq("status", "pending");
      throw new Error("This invitation has expired.");
    }
    assertInvitationCanBeAnswered(invitation.status, invitation.expires_at);
    const { data: updated, error } = await admin.from("creator_marketplace_invitations")
      .update({ status: data.decision }).eq("id", invitation.id)
      .eq("creator_id", context.userId).eq("status", "pending")
      .select("id,status").maybeSingle();
    if (error || !updated) throw new Error("Could not update this invitation.");
    return { success: true, invitation: updated };
  });

export const listMarketplaceApplicationsForMyBrand = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: campaigns, error: campaignError } = await admin.from("creator_marketplace_campaigns")
      .select("id,title").eq("brand_id", context.userId);
    if (campaignError) throw new Error("Could not load your campaigns.");
    const campaignIds = (campaigns ?? []).map((item: any) => item.id);
    if (!campaignIds.length) return { applications: [] };
    const { data: applications, error } = await admin.from("creator_marketplace_applications")
      .select("id,campaign_id,creator_id,proposal,proposed_rate,proposed_currency,status,brand_response,created_at")
      .in("campaign_id", campaignIds).order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error("Could not load campaign applications.");
    const creatorIds = [...new Set((applications ?? []).map((item: any) => item.creator_id))];
    const [{ data: creators, error: creatorsError }] = await Promise.all([
      creatorIds.length ? admin.from("profiles").select("id,display_name,handle,avatar_url,profile_category").in("id", creatorIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (creatorsError) throw new Error("Could not load creator profiles.");
    const campaignMap = new Map((campaigns ?? []).map((item: any) => [item.id, item]));
    const creatorMap = new Map((creators ?? []).map((item: any) => [item.id, item]));
    return {
      applications: (applications ?? []).map((item: any) => ({
        ...item,
        campaign: campaignMap.get(item.campaign_id) ?? null,
        creator: creatorMap.get(item.creator_id) ?? null,
      })),
    };
  });

export const reviewMarketplaceApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    applicationId: z.string().uuid(),
    decision: z.enum(["shortlisted", "accepted", "rejected"]),
    response: z.string().trim().max(2000).default(""),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await assertMarketplaceEnabled(context.supabase);
    await assertApprovedMarketplaceBrand(context.userId, context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: application, error: applicationError } = await admin.from("creator_marketplace_applications")
      .select("id,campaign_id,status").eq("id", data.applicationId).maybeSingle();
    if (applicationError || !application) throw new Error("This application cannot be reviewed.");
    assertApplicationCanBeReviewed(application.status);
    const { data: campaign, error: campaignError } = await admin.from("creator_marketplace_campaigns")
      .select("id").eq("id", application.campaign_id).eq("brand_id", context.userId).maybeSingle();
    if (campaignError || !campaign) throw new Error("You can review applications only for your own campaigns.");
    const { data: updated, error } = await admin.from("creator_marketplace_applications")
      .update({ status: data.decision, brand_response: data.response || null, reviewed_at: new Date().toISOString() })
      .eq("id", application.id).select("id,status,brand_response").single();
    if (error || !updated) throw new Error("Could not save your application decision.");
    return { success: true, application: updated };
  });
