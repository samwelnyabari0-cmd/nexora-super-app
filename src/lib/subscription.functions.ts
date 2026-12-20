import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PAYSTACK_API = "https://api.paystack.co";

export const verifySubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reference: z.string().min(8).max(140) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const secret = process.env.UDC_PAYSTACK_2_API_KEY;
    if (!secret) return { paid: false, error: "Paystack is not configured." };

    try {
      const response = await fetch(
        `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(data.reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          cache: "no-store",
        },
      );
      if (!response.ok) {
        return { paid: false, error: "Paystack could not verify this payment yet." };
      }

      const payload = await response.json() as {
        status?: boolean;
        data?: {
          status?: string;
          reference?: string;
          amount?: number;
          currency?: string;
          metadata?: Record<string, unknown>;
        };
      };
      const transaction = payload.data;
      const metadata = transaction?.metadata ?? {};
      const tier = metadata.tier;
      const amount = Number(transaction?.amount);
      const expectedAmount = Number(metadata.expected_amount_kobo);

      if (
        payload.status !== true ||
        transaction?.status !== "success" ||
        transaction.reference !== data.reference ||
        transaction.currency !== "KES" ||
        metadata.app !== "nexora" ||
        metadata.kind !== "subscription" ||
        metadata.user_id !== context.userId ||
        (tier !== "pro" && tier !== "studio") ||
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(expectedAmount) ||
        expectedAmount !== amount
      ) {
        return {
          paid: false,
          error: "Payment details did not match this NEXORA account or plan.",
        };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const { data: processed, error: processError } = await admin.rpc(
        "process_subscription_payment",
        {
          p_user_id: context.userId,
          p_reference: data.reference,
          p_tier: tier,
          p_amount_kobo: amount,
        },
      );
      if (processError) throw new Error(processError.message);

      const [
        { data: authResult, error: authError },
        { data: subscription, error: subscriptionError },
      ] = await Promise.all([
        admin.auth.admin.getUserById(context.userId),
        admin.from("subscriptions")
          .select("tier,status,current_period_end")
          .eq("user_id", context.userId)
          .maybeSingle(),
      ]);

      if (authError || !authResult?.user) {
        throw new Error("Payment was verified, but account access could not be refreshed.");
      }
      if (
        subscriptionError ||
        !subscription ||
        subscription.status !== "active" ||
        subscription.tier !== tier ||
        !Number.isFinite(Date.parse(subscription.current_period_end)) ||
        Date.parse(subscription.current_period_end) <= Date.now()
      ) {
        throw new Error("Payment was verified, but the active subscription could not be confirmed.");
      }

      const previousMetadata = authResult.user.app_metadata ?? {};
      const { error: metadataError } = await admin.auth.admin.updateUserById(
        context.userId,
        {
          app_metadata: {
            ...previousMetadata,
            account_tier: tier === "studio" ? "studio_vip" : "creator_pro",
            subscription_tier: tier,
            plan: tier,
            subscription_expires_at: subscription.current_period_end,
          },
        },
      );
      if (metadataError) throw new Error(metadataError.message);

      return {
        paid: true,
        tier,
        expiresAt: subscription.current_period_end,
        alreadyProcessed: Boolean(processed?.already_processed),
      };
    } catch (error) {
      console.error("[Paystack] subscription return verification failed", error);
      return {
        paid: false,
        error: error instanceof Error
          ? error.message
          : "Could not confirm the subscription payment.",
      };
    }
  });
