import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PAYSTACK_URL = "https://api.paystack.co";

async function promotionPaystack(path: string, init?: RequestInit) {
  const secret = process.env["UDC_PAYSTACK_2_API_KEY"] || process.env["UDC_PAYSTACK_1_API_KEY"];
  if (!secret) throw new Error("Paystack is not configured.");
  const response = await fetch(`${PAYSTACK_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json", ...init?.headers },
  });
  const raw = await response.text();
  let body: { status?: boolean; message?: string; data?: unknown };
  try { body = JSON.parse(raw) as typeof body; }
  catch { throw new Error(`Paystack request failed (HTTP ${response.status}).`); }
  if (!response.ok || body.status !== true) throw new Error(body.message ?? `Paystack error (HTTP ${response.status}).`);
  return body;
}

const promotionInput = z.object({
  postId: z.string().uuid(),
  campaignType: z.enum(["regular", "sponsored_pin"]),
  goal: z.enum(["views", "profile", "messages", "pin"]),
  pinTier: z.enum(["top6", "top10", "top20"]).nullable(),
  totalBudgetKes: z.number().int().positive().max(100000000),
  durationMinutes: z.number().int().min(1440).max(43200),
  paymentMethod: z.enum(["wallet", "paystack"]),
  requestId: z.string().uuid(),
  targeting: z.record(z.string(), z.unknown()).default({}),
}).superRefine((value, ctx) => {
  if (value.campaignType === "regular") {
    if (value.goal === "pin" || value.pinTier !== null) {
      ctx.addIssue({ code: "custom", message: "Regular Promotion requires a growth objective and no pin tier." });
    }
    if (value.totalBudgetKes < 200) {
      ctx.addIssue({ code: "custom", message: "Regular Promotion starts at KES 200." });
    }
  }
  if (value.campaignType === "sponsored_pin") {
    if (value.goal !== "pin" || value.pinTier === null) {
      ctx.addIssue({ code: "custom", message: "Sponsored Pin requires a Top 6, Top 10 or Top 20 tier." });
    }
    const minimum = value.pinTier === "top6" ? 1000 : value.pinTier === "top10" ? 5000 : 10000;
    if (value.totalBudgetKes < minimum) {
      ctx.addIssue({ code: "custom", message: `The ${value.pinTier?.toUpperCase() ?? "selected"} tier requires at least KES ${minimum.toLocaleString("en-KE")}.` });
    }
  }
  if (value.campaignType === "sponsored_pin" && value.durationMinutes > 20160) {
    ctx.addIssue({ code: "custom", message: "Sponsored Pin duration cannot exceed 14 days." });
  }
});

async function createCampaign(input: z.infer<typeof promotionInput>, context: { supabase: any }) {
  const { data, error } = await context.supabase.rpc("create_promotion_campaign", {
    p_post_id: input.postId,
    p_campaign_type: input.campaignType,
    p_goal: input.goal,
    p_pin_tier: input.pinTier,
    p_total_budget_minor: Math.round(input.totalBudgetKes * 100),
    p_duration_minutes: input.durationMinutes,
    p_payment_method: input.paymentMethod,
    p_request_id: input.requestId,
    p_targeting: input.targeting,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Campaign could not be created.");
  return data;
}

export const launchPromotionCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => promotionInput.parse(input))
  .handler(async ({ data, context }) => {
    try {
      if (data.paymentMethod !== "wallet") throw new Error("Choose Paystack checkout for this payment method.");
      const campaignId = await createCampaign(data, context);
      return { success: true, campaignId };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Could not launch campaign." };
    }
  });

export const initPromotionPaystackCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => promotionInput.parse({ ...(input as Record<string, unknown>), paymentMethod: "paystack" }))
  .handler(async ({ data, context }) => {
    try {
      const email = (context.claims as Record<string, unknown> | undefined)?.email;
      if (typeof email !== "string" || !email.includes("@")) throw new Error("A valid account email is required for Paystack checkout.");
      const campaignId = await createCampaign({ ...data, paymentMethod: "paystack" }, context);
      const reference = `nx-promo-${crypto.randomUUID()}`;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const { data: claimed, error: claimError } = await admin.from("promotion_campaigns")
        .update({ payment_reference: reference })
        .eq("id", campaignId).eq("owner_id", context.userId)
        .eq("payment_status", "pending").is("payment_reference", null)
        .select("id").maybeSingle();
      if (claimError) throw new Error(claimError.message);
      if (!claimed) throw new Error("A Paystack checkout is already pending for this campaign. Complete or verify that payment before starting another.");
      try {
        const origin = getRequestHeader("origin") ?? "https://samwelnyabari0-cmd-nexora-super-app.vercel.app";
        const amountMinor = Math.round(data.totalBudgetKes * 100);
        const result = await promotionPaystack("/transaction/initialize", {
          method: "POST",
          body: JSON.stringify({
            email, amount: amountMinor, currency: "KES", reference,
            callback_url: `${origin}/promote-content?promotion=return&campaign_id=${campaignId}`,
            metadata: { app: "nexora", kind: "promotion_campaign", owner_id: context.userId, campaign_id: campaignId, expected_amount_minor: amountMinor },
          }),
        });
        const authorizationUrl = (result.data as { authorization_url?: string } | undefined)?.authorization_url;
        if (!authorizationUrl) throw new Error("Paystack did not return a checkout URL.");
        return { success: true, campaignId, reference, authorizationUrl, amountKes: data.totalBudgetKes };
      } catch (checkoutError) {
        await admin.from("promotion_campaigns").update({ payment_reference: null })
          .eq("id", campaignId).eq("payment_reference", reference).eq("payment_status", "pending");
        throw checkoutError;
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Could not start Paystack checkout." };
    }
  });

export const verifyPromotionPaystackPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ campaignId: z.string().uuid(), reference: z.string().min(3).max(140) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const result = await promotionPaystack(`/transaction/verify/${encodeURIComponent(data.reference)}`);
      const tx = result.data as { reference?: string; status?: string; amount?: number; currency?: string; metadata?: Record<string, unknown> } | undefined;
      if (tx?.status !== "success") return { paid: false, error: `Payment not completed (${tx?.status ?? "unknown"}).` };
      const metadata = tx.metadata ?? {};
      if (tx.reference !== data.reference || tx.currency !== "KES" || metadata.app !== "nexora" ||
        metadata.kind !== "promotion_campaign" || metadata.owner_id !== context.userId || metadata.campaign_id !== data.campaignId) {
        return { paid: false, error: "Paystack payment does not match this campaign or account." };
      }
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const { data: campaign, error: campaignError } = await admin.from("promotion_campaigns")
        .select("id,owner_id,total_budget_minor,payment_method,payment_status,payment_reference").eq("id", data.campaignId).maybeSingle();
      if (campaignError) throw new Error(campaignError.message);
      if (!campaign || campaign.owner_id !== context.userId || campaign.payment_method !== "paystack") {
        return { paid: false, error: "Campaign not found for this account." };
      }
      if (campaign.payment_reference !== data.reference) {
        return { paid: false, error: "This payment reference is not the active checkout for the campaign." };
      }
      const verifiedMinor = Number(tx.amount);
      const expectedMinor = Number(campaign.total_budget_minor);
      if (!Number.isSafeInteger(verifiedMinor) || verifiedMinor !== expectedMinor || Number(metadata.expected_amount_minor) !== expectedMinor) {
        return { paid: false, error: "Verified payment amount does not match the campaign budget." };
      }
      const { data: activated, error: activationError } = await admin.rpc("activate_promotion_campaign", {
        p_campaign_id: data.campaignId, p_owner_id: context.userId, p_reference: data.reference, p_paid_amount_minor: verifiedMinor,
      });
      if (activationError) throw new Error(activationError.message);
      return activated === true ? { paid: true, campaignId: data.campaignId } :
        { paid: false, needsRefundReview: true, error: "Payment received, but this campaign requires refund review before activation." };
    } catch (error) {
      return { paid: false, error: error instanceof Error ? error.message : "Could not verify Paystack payment." };
    }
  });
