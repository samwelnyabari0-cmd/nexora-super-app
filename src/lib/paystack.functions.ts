// Paystack calls stay server-side; the secret never reaches the browser.
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calculateMerchantCheckoutFee } from "@/lib/merchant-checkout-fees";
import { normalizeCreatorMembershipOffer } from "@/lib/creator-monetization-offer";

const PAYSTACK_URL = "https://api.paystack.co";

function gatewayHeaders() {
  const paystackKey = process.env["UDC_PAYSTACK_2_API_KEY"];
  if (!paystackKey) throw new Error("Paystack is not configured.");
  return {
    Authorization: `Bearer ${paystackKey}`,
    "Content-Type": "application/json",
  };
}

async function paystack(path: string, init?: RequestInit) {
  const res = await fetch(`${PAYSTACK_URL}${path}`, {
    ...init,
    headers: { ...gatewayHeaders(), ...init?.headers },
  });
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Paystack request failed (HTTP ${res.status}).`);
  }
  const b = body as { status?: boolean; message?: string; data?: unknown };
  if (!res.ok || b.status !== true) {
    throw new Error(b.message ?? `Paystack error (HTTP ${res.status}).`);
  }
  return b;
}

export type TopUpInit = { authorizationUrl: string; reference: string };

const SUBSCRIPTION_USD_CENTS: Record<"pro" | "studio", number> = {
  pro: 999,
  studio: 2499,
};

async function getUsdToKesRate(): Promise<number> {
  const response = await fetch(
    "https://open.er-api.com/v6/latest/USD"
  );

  if (!response.ok) {
    throw new Error("Could not retrieve USD/KES exchange rate.");
  }

  const payload = await response.json() as {
    result?: string;
    rates?: { KES?: number };
  };

  const rate = Number(payload.rates?.KES);

  if (payload.result !== "success" || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("USD/KES exchange rate unavailable.");
  }

  return rate;
}

export const initSubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ tier: z.enum(["pro", "studio"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const claims = context.claims as Record<string, unknown> | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    if (!email) return { error: "A verified email is required for subscriptions." };
    const origin = getRequestHeader("origin") ?? "https://nexora-super-app.lovable.app";
    const reference = `nx-sub-${data.tier}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const exchangeRate = await getUsdToKesRate();
      const amountKobo = Math.round(
        (SUBSCRIPTION_USD_CENTS[data.tier] / 100) * exchangeRate * 100
      );

      const body = await paystack("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email,
          amount: amountKobo,
          currency: "KES",
          reference,
          bearer: "account",
          callback_url: `${origin}/subscriptions?paystack=return`,
          metadata: {
            user_id: context.userId,
            tier: data.tier,
            app: "nexora",
            kind: "subscription",
            amount_usd_cents: SUBSCRIPTION_USD_CENTS[data.tier],
            usd_to_kes_rate: exchangeRate,
            expected_amount_kobo: amountKobo,
          },
        }),
      });
      const d = body.data as { authorization_url?: string; reference?: string };
      if (!d?.authorization_url) throw new Error("Paystack did not return a payment link.");
      return { authorizationUrl: d.authorization_url, reference: d.reference ?? reference };
    } catch (error) {
      console.error("[Paystack] subscription initialize failed", error);
      return { error: error instanceof Error ? error.message : "Could not start the subscription payment." };
    }
  });

