import { createHash, createHmac, randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,60}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;

export const getOpenSponsoredPinCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    sort: z.enum(["highest_pool", "ending_soon", "least_competition"]).default("highest_pool"),
    category: z.string().trim().max(80).optional(),
    limit: z.number().int().min(1).max(50).default(30),
    offset: z.number().int().min(0).default(0),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: campaigns, error } = await (context.supabase as any).rpc(
      "get_open_sponsored_pin_campaigns",
      {
        p_sort: data.sort,
        p_category: data.category ?? null,
        p_limit: data.limit,
        p_offset: data.offset,
      },
    );
    if (error) throw new Error(error.message);
    return campaigns ?? [];
  });

export const joinSponsoredPinCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: joined, error } = await (context.supabase as any).rpc(
      "join_sponsored_pin_campaign",
      { p_campaign_id: data.campaignId, p_token_hash: tokenHash },
    );
    if (error) return { success: false, error: error.message };
    return {
      success: true,
      participantId: joined?.participant_id as string,
      alreadyJoined: joined?.already_joined === true,
      sharePath: `/sponsored-pin/${token}`,
    };
  });

export const recordSponsoredPinClick = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    token: z.string().regex(TOKEN_PATTERN),
    deviceId: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const secret = process.env.NEXORA_ATTRIBUTION_HASH_SECRET;
    if (!secret || secret.length < 32) {
      return { success: false, error: "Sponsored Pin attribution security is not configured yet." };
    }

    const tokenHash = createHash("sha256").update(data.token).digest("hex");
    if (!HASH_PATTERN.test(tokenHash)) {
      return { success: false, error: "This promoter link could not be verified." };
    }
    const deviceHash = createHmac("sha256", secret).update(`device:${data.deviceId}`).digest("hex");
    const forwardedFor = getRequestHeader("x-forwarded-for") ?? "";
    const ip = forwardedFor.split(",")[0]?.trim() ?? "";
    const ipHash = ip
      ? createHmac("sha256", secret).update(`ip:${ip}`).digest("hex")
      : null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: click, error } = await (supabaseAdmin as any).rpc(
      "record_sponsored_pin_attribution_click",
      {
        p_visitor_user_id: context.userId,
        p_token_hash: tokenHash,
        p_device_fingerprint_hash: deviceHash,
        p_ip_hash: ipHash,
      },
    );
    if (error) return { success: false, error: error.message };

    const campaignId = click?.campaign_id as string;
    const { error: visitError } = await (supabaseAdmin as any).rpc(
      "record_sponsored_pin_attributed_event",
      {
        p_campaign_id: campaignId,
        p_visitor_user_id: context.userId,
        p_event_type: "profile_visit",
        p_event_reference: `profile_visit:${campaignId}:${context.userId}`,
      },
    );
    if (visitError) {
      console.error("[Sponsored Pin] Profile visit attribution failed", visitError.message);
    }

    return {
      success: true,
      campaignId,
      ownerId: click?.owner_id as string,
      postId: click?.post_id as string | null,
      riskReviewRequired: click?.risk_review_required === true,
    };
  });


export const getSponsoredPinLeaderboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    campaignId: z.string().uuid(),
    limit: z.number().int().min(1).max(50).default(20),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "get_sponsored_pin_leaderboard_v2",
      { p_campaign_id: data.campaignId, p_limit: data.limit },
    );
    if (error) throw new Error(error.message);
    return rows ?? [];
  });


export const getMySponsoredPinScoreHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    campaignId: z.string().uuid(),
    limit: z.number().int().min(1).max(100).default(20),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "get_my_sponsored_pin_score_history_v2",
      { p_campaign_id: data.campaignId, p_limit: data.limit },
    );
    if (error) throw new Error(error.message);
    return rows ?? [];
  });
