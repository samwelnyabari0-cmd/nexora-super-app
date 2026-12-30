
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";

const PAYSTACK_API = "https://api.paystack.co";
const MAX_SIGNATURE_AGE_SECONDS = 300;

function safeHexEqual(expected: string, received: string): boolean {
  if (!/^[a-f0-9]+$/i.test(expected) || !/^[a-f0-9]+$/i.test(received)) {
    return false;
  }

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received, "hex");

  return a.length === b.length && timingSafeEqual(a, b);
}

function verifyWebhookSignature(
  rawBody: string,
  request: Request
): boolean {
  const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const apiSecret = process.env.UDC_PAYSTACK_2_API_KEY;

  const currentHeader = request.headers.get("paystack-signature");

  // Current Paystack webhook signature
  if (currentHeader && signingSecret) {
    // Paystack can include multiple v1 signatures during signing-secret rotation.
    // Preserve every v1 value rather than collapsing duplicate header fields.
    const headerParts = currentHeader.split(",").map((part) => part.trim());
    const timestampPart = headerParts.find((part) => part.startsWith("t="));
    const timestamp = Number(timestampPart?.slice(2));
    const signatures = headerParts
      .filter((part) => part.startsWith("v1="))
      .map((part) => {
        const value = part.slice(3);
        const separator = value.indexOf(":");
        return separator >= 0 ? value.slice(separator + 1) : value;
      });

    if (
      Number.isFinite(timestamp) &&
      Math.abs(Date.now() / 1000 - timestamp) <= MAX_SIGNATURE_AGE_SECONDS &&
      signatures.length > 0
    ) {
      const expected = createHmac("sha512", signingSecret)
        .update(`${timestamp}.${rawBody}`, "utf8")
        .digest("hex");

      if (
        signatures.some(
          (signature) =>
            /^[a-f0-9]{128}$/i.test(signature) &&
            safeHexEqual(expected, signature)
        )
      ) {
        return true;
      }
    }
  }

  // Legacy Paystack signature compatibility
  const legacyHeader = request.headers.get(
    "x-paystack-signature"
  );

  if (legacyHeader && apiSecret) {
    const expected = createHmac("sha512", apiSecret)
      .update(rawBody, "utf8")
      .digest("hex");

    if (safeHexEqual(expected, legacyHeader.trim())) {
      return true;
    }
  }

  return false;
}

type PaystackTransaction = {
  status?: string;
  reference?: string;
  amount?: number;
  fees?: number | null;
  channel?: string | null;
  currency?: string;
  metadata?: Record<string, unknown>;
};