export const initTopUp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ amount: z.number().min(10).max(1_000_000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const claims = context.claims as Record<string, unknown> | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    if (!email) {
      return { error: "Sign in with Google first — Paystack needs an email account to charge." };
    }
    const origin = getRequestHeader("origin") ?? "https://nexora-super-app.lovable.app";
    const reference = `nx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const body = await paystack("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email,
          amount: Math.round(data.amount * 100),
          currency: "KES",
          reference,
          bearer: "account",
          callback_url: `${origin}/wallet?paystack=return`,
          metadata: { user_id: context.userId, app: "nexora" },
        }),
      });
      const d = body.data as { authorization_url?: string; reference?: string };
      if (!d?.authorization_url) throw new Error("Paystack did not return a payment link.");
      return { authorizationUrl: d.authorization_url, reference: d.reference ?? reference };
    } catch (e) {
      console.error("[Paystack] initialize failed", e);
      return { error: e instanceof Error ? e.message : "Could not start the payment." };
    }
  });

export type MerchantPaymentKind = "store_order" | "boosted_campaign";

export const onboardMerchantAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    businessName: z.string().trim().min(2).max(255),
    settlementBank: z.string().trim().min(2).max(30),
    accountNumber: z.string().trim().min(4).max(50),
    platformFeePercentage: z.number().min(5).max(7).default(6),
  }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const existing = await context.supabase.from("merchant_accounts").select("id").eq("business_id", context.userId).maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      const payload = await paystack("/subaccount", { method: "POST", body: JSON.stringify({ business_name: data.businessName, settlement_bank: data.settlementBank, account_number: data.accountNumber, percentage_charge: data.platformFeePercentage }) });
      const subaccountCode = (payload.data as { subaccount_code?: string } | undefined)?.subaccount_code;
      if (!subaccountCode) throw new Error("Paystack did not return a subaccount code.");
      const mutation = existing.data
        ? context.supabase.from("merchant_accounts").update({ business_name: data.businessName, paystack_subaccount_code: subaccountCode, platform_fee_percentage: data.platformFeePercentage, is_verified: true }).eq("business_id", context.userId)
        : context.supabase.from("merchant_accounts").insert({ business_id: context.userId, business_name: data.businessName, paystack_subaccount_code: subaccountCode, platform_fee_percentage: data.platformFeePercentage, is_verified: true });
      const { error } = await mutation;
      if (error) throw new Error(error.message);
      return { success: true, subaccountCode };
    } catch (error) {
      console.error("[Paystack] merchant onboarding failed", error);
      return { success: false, error: error instanceof Error ? error.message : "Could not connect merchant payouts." };
    }
  });

export const createStoreOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    businessId: z.string().uuid(),
    items: z.array(z.object({
      productId: z.string().uuid(),
      quantity: z.number().int().min(1).max(99),
      variant: z.string().trim().max(120).optional(),
    })).min(1).max(20),
  }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { data: order, error } = await (context.supabase as any).rpc("create_store_order", {
        p_business_id: data.businessId,
        p_items: data.items.map((item) => ({
          product_id: item.productId,
          quantity: item.quantity,
          variant: item.variant ?? null,
        })),
      });
      if (error) throw new Error(error.message);
      if (!order?.order_reference || !Number.isFinite(Number(order.total_amount_kes))) {
        throw new Error("Nexora could not confirm the order total.");
      }
      return {
        success: true,
        orderReference: order.order_reference as string,
        totalAmountKes: Number(order.total_amount_kes),
        reservationExpiresAt: order.reservation_expires_at as string,
      };
    } catch (error) {
      console.error("[Store] order creation failed", error);
      return { success: false, error: error instanceof Error ? error.message : "Could not create your order." };
    }
  });

export const initializeStoreCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    businessId: z.string().uuid(),
    orderReference: z.string().regex(/^nx-order-[a-z0-9-]+$/),
    amount: z.number().min(10).max(10_000_000).optional(),
    customerEmail: z.string().email().optional(),
    kind: z.enum(["store_order", "boosted_campaign"]).default("store_order"),
  }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      let order: any = null;
      const claims = context.claims as Record<string, unknown> | undefined;
      const authenticatedEmail = typeof claims?.email === "string" ? claims.email : null;
      const checkoutEmail = data.kind === "store_order" ? authenticatedEmail : data.customerEmail;
      if (!checkoutEmail) return { success: false, error: "A verified account email is required for Paystack checkout." };

      if (data.kind === "store_order") {
        const { data: savedOrder, error: orderError } = await admin
          .from("store_orders")
          .select("id,buyer_id,business_id,total_amount,payment_status,gateway_reference")
          .eq("order_reference", data.orderReference)
          .maybeSingle();
        if (orderError) throw new Error(orderError.message);
        if (!savedOrder || savedOrder.buyer_id !== context.userId || savedOrder.business_id !== data.businessId) {
          return { success: false, error: "The store order could not be verified for this buyer and merchant." };
        }
        if (savedOrder.payment_status !== "pending") {
          return { success: false, error: "This store order is not awaiting payment." };
        }
        if (savedOrder.gateway_reference && savedOrder.gateway_reference !== data.orderReference) {
          return { success: false, error: "This store order already has a different payment reference." };
        }
        order = savedOrder;
      }

      const { data: merchant, error } = await admin
        .from("merchant_accounts")
        .select("paystack_subaccount_code, platform_fee_percentage, is_verified")
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!merchant?.is_verified || !merchant.paystack_subaccount_code) {
        return { success: false, error: "This business has not completed merchant onboarding." };
      }

      // Merchant platform revenue is separate from creator commissions.
      // Paystack processing fees are borne by the Nexora main account.
      if (!order && (!Number.isFinite(data.amount) || Number(data.amount) < 10)) return { success: false, error: "A valid campaign amount is required." };
      const grossAmount = order ? Number(order.total_amount) : Number(data.amount);
      const fee = calculateMerchantCheckoutFee(grossAmount, Number(merchant.platform_fee_percentage ?? 6));

      if (order) {
        const { data: reservedOrder, error: reserveError } = await admin
          .from("store_orders")
          .update({
            gateway_reference: data.orderReference,
            platform_fee_percent: fee.platformFeePercentage,
            nexora_commission: fee.platformFeeKobo / 100,
            merchant_earnings: fee.merchantNetKobo / 100,
          })
          .eq("id", order.id)
          .eq("payment_status", "pending")
          .select("id")
          .maybeSingle();
        if (reserveError) throw new Error(reserveError.message);
        if (!reservedOrder) throw new Error("This order has already entered payment processing.");
      }

      const payload = await paystack("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: checkoutEmail,
          amount: fee.totalKobo,
          currency: "KES",
          reference: data.orderReference,
          subaccount: merchant.paystack_subaccount_code,
          transaction_charge: fee.platformFeeKobo,
          bearer: "account",
          metadata: {
            app: "nexora",
            buyer_id: context.userId,
            business_id: data.businessId,
            kind: data.kind,
            fee_policy: "merchant_storefront",
            merchant_platform_fee_percentage: fee.platformFeePercentage,
          },
        }),
      });
      const authorizationUrl = (payload.data as { authorization_url?: string } | undefined)?.authorization_url;
      if (!authorizationUrl) throw new Error("Paystack did not return a checkout URL.");
      return { success: true, authorizationUrl };
    } catch (error) {
      console.error("[Paystack] store checkout failed", error);
      return { success: false, error: error instanceof Error ? error.message : "Could not start store checkout." };
    }
  });

export type CreatorPaymentKind = "tip" | "subscription" | "paywall" | "gift";

export const initCreatorPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    amount: z.number().min(10).max(1_000_000),
    creatorId: z.string().uuid(),
    kind: z.enum(["tip", "subscription", "paywall", "gift"]),
    tier: z.enum(["Starter", "Catalyst", "Pro", "VIP"]).default("Starter"),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const claims = context.claims as Record<string, unknown> | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    if (!email) return { error: "A verified email is required for payments." };
    const origin = getRequestHeader("origin") ?? "https://nexora-super-app.lovable.app";
    const reference = `nx-${data.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const body = await paystack("/transaction/initialize", { method: "POST", body: JSON.stringify({
        email, amount: Math.round(data.amount * 100), currency: "KES", reference,
        bearer: "account",
        callback_url: `${origin}/profile?payment=return`,
        metadata: { user_id: context.userId, creator_id: data.creatorId, kind: data.kind, tier: data.tier, app: "nexora" },
      }) });
      const d = body.data as { authorization_url?: string; reference?: string };
      if (!d?.authorization_url) throw new Error("Paystack did not return a payment link.");
      return { authorizationUrl: d.authorization_url, reference: d.reference ?? reference };
    } catch (e) {
      console.error("[Paystack] creator payment initialize failed", e);
      return { error: e instanceof Error ? e.message : "Could not start payment." };
    }
  });

