import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const PAYSTACK_API = "https://api.paystack.co";
type RefundStatus = "pending" | "processing" | "needs-attention" | "failed" | "processed";

/** Normalize Paystack/API and database spellings to the RPC's canonical status. */
function refundStatus(value: unknown): RefundStatus | null {
  const normalized = typeof value === "string" ? value.trim().toLowerCase().replaceAll("_", "-") : "";
  return normalized === "pending" || normalized === "processing" || normalized === "needs-attention" || normalized === "failed" || normalized === "processed"
    ? normalized
    : null;
}

async function getGatewayRefund(reference: string, apiKey: string) {
  const response = await fetch(`${PAYSTACK_API}/refund?reference=${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${apiKey}`, "Cache-Control": "no-cache" },
    cache: "no-store",
  });
  const payload = await response.json() as { status?: boolean; data?: Array<Record<string, unknown>> };
  if (!response.ok || payload.status !== true) throw new Error("Could not retrieve the Paystack refund status.");
  return payload.data?.[0] ?? null;
}

export const cancelBoostCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const admin = supabaseAdmin as any;
    try {
      const { data: campaign, error: campaignError } = await admin
        .from("boost_campaigns")
        .select("id,owner_id,payment_method,status,payment_reference,total_budget,platform_fee,spent_amount")
        .eq("id", data.campaignId)
        .eq("owner_id", context.userId)
        .maybeSingle();

      if (campaignError) throw new Error(campaignError.message);
      if (!campaign) return { success: false, error: "Campaign not found." };

      if (campaign.payment_method === "wallet") {
        if (campaign.status === "cancelled") return { success: true, status: "cancelled", walletRefund: 0, message: "Campaign already cancelled." };
        const { data: result, error } = await (context.supabase as any).rpc("set_boost_campaign_status", {
          p_campaign_id: data.campaignId, p_action: "cancel",
        });
        if (error) throw new Error(error.message);
        return {
          success: true,
          status: "cancelled",
          walletRefund: Number(result?.wallet_refund ?? 0),
          message: String(result?.refund_note ?? "Campaign cancelled."),
        };
      }

      if (campaign.payment_method !== "paystack") return { success: false, error: "Unsupported campaign payment method." };
      let preparedRefundAmount: number | null = null;
      let preparedCommissionReversal: boolean | null = null;
      if (campaign.status !== "cancelled") {
        const { data: prepared, error } = await admin.rpc("prepare_paystack_boost_campaign_cancellation", {
          p_campaign_id: data.campaignId,
          p_owner_id: context.userId,
        });
        if (error) throw new Error(error.message);
        if (!prepared?.refund_required) {
          return { success: true, status: "cancelled", refundStatus: "not_required", message: String(prepared?.refund_note ?? "Campaign cancelled; no gateway refund is due.") };
        }
        preparedRefundAmount = Number(prepared.refund_amount);
        preparedCommissionReversal = Boolean(prepared.reverse_commission_on_success);
      }

      if (!campaign.payment_reference) {
        return { success: true, status: "cancelled", refundStatus: "not_required", message: "No verified Paystack payment was recorded; no refund is due." };
      }

      const already = await admin.from("promotion_paystack_refunds")
        .select("status,refund_amount,refund_reference")
        .eq("campaign_id", data.campaignId)
        .maybeSingle();
      if (already.error) throw new Error(already.error.message);

      const spent = Number(campaign.spent_amount ?? 0);
      const budgetRefund = Math.max(0, Number(campaign.total_budget) - spent);
      const reverseCommission = preparedCommissionReversal ?? spent <= 0;
      const amount = Math.round((preparedRefundAmount ?? (budgetRefund + (reverseCommission ? Number(campaign.platform_fee ?? 0) : 0))) * 100) / 100;

      if (already.data) {
        const apiKey = process.env["UDC_PAYSTACK_2_API_KEY"];
        if (!apiKey) return { success: false, error: "Paystack refund status cannot be checked because the gateway is not configured." };
        if (already.data.status === "pending" || already.data.status === "processing" || already.data.status === "needs_attention") {
          const gateway = await getGatewayRefund(already.data.refund_reference, apiKey);
          const status = refundStatus(gateway?.status);
          const gatewayAmount = Number(gateway?.amount);
          if (status && Number.isSafeInteger(gatewayAmount) && gatewayAmount > 0) {
            const { error } = await admin.rpc("apply_paystack_promotion_refund_event", {
              p_transaction_reference: campaign.payment_reference,
              p_status: status,
              p_amount_kes: gatewayAmount / 100,
              p_currency: String(gateway?.currency ?? ""),
            });
            if (error) throw new Error(error.message);
          }
        }
        const latest = await admin.from("promotion_paystack_refunds").select("status,refund_amount").eq("campaign_id", data.campaignId).single();
        if (latest.error) throw new Error(latest.error.message);
        return { success: true, status: "cancelled", refundStatus: latest.data.status, refundAmount: Number(latest.data.refund_amount), message: latest.data.status === "processed" ? "Paystack confirms the refund was processed." : `Paystack refund status: ${latest.data.status}.` };
      }

      if (amount <= 0) return { success: true, status: "cancelled", refundStatus: "not_required", refundAmount: 0, message: "No unused campaign funds remain to refund." };

      const apiKey = process.env["UDC_PAYSTACK_2_API_KEY"];
      if (!apiKey) return { success: false, error: "Paystack is not configured; the campaign is cancelled but its refund request is pending setup." };

      const refundReference = `nxboostrefund${String(data.campaignId).replaceAll("-", "")}`;
      const { error: insertError } = await admin.from("promotion_paystack_refunds").insert({
        campaign_id: data.campaignId,
        owner_id: context.userId,
        transaction_reference: campaign.payment_reference,
        refund_reference: refundReference,
        refund_amount: amount,
        commission_reversal_due: reverseCommission,
        status: "pending",
      });
      if (insertError) {
        const { data: existing, error: existingError } = await admin.from("promotion_paystack_refunds")
          .select("status,refund_amount").eq("campaign_id", data.campaignId).maybeSingle();
        if (existingError || !existing) throw new Error(insertError.message);
        return { success: true, status: "cancelled", refundStatus: existing.status, refundAmount: Number(existing.refund_amount), message: `Paystack refund status: ${existing.status}.` };
      }

      let response: Response;
      try {
        response = await fetch(`${PAYSTACK_API}/refund`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            transaction: campaign.payment_reference,
            amount: Math.round(amount * 100),
            currency: "KES",
            reference: refundReference,
            customer_note: "Nexora promotion cancellation refund",
            merchant_note: `Nexora promotion refund for campaign ${data.campaignId}`,
          }),
          cache: "no-store",
        });
      } catch {
        return { success: true, status: "cancelled", refundStatus: "pending", refundAmount: amount, message: "Refund request may have reached Paystack. Nexora will reconcile it using the same refund reference; do not submit another refund." };
      }

      const payload = await response.json() as { status?: boolean; message?: string; data?: Record<string, unknown> };
      let gatewayData = payload.data;
      if (response.status === 409) {
        gatewayData = await getGatewayRefund(refundReference, apiKey) ?? undefined;
      } else if (!response.ok || payload.status !== true) {
        await admin.from("promotion_paystack_refunds").update({
          status: "failed", failure_reason: String(payload.message ?? `Paystack HTTP ${response.status}`), updated_at: new Date().toISOString(),
        }).eq("campaign_id", data.campaignId).neq("status", "processed");
        return { success: false, status: "cancelled", refundStatus: "failed", error: String(payload.message ?? "Paystack could not initiate the refund.") };
      }

      const status = refundStatus(gatewayData?.status);
      const gatewayAmount = Number(gatewayData?.amount);
      if (!status || !Number.isSafeInteger(gatewayAmount) || gatewayAmount <= 0) {
        return { success: true, status: "cancelled", refundStatus: "pending", refundAmount: amount, message: "Paystack accepted or may have accepted the request. The refund remains pending reconciliation." };
      }

      const { error: reconcileError } = await admin.rpc("apply_paystack_promotion_refund_event", {
        p_transaction_reference: campaign.payment_reference,
        p_status: status,
        p_amount_kes: gatewayAmount / 100,
        p_currency: String(gatewayData?.currency ?? ""),
      });
      if (reconcileError) throw new Error(reconcileError.message);

      const { data: latest, error: latestError } = await admin.from("promotion_paystack_refunds")
        .select("status,refund_amount").eq("campaign_id", data.campaignId).single();
      if (latestError) throw new Error(latestError.message);
      return { success: true, status: "cancelled", refundStatus: latest.status, refundAmount: Number(latest.refund_amount), message: latest.status === "processed" ? "Paystack confirms the refund was processed." : `Paystack refund status: ${latest.status}.` };
    } catch (error) {
      console.error("[Paystack] promotion cancellation/refund failed", error);
      return { success: false, error: error instanceof Error ? error.message : "Could not cancel the promotion safely." };
    }
  });