export const Route = createFileRoute(
  "/api/paystack/webhook"
)({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Read raw body before parsing JSON
        const rawBody = await request.text();

        if (!verifyWebhookSignature(rawBody, request)) {
          return new Response(
            "Invalid Paystack signature",
            { status: 401 }
          );
        }

        let event: {
          event?: string;
          data?: {
            reference?: string;
            amount?: number;
            currency?: string;
          };
        };

        try {
          event = JSON.parse(rawBody);
        } catch {
          return new Response("Invalid JSON", {
            status: 400,
          });
        }

        // Ignore unrelated events
        if (event.event !== "charge.success") {
          return Response.json({ received: true });
        }

        const reference = event.data?.reference;

        if (!reference) return Response.json({ received: true });

        const paystackKey = process.env.UDC_PAYSTACK_2_API_KEY;
        if (!paystackKey) {
          console.error("[Paystack] Missing API secret");
          return new Response("Payment verification is not configured", { status: 500 });
        }

        // Promotion payments are activated from a signed, server-verified webhook
        // even if the campaign owner does not return from the Paystack checkout page.
        if (reference.startsWith("nx-promo-")) {
          try {
            const verifyResponse = await fetch(
              `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
              { headers: { Authorization: `Bearer ${paystackKey}` }, cache: "no-store" }
            );
            if (!verifyResponse.ok) return new Response("Could not verify transaction", { status: 502 });
            const verifyPayload = await verifyResponse.json() as { status?: boolean; data?: PaystackTransaction };
            const tx = verifyPayload.data;
            const metadata = tx?.metadata ?? {};
            const campaignId = metadata.campaign_id;
            const ownerId = metadata.owner_id;
            const actualMinor = Number(tx?.amount);
            if (
              verifyPayload.status !== true || tx?.status !== "success" ||
              tx.reference !== reference || tx.currency !== "KES" ||
              event.data?.currency !== "KES" || Number(event.data?.amount) !== actualMinor ||
              metadata.app !== "nexora" || metadata.kind !== "promotion_campaign" ||
              typeof campaignId !== "string" || typeof ownerId !== "string" ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignId) ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId) ||
              !Number.isSafeInteger(actualMinor) || actualMinor <= 0 ||
              Number(metadata.expected_amount_minor) !== actualMinor
            ) {
              console.error("[Paystack] Promotion transaction details did not match");
              return new Response("Promotion transaction details did not match", { status: 400 });
            }

            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const admin = supabaseAdmin as any;
            const { data: campaign, error: campaignError } = await admin
              .from("promotion_campaigns")
              .select("owner_id,total_budget_minor,payment_method,payment_reference,payment_status")
              .eq("id", campaignId).maybeSingle();
            if (campaignError) throw campaignError;
            if (!campaign || campaign.owner_id !== ownerId || campaign.payment_method !== "paystack" ||
              campaign.payment_reference !== reference || Number(campaign.total_budget_minor) !== actualMinor) {
              console.error("[Paystack] Promotion campaign does not match verified transaction");
              return new Response("Promotion campaign does not match transaction", { status: 400 });
            }

            const { data: activated, error: activationError } = await admin.rpc("activate_promotion_campaign", {
              p_campaign_id: campaignId,
              p_owner_id: ownerId,
              p_reference: reference,
              p_paid_amount_minor: actualMinor,
            });
            if (activationError) throw activationError;
            return Response.json({ received: true, activated: activated === true, needsRefundReview: activated !== true });
          } catch (error) {
            console.error("[Paystack] Promotion webhook processing failed", error);
            return new Response("Promotion webhook processing failed", { status: 500 });
          }
        }

        // Merchant store orders use the merchant fee policy; Paystack fees are
        // recorded separately and borne by the Nexora main account.
        if (reference.startsWith("nx-order-")) {
          try {
            const verifyResponse = await fetch(
              PAYSTACK_API + "/transaction/verify/" + encodeURIComponent(reference),
              { headers: { Authorization: "Bearer " + paystackKey }, cache: "no-store" }
            );
            if (!verifyResponse.ok) return new Response("Could not verify store order payment", { status: 502 });
            const verifyPayload = await verifyResponse.json() as { status?: boolean; data?: PaystackTransaction };
            const tx = verifyPayload.data;
            const metadata = tx?.metadata ?? {};
            const actualMinor = Number(tx?.amount);
            const feeMinor = Number(tx?.fees);
            const paystackFeeKes = Number.isSafeInteger(feeMinor) && feeMinor >= 0 ? feeMinor / 100 : null;
            const buyerId = metadata.buyer_id;
            const businessId = metadata.business_id;

            // Non-order merchant campaign payments retain their existing handler.
            if (metadata.app === "nexora" && metadata.kind === "boosted_campaign") {
              return Response.json({ received: true });
            }

            if (
              verifyPayload.status !== true || tx?.status !== "success" ||
              tx.reference !== reference || tx.currency !== "KES" ||
              event.data?.currency !== "KES" || Number(event.data?.amount) !== actualMinor ||
              metadata.app !== "nexora" || metadata.kind !== "store_order" ||
              typeof buyerId !== "string" || typeof businessId !== "string" ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(buyerId) ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId) ||
              !Number.isSafeInteger(actualMinor) || actualMinor <= 0
            ) {
              console.error("[Paystack] Store order transaction details did not match");
              return new Response("Store order transaction details did not match", { status: 400 });
            }

            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const admin = supabaseAdmin as any;
            const { data: result, error: processError } = await admin.rpc(
              "process_store_order_paystack_payment",
              {
                p_order_reference: reference,
                p_gateway_reference: tx.reference,
                p_verified_amount_kes: actualMinor / 100,
                p_paystack_fee_kes: paystackFeeKes,
                p_payment_channel: typeof tx.channel === "string" ? tx.channel : null,
                p_buyer_id: buyerId,
                p_business_id: businessId,
              }
            );
            if (processError) throw processError;
            if (!result?.success) throw new Error("Store order payment processor did not confirm success.");
            return Response.json({ received: true, processed: true, alreadyProcessed: Boolean(result.already_processed), needsRefundReview: Boolean(result.needs_refund_review) });
          } catch (error) {
            console.error("[Paystack] Store order webhook processing failed", error);
            return new Response("Store order payment processing failed", { status: 500 });
          }
        }

        // Creator monetization payments are verified and credited server-side.
        // The database processor is idempotent, so duplicate Paystack deliveries are safe.
        if (reference.startsWith("nx-cmon-")) {
          try {
            const verifyResponse = await fetch(
              `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
              { headers: { Authorization: `Bearer ${paystackKey}` }, cache: "no-store" }
            );
            if (!verifyResponse.ok) {
              return new Response("Could not verify creator payment", { status: 502 });
            }

            const verifyPayload = await verifyResponse.json() as {
              status?: boolean;
              data?: PaystackTransaction;
            };
            const tx = verifyPayload.data;
            const metadata = tx?.metadata ?? {};
            const actualKobo = Number(tx?.amount);
            const expectedKobo = Number(metadata.expected_amount_kobo);
            const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

            if (
              verifyPayload.status !== true ||
              tx?.status !== "success" ||
              tx.reference !== reference ||
              tx.currency !== "KES" ||
              event.data?.currency !== "KES" ||
              Number(event.data?.amount) !== actualKobo ||
              !Number.isSafeInteger(actualKobo) ||
              actualKobo <= 0 ||
              !Number.isSafeInteger(expectedKobo) ||
              expectedKobo !== actualKobo ||
              metadata.app !== "nexora" ||
              metadata.kind !== "creator_monetization" ||
              metadata.transaction_reference !== reference ||
              typeof metadata.payment_id !== "string" ||
              !uuidPattern.test(metadata.payment_id) ||
              typeof metadata.subscriber_id !== "string" ||
              !uuidPattern.test(metadata.subscriber_id) ||
              typeof metadata.creator_id !== "string" ||
              !uuidPattern.test(metadata.creator_id)
            ) {
              console.error("[Paystack] Creator monetization transaction details did not match");
              return new Response("Creator payment details did not match", { status: 400 });
            }

            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const admin = supabaseAdmin as any;
            const { data: payment, error: paymentError } = await admin
              .from("creator_monetization_payments")
              .select("id,subscriber_id,creator_id,amount_kes,gateway_reference,status")
              .eq("transaction_reference", reference)
              .maybeSingle();

            if (paymentError) throw paymentError;
            if (
              !payment ||
              payment.id !== metadata.payment_id ||
              payment.subscriber_id !== metadata.subscriber_id ||
              payment.creator_id !== metadata.creator_id ||
              payment.gateway_reference !== reference ||
              Math.round(Number(payment.amount_kes) * 100) !== actualKobo
            ) {
              console.error("[Paystack] Creator payment record did not match verified transaction");
              return new Response("Creator payment record did not match", { status: 400 });
            }

            const { data: result, error: processError } = await admin.rpc(
              "process_creator_monetization_payment_with_fees",
              {
                p_transaction_reference: reference,
                p_gateway_reference: tx.reference,
                p_verified_amount_kes: actualKobo / 100,
                p_paystack_fee_kes: Number.isSafeInteger(Number(tx.fees)) && Number(tx.fees) >= 0
                  ? Number(tx.fees) / 100
                  : null,
                p_payment_channel: typeof tx.channel === "string" ? tx.channel : null,
              }
            );

            if (processError) throw processError;
            if (!result?.success) {
              throw new Error("Creator payment processor did not confirm success.");
            }

            return Response.json({
              received: true,
              processed: true,
              alreadyProcessed: Boolean(result.already_processed),
            });
          } catch (error) {
            console.error("[Paystack] Creator monetization webhook processing failed", error);
            return new Response("Creator payment processing failed", { status: 500 });
          }
        }

        if (!reference.startsWith("nx-sub-")) return Response.json({ received: true });

        try {
          // Verify transaction directly with Paystack
          const verifyResponse = await fetch(
            `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
            {
              headers: {
                Authorization: `Bearer ${paystackKey}`,
              },
              cache: "no-store",
            }
          );

          if (!verifyResponse.ok) {
            return new Response(
              "Could not verify transaction",
              { status: 502 }
            );
          }

          const verifyPayload =
            await verifyResponse.json() as {
              status?: boolean;
              data?: PaystackTransaction;
            };

          const tx = verifyPayload.data;
          const metadata = tx?.metadata ?? {};

          const userId = metadata.user_id;
          const tier = metadata.tier;

          const expectedAmount = Number(
            metadata.expected_amount_kobo
          );

          const actualAmount = Number(tx?.amount);

          // Validate all transaction details
          if (
            verifyPayload.status !== true ||
            tx?.status !== "success" ||
            tx.reference !== reference ||
            tx.currency !== "KES" ||
            event.data?.currency !== "KES" ||
            Number(event.data?.amount) !== actualAmount ||
            metadata.app !== "nexora" ||
            metadata.kind !== "subscription" ||
            (tier !== "pro" && tier !== "studio") ||
            typeof userId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) ||
            !Number.isSafeInteger(actualAmount) ||
            actualAmount <= 0 ||
            !Number.isSafeInteger(expectedAmount) ||
            expectedAmount !== actualAmount
          ) {
            console.error(
              "[Paystack] Transaction details did not match"
            );

            return new Response(
              "Transaction details did not match",
              { status: 400 }
            );
          }

          // Server-only Supabase service-role client
          const { supabaseAdmin } = await import(
            "@/integrations/supabase/client.server"
          );

          // Atomically record payment and activate subscription
          const { data: result, error: rpcError } =
            await (supabaseAdmin as any).rpc(
              "process_subscription_payment",
              {
                p_user_id: userId,
                p_reference: reference,
                p_tier: tier,
                p_amount_kobo: actualAmount,
              }
            );

          if (rpcError) {
            console.error(
              "[Paystack] Subscription activation failed",
              rpcError
            );

            return new Response(
              "Could not activate subscription",
              { status: 500 }
            );
          }

          // Keep paid-plan authorization in app_metadata, which users cannot edit.
          // Read the subscription row after the idempotent RPC so duplicate webhook
          // deliveries can safely re-sync the current authoritative expiry.
          const admin = supabaseAdmin as any;
          const [
            { data: authResult, error: getUserError },
            { data: subscription, error: subscriptionError },
          ] = await Promise.all([
            admin.auth.admin.getUserById(userId),
            admin
              .from("subscriptions")
              .select("tier, status, current_period_end")
              .eq("user_id", userId)
              .maybeSingle(),
          ]);

          if (getUserError || !authResult?.user) {
            console.error("[Paystack] Could not load account", getUserError);
            return new Response("Subscription activated; account sync pending", {
              status: 500,
            });
          }

          if (
            subscriptionError ||
            !subscription ||
            subscription.status !== "active" ||
            subscription.tier !== tier ||
            !Number.isFinite(Date.parse(subscription.current_period_end)) ||
            Date.parse(subscription.current_period_end) <= Date.now()
          ) {
            console.error(
              "[Paystack] Subscription record is missing or not active",
              subscriptionError
            );
            return new Response("Subscription record could not be confirmed", {
              status: 500,
            });
          }

          const existingAppMetadata = authResult.user.app_metadata ?? {};
          const accountTier = tier === "studio" ? "studio_vip" : "creator_pro";

          const { error: metadataError } = await admin.auth.admin.updateUserById(
            userId,
            {
              app_metadata: {
                ...existingAppMetadata,
                account_tier: accountTier,
                subscription_tier: tier,
                plan: tier,
                subscription_expires_at: subscription.current_period_end,
              },
            }
          );

          if (metadataError) {
            console.error("[Paystack] Account app metadata sync failed", metadataError);
            return new Response("Subscription activated; account sync pending", {
              status: 500,
            });
          }

          return Response.json({
            received: true,
            activated: true,
            tier,
            result,
          });

        } catch (error) {
          console.error(
            "[Paystack] Webhook processing error",
            error
          );

          return new Response(
            "Webhook processing failed",
            { status: 500 }
          );
        }
      },
    },
  },
});
                    