export const verifyCreatorPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ reference: z.string().min(3).max(140) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const body = await paystack(`/transaction/verify/${encodeURIComponent(data.reference)}`);
      const tx = body.data as { status?: string; amount?: number; currency?: string; metadata?: Record<string, unknown> } | undefined;
      if (tx?.status !== "success") return { paid: false, error: `Payment status: ${tx?.status ?? "unknown"}.` };
      const meta = tx.metadata ?? {};
      if (meta.user_id !== context.userId || typeof meta.creator_id !== "string") return { paid: false, error: "Payment account verification failed." };
      if (tx.currency !== "KES") return { paid: false, error: "Unexpected payment currency." };
      const rpc = (context.supabase as any).rpc.bind(context.supabase);
      const { data: credit, error } = await rpc("process_creator_credit", {
        p_reference: data.reference, p_sender: context.userId, p_creator: meta.creator_id,
        p_gross: Number(tx.amount ?? 0) / 100, p_tier: meta.tier ?? "Starter",
        p_channel: "Paystack", p_transaction_type: meta.kind ?? "tip",
      });
      if (error) throw new Error(error.message);
      return { paid: true, credit };
    } catch (e) {
      console.error("[Paystack] creator payment verification failed", e);
      return { paid: false, error: e instanceof Error ? e.message : "Payment verification failed." };
    }
  });

export type TopUpVerify =
  | { paid: true; amount: number; recorded: boolean; message?: string }
  | { paid: false; paystackStatus?: string; error?: string };

