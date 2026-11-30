import { createHash, createHmac, randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,60}$/;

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
    if (error) {
      return { success: false, error: error.message };
    }
    const origin = getRequestHeader("origin") ?? "https://nexora-super-app.vercel.app";
    return {
      success: true,
      participantId: joined?.participant_id as string,
      alreadyJoined: joined?.already_joined === true,
      shareUrl: `${origin}/sponsored-pin/${token}`,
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
    const deviceHash = createHmac("sha256", secret).update(`device:${data.deviceId}`).digest("hex");
    const forwardedFor = getRequestHeader("x-forwarded-for") ?? "";
    const ip = forwardedFor.split(",")[0]?.trim() ?? "";
    const ipHash = ip
      ? createHmac("sha256", secret).update(`ip:${ip}`).digest("hex")
      : null;

    const { data: click, error } = await (context.supabase as any).rpc(
      "record_sponsored_pin_attribution_click",
      {
        p_token_hash: tokenHash,
        p_device_fingerprint_hash: deviceHash,
        p_ip_hash: ipHash,
      },
    );
    if (error) return { success: false, error: error.message };

    const campaignId = click?.campaign_id as string;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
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


export const requestPromotionWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    destinationId: z.string().uuid(),
    amountKes: z.number().finite().min(500).max(50_000_000).multipleOf(0.01),
    idempotencyKey: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const amountMinor = Math.round(data.amountKes * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 50_000) {
      return { success: false, error: "Minimum withdrawal is KES 500." };
    }

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: result, error } = await (supabaseAdmin as any).rpc(
        "request_promotion_withdrawal",
        {
          p_user_id: context.userId,
          p_destination_id: data.destinationId,
          p_requested_amount_minor: amountMinor,
          p_idempotency_key: data.idempotencyKey,
        },
      );
      if (error) throw new Error(error.message);
      return { success: true, result };
    } catch (error) {
      console.error("[Promotion withdrawal] request failed", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Could not submit withdrawal.",
      };
    }
  });
