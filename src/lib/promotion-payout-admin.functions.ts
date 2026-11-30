import { createHash } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { decryptPayoutPhone } from "@/lib/payout-destination-crypto";
import { DarajaRequestError, requestMpesaB2cPayment } from "@/lib/daraja-b2c.server";

/**
 * One-shot Sandbox-only administrator dispatch. A timeout/transport ambiguity
 * leaves the withdrawal processing for reconciliation and is never retried here.
 */
export const dispatchPromotionWithdrawalSandbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    withdrawalId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
    confirmSandboxOnly: z.literal(true),
  }).parse(input))
  .handler(async ({ data, context }) => {
    if (process.env.MPESA_ENVIRONMENT !== "sandbox") {
      return { success: false, error: "This dispatch action is locked to Daraja Sandbox." };
    }

    const { data: isAdmin, error: adminError } = await (context.supabase as any)
      .rpc("my_is_platform_admin");
    if (adminError || isAdmin !== true) {
      return { success: false, error: "Nexora administrator access required." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: request, error: requestError } = await (supabaseAdmin as any)
      .from("promotion_withdrawal_requests")
      .select("id,user_id,destination_id,method,payout_amount_minor,status,originator_conversation_id")
      .eq("id", data.withdrawalId)
      .maybeSingle();

    if (requestError || !request) {
      return { success: false, error: "Withdrawal request could not be loaded." };
    }
    if (request.status !== "pending" && request.status !== "queued") {
      return { success: false, error: "This withdrawal is not awaiting dispatch." };
    }
    if (request.method !== "mpesa" || request.originator_conversation_id) {
      return { success: false, error: "This withdrawal is not eligible for a new M-Pesa attempt." };
    }

    const { data: destination, error: destinationError } = await (supabaseAdmin as any)
      .from("promotion_payout_destinations")
      .select("id,user_id,method,is_active,verified_at,destination_ciphertext")
      .eq("id", request.destination_id)
      .eq("user_id", request.user_id)
      .maybeSingle();

    if (destinationError || !destination || destination.method !== "mpesa" ||
        destination.is_active !== true || !destination.verified_at ||
        typeof destination.destination_ciphertext !== "string" || !destination.destination_ciphertext) {
      return { success: false, error: "The linked M-Pesa destination is not verified and securely stored." };
    }

    const payoutMinor = Number(request.payout_amount_minor);
    if (!Number.isSafeInteger(payoutMinor) || payoutMinor <= 0 || payoutMinor % 100 !== 0) {
      return { success: false, error: "The payout amount must be a whole KES amount." };
    }

    let recipientPhoneE164: string;
    try {
      recipientPhoneE164 = decryptPayoutPhone(destination.destination_ciphertext);
    } catch {
      return { success: false, error: "The encrypted payout destination could not be verified." };
    }

    // Stable per-withdrawal ID: the database unique constraint and one-shot prepare
    // RPC prevent a second provider request after an ambiguous outcome.
    const originatorConversationId = "NX" + createHash("sha256")
      .update("nexora-daraja-b2c:" + request.id)
      .digest("hex").slice(0, 16).toUpperCase();

    const { data: prepared, error: prepareError } = await (supabaseAdmin as any).rpc(
      "prepare_promotion_mpesa_b2c_dispatch",
      {
        p_withdrawal_id: request.id,
        p_actor_id: context.userId,
        p_reason: data.reason,
        p_originator_conversation_id: originatorConversationId,
        // Sandbox only: this is a simulated test float, not a representation of
        // real Safaricom funds. Live dispatch must use a verified float source.
        p_available_float_minor: payoutMinor,
      },
    );
    if (prepareError || prepared?.success !== true) {
      return { success: false, error: prepareError?.message ?? "Could not prepare the Sandbox payout." };
    }

    try {
      const acknowledgement = await requestMpesaB2cPayment({
        amountKes: payoutMinor / 100,
        recipientPhoneE164,
        originatorConversationId,
        remarks: "Nexora creator withdrawal",
        occasion: "Sandbox payout test",
      });

      const { data: updated, error: updateError } = await (supabaseAdmin as any)
        .from("promotion_withdrawal_requests")
        .update({ provider_conversation_id: acknowledgement.ConversationID, updated_at: new Date().toISOString() })
        .eq("id", request.id)
        .eq("originator_conversation_id", originatorConversationId)
        .eq("status", "processing")
        .select("id")
        .maybeSingle();

      if (updateError || !updated) {
        console.error("[Promotion withdrawal] Daraja accepted Sandbox request; conversation ID persistence needs reconciliation.");
        return {
          success: true,
          accepted: true,
          outcomeUnknown: true,
          status: "processing",
          message: "Daraja accepted the Sandbox request. Nexora could not save its conversation reference; reconcile before any retry.",
        };
      }

      return {
        success: true,
        accepted: true,
        outcomeUnknown: false,
        status: "processing",
        message: "Daraja accepted the Sandbox request. The withdrawal remains processing until the result callback confirms paid or failed.",
      };
    } catch (error) {
      if (error instanceof DarajaRequestError && error.outcomeUnknown) {
        return {
          success: false,
          outcomeUnknown: true,
          status: "processing",
          message: "The Daraja request outcome is unknown. Funds remain reserved; reconcile the existing attempt before any retry.",
        };
      }

      const reason = error instanceof Error ? error.message : "Daraja rejected the Sandbox request.";
      const { error: refundError } = await (supabaseAdmin as any).rpc("fail_promotion_withdrawal", {
        p_withdrawal_id: request.id,
        p_reason: reason.slice(0, 500),
        p_idempotency_key: "daraja-sandbox-failure:" + originatorConversationId,
      });
      if (refundError) {
        console.error("[Promotion withdrawal] Definite Sandbox rejection could not be reconciled automatically.");
        return {
          success: false,
          outcomeUnknown: true,
          status: "processing",
          message: "Daraja rejected the Sandbox request, but Nexora could not restore the reserved balance. Manual reconciliation is required.",
        };
      }
      return { success: false, status: "failed", error: "Daraja rejected the Sandbox request; the reserved withdrawal balance was restored." };
    }
  });


export type PromotionWithdrawalAdminQueueItem = {
  id: string;
  userId: string;
  method: string;
  destinationLabel: string;
  destinationLast4: string;
  requestedAmountMinor: string;
  feeAmountMinor: string;
  payoutAmountMinor: string;
  currency: string;
  status: string;
  holdReason: string | null;
  identityCheckRequired: boolean;
  requestedAt: string;
  processedAt: string | null;
};

export const getPromotionWithdrawalAdminQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error: adminError } = await (context.supabase as any)
      .rpc("my_is_platform_admin");
    if (adminError || isAdmin !== true) {
      throw new Error("Nexora administrator access required.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .rpc("get_promotion_withdrawal_admin_queue", { p_limit: 100 });
    if (error) throw new Error("Could not load the administrator withdrawal queue.");

    const rows = Array.isArray(data?.withdrawals) ? data.withdrawals : [];
    const withdrawals: PromotionWithdrawalAdminQueueItem[] = rows.map((row: any) => {
      const snapshot = row.destination_snapshot && typeof row.destination_snapshot === "object"
        ? row.destination_snapshot
        : {};
      return {
        id: String(row.id),
        userId: String(row.user_id),
        method: String(row.method),
        destinationLabel: typeof snapshot.display_label === "string"
          ? snapshot.display_label
          : typeof snapshot.label === "string" ? snapshot.label : "Verified payout destination",
        destinationLast4: typeof snapshot.destination_last4 === "string"
          ? snapshot.destination_last4.slice(-4)
          : typeof snapshot.last4 === "string" ? snapshot.last4.slice(-4) : "",
        requestedAmountMinor: String(row.requested_amount_minor ?? "0"),
        feeAmountMinor: String(row.fee_amount_minor ?? "0"),
        payoutAmountMinor: String(row.payout_amount_minor ?? "0"),
        currency: String(row.currency ?? "KES").trim(),
        status: String(row.status),
        holdReason: typeof row.hold_reason === "string" ? row.hold_reason : null,
        identityCheckRequired: row.identity_check_required === true,
        requestedAt: String(row.requested_at),
        processedAt: typeof row.processed_at === "string" ? row.processed_at : null,
      };
    });

    return {
      withdrawals,
      counts: data?.counts ?? {},
      generatedAt: typeof data?.generated_at === "string" ? data.generated_at : null,
    };
  });