export const verifyTopUp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reference: z.string().min(3).max(140) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const body = await paystack(`/transaction/verify/${encodeURIComponent(data.reference)}`);
      const tx = body.data as
        | { reference?: string; status?: string; amount?: number; currency?: string; metadata?: Record<string, unknown> }
        | undefined;
      if (tx?.status !== "success") {
        return { paid: false, paystackStatus: String(tx?.status ?? "unknown") } satisfies TopUpVerify;
      }
      if (tx.reference !== data.reference || tx.metadata?.user_id !== context.userId) {
        return { paid: false, error: "Payment reference or account verification failed." } satisfies TopUpVerify;
      }
      if (tx.currency !== "KES") {
        return { paid: false, error: `Unexpected payment currency: ${tx.currency}.` } satisfies TopUpVerify;
      }

      const amountKobo = Number(tx.amount);
      if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
        return { paid: false, error: "Paystack returned an invalid payment amount." } satisfies TopUpVerify;
      }
      const amount = amountKobo / 100;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      // The unique gateway reference makes retries safe without allowing users
      // to create their own wallet credits through the public Data API.
      const { data: existing, error: lookupError } = await admin
        .from("wallet_txns")
        .select("id, user_id, amount")
        .eq("gateway_reference", data.reference)
        .maybeSingle();

      if (lookupError) throw new Error(lookupError.message);
      if (existing) {
        if (existing.user_id !== context.userId || Number(existing.amount) !== amount) {
          return { paid: false, error: "This payment reference is already linked to a different ledger entry." } satisfies TopUpVerify;
        }
        return { paid: true, amount, recorded: false, message: "This payment was already recorded." } satisfies TopUpVerify;
      }

      const { error: insertError } = await admin.from("wallet_txns").insert({
        user_id: context.userId,
        amount,
        kind: "in",
        label: `Paystack top-up · ${data.reference}`,
        note: "Verified mobile-money/card payment via Paystack",
        gateway_reference: data.reference,
        currency: "KES",
        payment_channel: "Paystack",
        status: "completed",
        verified_at: new Date().toISOString(),
      });

      if (insertError) {
        console.error("[Paystack] verified top-up ledger insert failed", insertError);
        return {
          paid: true,
          amount,
          recorded: false,
          message: "Paystack verified the payment, but Nexora could not save it to the wallet ledger. Contact support with your reference.",
        } satisfies TopUpVerify;
      }

      return { paid: true, amount, recorded: true } satisfies TopUpVerify;
    } catch (e) {
      console.error("[Paystack] verify failed", e);
      return { paid: false, error: e instanceof Error ? e.message : "Verification failed." } satisfies TopUpVerify;
    }
  });


// New creator monetization flow: subscriptions priced in USD and charged in KES,
// plus one-time KES tips. All privileged database work stays server-side.
async function getAuditedUsdToKesRate(): Promise<{
  rate: number;
  source: string;
  timestamp: string;
}> {
  const response = await fetch("https://open.er-api.com/v6/latest/USD");
  if (!response.ok) throw new Error("Could not retrieve the USD/KES exchange rate.");

  const payload = await response.json() as {
    result?: string;
    rates?: { KES?: number };
    time_last_update_unix?: number;
  };
  const rate = Number(payload.rates?.KES);
  const unix = Number(payload.time_last_update_unix);

  if (
    payload.result !== "success" ||
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isFinite(unix) ||
    unix <= 0
  ) {
    throw new Error("A valid USD/KES exchange rate is unavailable.");
  }

  const timestamp = new Date(unix * 1000);
  if (Date.now() - timestamp.getTime() > 48 * 60 * 60 * 1000) {
    throw new Error("The USD/KES exchange rate is too old. Please try again later.");
  }

  return {
    rate,
    source: "open.er-api.com",
    timestamp: timestamp.toISOString(),
  };
}

