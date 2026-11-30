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

    return {
      success: true,
      campaignId: click?.campaign_id as string,
      ownerId: click?.owner_id as string,
      postId: click?.post_id as string | null,
    };
  });