export const initCreatorMonetizationPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({
      creatorId: z.string().uuid(),
      kind: z.enum(["subscription", "tip"]),
      tipAmountKes: z.number().min(10).max(1_000_000).optional(),
    }).superRefine((value, ctx) => {
      if (value.kind === "tip" && value.tipAmountKes === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter a tip amount.",
          path: ["tipAmountKes"],
        });
      }
      if (value.kind === "subscription" && value.tipAmountKes !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Subscription amount is set by the creator.",
          path: ["tipAmountKes"],
        });
      }
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const claims = context.claims as Record<string, unknown> | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    if (!email) return { error: "A verified email is required for payments." };
    if (data.creatorId === context.userId) {
      return { error: "You cannot pay yourself." };
    }

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const [{ data: application, error: applicationError }, { data: verifiedKyc, error: kycError }] =
        await Promise.all([
          admin.from("creator_monetization_applications")
            .select("status")
            .eq("creator_id", data.creatorId)
            .maybeSingle(),
          admin.from("kyc_verifications")
            .select("id,status,age_assurance_status")
            .eq("user_id", data.creatorId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

      if (applicationError) throw new Error(applicationError.message);
      if (kycError) throw new Error(kycError.message);
      if (application?.status !== "approved" || verifiedKyc?.status !== "verified" || verifiedKyc?.age_assurance_status !== "verified_18_plus") {
        return { error: "This creator is not yet eligible to receive payments." };
      }

      let amountKes: number;
      let amountUsd: number | null = null;
      let exchangeRate: number | null = null;
      let fxSource: string | null = null;
      let fxTimestamp: string | null = null;
      let tierName: string | null = null;

      if (data.kind === "subscription") {
        const { data: settings, error: settingsError } = await admin
          .from("creator_monetization_settings")
          .select("tier_name, monthly_price_usd, is_enabled")
          .eq("creator_id", data.creatorId)
          .maybeSingle();

        if (settingsError) throw new Error(settingsError.message);
        const normalizedOffer = settings
          ? normalizeCreatorMembershipOffer(String(settings.tier_name), Number(settings.monthly_price_usd))
          : null;
        if (!settings?.is_enabled || !normalizedOffer) {
          return { error: "This creator has not enabled an eligible monthly membership." };
        }

        const fx = await getAuditedUsdToKesRate();
        amountUsd = normalizedOffer.monthlyPriceUsd;
        exchangeRate = fx.rate;
        fxSource = fx.source;
        fxTimestamp = fx.timestamp;
        tierName = normalizedOffer.tierName;
        amountKes = Math.round(amountUsd * exchangeRate * 100) / 100;
      } else {
        amountKes = Number(data.tipAmountKes);
      }

      const amountKobo = Math.round(amountKes * 100);
      if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
        throw new Error("The payment amount is invalid.");
      }
      amountKes = amountKobo / 100;

      const reference = `nx-cmon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const { data: payment, error: insertError } = await admin
        .from("creator_monetization_payments")
        .insert({
          transaction_reference: reference,
          subscriber_id: context.userId,
          creator_id: data.creatorId,
          payment_type: data.kind,
          amount_usd: amountUsd,
          amount_kes: amountKes,
          exchange_rate: exchangeRate,
          fx_source: fxSource,
          fx_timestamp: fxTimestamp,
          status: "pending",
          tier_name: tierName,
        })
        .select("id")
        .single();

      if (insertError || !payment) {
        throw new Error(insertError?.message ?? "Could not create the payment record.");
      }

      try {
        const origin = getRequestHeader("origin") ?? "https://nexora-super-app.lovable.app";
        const body = await paystack("/transaction/initialize", {
          method: "POST",
          body: JSON.stringify({
            email,
            amount: amountKobo,
            currency: "KES",
            reference,
            bearer: "account",
            callback_url: `${origin}/profile?payment=return`,
            metadata: {
              app: "nexora",
              kind: "creator_monetization",
              payment_type: data.kind,
              payment_id: payment.id,
              transaction_reference: reference,
              subscriber_id: context.userId,
              creator_id: data.creatorId,
              tier_name: tierName,
              expected_amount_kobo: amountKobo,
            },
          }),
        });

        const gateway = body.data as { authorization_url?: string; reference?: string };
        if (!gateway?.authorization_url || gateway.reference !== reference) {
          throw new Error("Paystack did not return the expected payment reference.");
        }

        const { error: updateError } = await admin
          .from("creator_monetization_payments")
          .update({ gateway_reference: gateway.reference })
          .eq("id", payment.id)
          .eq("status", "pending");

        if (updateError) throw new Error(updateError.message);
        return {
          authorizationUrl: gateway.authorization_url,
          reference,
          amountKes,
          paymentType: data.kind,
        };
      } catch (gatewayError) {
        await admin.from("creator_monetization_payments")
          .update({ status: "failed" })
          .eq("id", payment.id)
          .eq("status", "pending");
        throw gatewayError;
      }
    } catch (error) {
      console.error("[Paystack] creator monetization initialize failed", error);
      return {
        error: error instanceof Error ? error.message : "Could not start creator payment.",
      };
    }
  });

export const verifyCreatorMonetizationPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reference: z.string().min(3).max(140) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const { data: payment, error: paymentError } = await admin
        .from("creator_monetization_payments")
        .select("*")
        .eq("transaction_reference", data.reference)
        .maybeSingle();

      if (paymentError) throw new Error(paymentError.message);
      if (!payment || payment.subscriber_id !== context.userId) {
        return { paid: false, error: "Payment not found for this account." };
      }
      if (payment.status === "completed") return { paid: true, alreadyProcessed: true };
      if (payment.status !== "pending" || payment.gateway_reference !== data.reference) {
        return { paid: false, error: "This payment is not awaiting verification." };
      }

      const body = await paystack(
        `/transaction/verify/${encodeURIComponent(data.reference)}`,
      );
      const tx = body.data as {
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        metadata?: Record<string, unknown>;
      } | undefined;

      if (tx?.status !== "success") {
        return { paid: false, error: `Payment status: ${tx?.status ?? "unknown"}.` };
      }

      const metadata = tx.metadata ?? {};
      const verifiedKobo = Number(tx.amount);
      const expectedKobo = Math.round(Number(payment.amount_kes) * 100);

      if (
        tx.reference !== payment.gateway_reference ||
        tx.currency !== "KES" ||
        !Number.isSafeInteger(verifiedKobo) ||
        verifiedKobo !== expectedKobo ||
        metadata.app !== "nexora" ||
        metadata.kind !== "creator_monetization" ||
        metadata.payment_id !== payment.id ||
        metadata.transaction_reference !== payment.transaction_reference ||
        metadata.subscriber_id !== context.userId ||
        metadata.creator_id !== payment.creator_id
      ) {
        return { paid: false, error: "Payment verification details did not match." };
      }

      const verifiedFeeKobo = Number((tx as { fees?: number | null }).fees);
      const paystackFeeKes = Number.isSafeInteger(verifiedFeeKobo) && verifiedFeeKobo >= 0
        ? verifiedFeeKobo / 100
        : null;
      const { data: result, error: processError } = await admin.rpc(
        "process_creator_monetization_payment_with_fees",
        {
          p_transaction_reference: payment.transaction_reference,
          p_gateway_reference: tx.reference,
          p_verified_amount_kes: verifiedKobo / 100,
          p_paystack_fee_kes: paystackFeeKes,
          p_payment_channel: typeof (tx as { channel?: unknown }).channel === "string"
            ? (tx as { channel: string }).channel
            : null,
        },
      );

      if (processError) throw new Error(processError.message);
      if (!result?.success) throw new Error("The payment could not be processed.");
      return {
        paid: true,
        alreadyProcessed: Boolean(result.already_processed),
        creatorAmountKes: result.creator_amount_kes ?? null,
      };
    } catch (error) {
      console.error("[Paystack] creator monetization verification failed", error);
      return {
        paid: false,
        error: error instanceof Error ? error.message : "Payment verification failed.",
      };
    }
  });


export type BoostCheckoutInput = {
  postId: string;
  dailyBudget: number;
  durationDays: number;
  goal: "views" | "profile" | "messages" | "pin";
  targeting: Record<string, unknown>;
};

export const launchWalletBoost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    postId: z.string().uuid(),
    dailyBudget: z.number().min(100).max(5000),
    durationDays: z.number().int().min(1).max(30),
    goal: z.enum(["views", "profile", "messages", "pin"]),
    targeting: z.record(z.string(), z.unknown()).default({}),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: campaignId, error } = await (context.supabase as any).rpc("create_wallet_boost_campaign", {
      p_post_id: data.postId, p_daily_budget: data.dailyBudget,
      p_duration_days: data.durationDays, p_goal: data.goal, p_targeting: data.targeting,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, campaignId };
  });

export const initBoostPaystackCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    postId: z.string().uuid(),
    dailyBudget: z.number().min(100).max(5000),
    durationDays: z.number().int().min(1).max(30),
    goal: z.enum(["views", "profile", "messages", "pin"]),
    targeting: z.record(z.string(), z.unknown()).default({}),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const email = (context.claims as Record<string, unknown> | undefined)?.email;
    if (typeof email !== "string" || !email.includes("@")) return { success: false, error: "A valid account email is required for Paystack checkout." };
    const { data: campaignId, error } = await (context.supabase as any).rpc("create_pending_paystack_boost_campaign", {
      p_post_id: data.postId, p_daily_budget: data.dailyBudget,
      p_duration_days: data.durationDays, p_goal: data.goal, p_targeting: data.targeting,
    });
    if (error || !campaignId) return { success: false, error: error?.message ?? "Could not prepare the campaign." };
    const amount = data.dailyBudget * data.durationDays;
    try {
      const origin = getRequestHeader("origin") ?? "https://samwelnyabari0-cmd-nexora-super-app.vercel.app";
      const reference = `nx-boost-${String(campaignId).replaceAll("-", "").slice(0, 20)}-${Date.now().toString(36)}`;
      const result = await paystack("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email, amount: Math.round(amount * 100), currency: "KES", reference,
          bearer: "account",
          callback_url: `${origin}/promote-content?boost=return&campaign_id=${campaignId}`,
          metadata: { user_id: context.userId, campaign_id: campaignId, kind: "boosted_campaign", app: "nexora", expected_amount_kes: amount },
        }),
      });
      const authorizationUrl = (result.data as { authorization_url?: string } | undefined)?.authorization_url;
      if (!authorizationUrl) throw new Error("Paystack did not return a checkout URL.");
      return { success: true, campaignId, reference, authorizationUrl, amount };
    } catch (error) {
      console.error("[Paystack] boost checkout initialization failed", error);
      return { success: false, campaignId, error: error instanceof Error ? error.message : "Could not start boost checkout." };
    }
  });

export const verifyBoostPaystackPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    campaignId: z.string().uuid(),
    reference: z.string().min(3).max(140),
  }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const result = await paystack(`/transaction/verify/${encodeURIComponent(data.reference)}`);
      const tx = result.data as { reference?: string; status?: string; amount?: number; currency?: string; metadata?: Record<string, unknown> } | undefined;
      if (tx?.status !== "success") return { paid: false, error: `Payment not completed (${tx?.status ?? "unknown"}).` };
      const meta = tx.metadata ?? {};
      if (tx.reference !== data.reference || meta.user_id !== context.userId || meta.campaign_id !== data.campaignId || meta.kind !== "boosted_campaign" || tx.currency !== "KES") {
        return { paid: false, error: "Paystack payment does not match this campaign or account." };
      }
      const amountKobo = Number(tx.amount);
      if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return { paid: false, error: "Paystack returned an invalid payment amount." };
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: activated, error } = await (supabaseAdmin as any).rpc("activate_paystack_boost_campaign", {
        p_campaign_id: data.campaignId, p_owner_id: context.userId,
        p_reference: data.reference, p_paid_amount: amountKobo / 100,
      });
      if (error) throw new Error(error.message);
      return { paid: activated === true, campaignId: data.campaignId };
    } catch (error) {
      console.error("[Paystack] boost verification failed", error);
      return { paid: false, error: error instanceof Error ? error.message : "Could not verify boost payment." };
    }
  });


export const getCreatorMonetizationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({}).parse(input))
  .handler(async ({ context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const [profileResult, applicationResult, settingsResult, kycResult, membersResult] = await Promise.all([
        admin.from("profiles").select("account_type").eq("id", context.userId).maybeSingle(),
        admin.from("creator_monetization_applications")
          .select("status,submitted_at,review_note")
          .eq("creator_id", context.userId)
          .maybeSingle(),
        admin.from("creator_monetization_settings")
          .select("tier_name,monthly_price_usd,is_enabled")
          .eq("creator_id", context.userId)
          .maybeSingle(),
        admin.from("kyc_verifications")
          .select("id,status,age_assurance_status")
          .eq("user_id", context.userId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin.from("creator_subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", context.userId)
          .eq("status", "active")
          .gt("current_period_end", new Date().toISOString()),
      ]);

      const firstError = [
        profileResult.error,
        applicationResult.error,
        settingsResult.error,
        kycResult.error,
        membersResult.error,
      ].find(Boolean);
      if (firstError) throw new Error(firstError.message);

      const settings = settingsResult.data;
      return {
        success: true as const,
        isCreator: profileResult.data?.account_type === "creator",
        kycVerified: kycResult.data?.status === "verified" && kycResult.data?.age_assurance_status === "verified_18_plus",
        applicationStatus: applicationResult.data?.status ?? null,
        submittedAt: applicationResult.data?.submitted_at ?? null,
        reviewNote: applicationResult.data?.review_note ?? null,
        settings: settings ? {
          tierName: String(settings.tier_name),
          monthlyPriceUsd: Number(settings.monthly_price_usd),
          isEnabled: Boolean(settings.is_enabled),
        } : null,
        activeMembers: Number(membersResult.count ?? 0),
      };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Could not load creator monetization settings.",
      };
    }
  });

export const submitCreatorMonetizationApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({}).parse(input))
  .handler(async ({ context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const [{ data: profile, error: profileError }, { data: verifiedKyc, error: kycError }] = await Promise.all([
        admin.from("profiles").select("account_type").eq("id", context.userId).maybeSingle(),
        admin.from("kyc_verifications")
          .select("id,status,age_assurance_status")
          .eq("user_id", context.userId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (profileError) throw new Error(profileError.message);
      if (kycError) throw new Error(kycError.message);
      if (profile?.account_type !== "creator") {
        return { success: false as const, error: "Creator monetization is available to creator accounts." };
      }
      if (verifiedKyc?.status !== "verified" || verifiedKyc?.age_assurance_status !== "verified_18_plus") {
        return { success: false as const, error: "Complete verified KYC and 18+ age assurance before applying." };
      }

      const { data: existing, error: existingError } = await admin
        .from("creator_monetization_applications")
        .select("id,status")
        .eq("creator_id", context.userId)
        .maybeSingle();
      if (existingError) throw new Error(existingError.message);

      if (existing?.status === "pending" || existing?.status === "approved" || existing?.status === "suspended") {
        return { success: true as const, status: existing.status };
      }

      if (existing?.status === "rejected") {
        const { error } = await admin.from("creator_monetization_applications")
          .update({
            status: "pending",
            submitted_at: new Date().toISOString(),
            reviewed_by: null,
            reviewed_at: null,
            review_note: null,
            age_confirmed_18_plus: false,
            age_confirmed_by: null,
            age_confirmed_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
        if (error) throw new Error(error.message);
        return { success: true as const, status: "pending" };
      }

      const { error: insertError } = await admin.from("creator_monetization_applications").insert({
        creator_id: context.userId,
        status: "pending",
      });
      if (insertError) throw new Error(insertError.message);
      return { success: true as const, status: "pending" };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Could not submit the creator monetization application.",
      };
    }
  });

export const saveCreatorMonetizationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    tierName: z.string().max(80),
    monthlyPriceUsd: z.number(),
    isEnabled: z.boolean(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const offer = normalizeCreatorMembershipOffer(data.tierName, data.monthlyPriceUsd);
    if (!offer) {
      return {
        success: false as const,
        error: "Enter a membership name and a monthly price between $2.99 and $49.99.",
      };
    }

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const [{ data: profile, error: profileError }, { data: application, error: applicationError }, { data: verifiedKyc, error: kycError }] =
        await Promise.all([
          admin.from("profiles").select("account_type").eq("id", context.userId).maybeSingle(),
          admin.from("creator_monetization_applications").select("status").eq("creator_id", context.userId).maybeSingle(),
          admin.from("kyc_verifications")
            .select("id,status,age_assurance_status")
            .eq("user_id", context.userId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
      if (profileError) throw new Error(profileError.message);
      if (applicationError) throw new Error(applicationError.message);
      if (kycError) throw new Error(kycError.message);
      if (profile?.account_type !== "creator") {
        return { success: false as const, error: "Creator monetization is available to creator accounts." };
      }
      if (application?.status !== "approved") {
        return { success: false as const, error: "Your creator monetization application must be approved first." };
      }
      if (data.isEnabled && (verifiedKyc?.status !== "verified" || verifiedKyc?.age_assurance_status !== "verified_18_plus")) {
        return { success: false as const, error: "Verified KYC and 18+ age assurance are required to enable memberships." };
      }

      const { data: settings, error: saveError } = await admin
        .from("creator_monetization_settings")
        .upsert({
          creator_id: context.userId,
          tier_name: offer.tierName,
          monthly_price_usd: offer.monthlyPriceUsd,
          is_enabled: data.isEnabled,
          updated_at: new Date().toISOString(),
        }, { onConflict: "creator_id" })
        .select("tier_name,monthly_price_usd,is_enabled")
        .single();
      if (saveError) throw new Error(saveError.message);

      return {
        success: true as const,
        settings: {
          tierName: String(settings.tier_name),
          monthlyPriceUsd: Number(settings.monthly_price_usd),
          isEnabled: Boolean(settings.is_enabled),
        },
      };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Could not save creator monetization settings.",
      };
    }
  });

export const getCreatorMonetizationPublicOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ creatorId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const [profileResult, applicationResult, kycResult, settingsResult] = await Promise.all([
        admin.from("profiles").select("account_type").eq("id", data.creatorId).maybeSingle(),
        admin.from("creator_monetization_applications").select("status").eq("creator_id", data.creatorId).maybeSingle(),
        admin.from("kyc_verifications")
          .select("id,status,age_assurance_status")
          .eq("user_id", data.creatorId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin.from("creator_monetization_settings")
          .select("tier_name,monthly_price_usd,is_enabled")
          .eq("creator_id", data.creatorId)
          .maybeSingle(),
      ]);
      const firstError = [
        profileResult.error,
        applicationResult.error,
        kycResult.error,
        settingsResult.error,
      ].find(Boolean);
      if (firstError) throw new Error(firstError.message);

      const settings = settingsResult.data;
      const enabled = profileResult.data?.account_type === "creator"
        && applicationResult.data?.status === "approved"
        && kycResult.data?.status === "verified" && kycResult.data?.age_assurance_status === "verified_18_plus"
        && Boolean(settings?.is_enabled)
        && Number(settings?.monthly_price_usd) >= 2.99
        && Number(settings?.monthly_price_usd) <= 49.99;
      return {
        success: true as const,
        offer: enabled && settings ? {
          tierName: String(settings.tier_name),
          monthlyPriceUsd: Number(settings.monthly_price_usd),
        } : null,
      };
    } catch {
      return { success: false as const, offer: null };
    }
  });


export const listCreatorMonetizationApplicationsForAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({}).parse(input))
  .handler(async ({ context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any).rpc(
        "admin_list_creator_monetization_applications",
        { p_admin_user_id: context.userId },
      );
      if (error) throw new Error(error.message);
      return { success: true as const, applications: data ?? [] };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Administrator access required.",
        applications: [],
      };
    }
  });

export const reviewCreatorMonetizationApplicationForAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    applicationId: z.string().uuid(),
    decision: z.enum(["approved", "rejected", "suspended"]),
    reviewNote: z.string().max(500).default(""),
    confirmAge18Plus: z.boolean().default(false),
  }).superRefine((value, ctx) => {
    if (value.decision === "approved" && !value.confirmAge18Plus) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Confirm the creator is 18 or older before approval.",
        path: ["confirmAge18Plus"],
      });
    }
  }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const { data: application, error: applicationError } = await admin
        .from("creator_monetization_applications")
        .select("creator_id")
        .eq("id", data.applicationId)
        .maybeSingle();
      if (applicationError) throw new Error(applicationError.message);
      if (!application) return { success: false as const, error: "Creator application not found." };

      if (data.decision === "approved") {
        const { data: verifiedKyc, error: kycError } = await admin
          .from("kyc_verifications")
          .select("id")
          .eq("user_id", application.creator_id)
          .eq("status", "verified")
          .eq("age_assurance_status", "verified_18_plus")
          .limit(1)
          .maybeSingle();
        if (kycError) throw new Error(kycError.message);
        if (verifiedKyc?.status !== "verified" || verifiedKyc?.age_assurance_status !== "verified_18_plus") {
          return {
            success: false as const,
            error: "Verified KYC and 18+ age assurance are required before approval.",
          };
        }
      }

      const { data: result, error } = await admin.rpc("admin_review_creator_monetization_application", {
        p_admin_user_id: context.userId,
        p_application_id: data.applicationId,
        p_decision: data.decision,
        p_review_note: data.reviewNote,
        p_age_confirmed_18_plus: data.decision === "approved" && data.confirmAge18Plus,
      });
      if (error) throw new Error(error.message);
      return { success: true as const, result };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Could not review the creator application.",
      };
    }
  });
