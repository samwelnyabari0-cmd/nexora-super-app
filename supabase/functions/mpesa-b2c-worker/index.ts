import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function constantTimeEqual(a: string, b: string): boolean {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diff = aa.length ^ bb.length;
  const length = Math.max(aa.length, bb.length);
  for (let i = 0; i < length; i++) diff |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

function decodeHexBytea(value: string | Uint8Array): Uint8Array {
  if (value instanceof Uint8Array) return value;
  const hex = value.replace(/^\\x/, "");
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("Encrypted destination encoding is invalid.");
  return Uint8Array.from(hex.match(/.{2}/g)!, (pair) => parseInt(pair, 16));
}

async function decryptPhone(envelopeValue: string | Uint8Array, secret: string): Promise<string> {
  const envelope = new TextDecoder().decode(decodeHexBytea(envelopeValue));
  const [version, ivText, cipherText] = envelope.split(":");
  if (version !== "v1" || !ivText || !cipherText) throw new Error("Unsupported destination encryption envelope.");
  const rawKey = decodeBase64(secret);
  if (rawKey.length !== 32) throw new Error("Destination encryption key is invalid.");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64(ivText) },
    key,
    decodeBase64(cipherText),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plaintext));
  if (typeof parsed.phone !== "string" || !/^254[17]\d{8}$/.test(parsed.phone)) {
    throw new Error("Stored payout destination is invalid.");
  }
  return parsed.phone;
}

async function markNeedsReview(admin: ReturnType<typeof createClient>, payoutId: string, code: string, message: string) {
  await admin.from("creator_payout_jobs").update({
    status: "needs_review",
    locked_at: null,
    locked_by: null,
    last_error_code: code,
    last_error_message: message.slice(0, 1000),
    updated_at: new Date().toISOString(),
  }).eq("payout_id", payoutId).eq("status", "processing");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const workerToken = Deno.env.get("NEXORA_MPESA_B2C_CALLBACK_TOKEN");
  const auth = req.headers.get("authorization") ?? "";
  if (!supabaseUrl || !serviceKey || !workerToken) return json({ error: "Worker is not configured." }, 503);
  if (!constantTimeEqual(auth.replace(/^Bearer\s+/i, ""), workerToken)) return json({ error: "Unauthorized." }, 401);

  // First release is sandbox-only. Refuse to claim any job until callback URLs are configured.
  const environment = Deno.env.get("MPESA_ENVIRONMENT");
  const shortcode = Deno.env.get("MPESA_B2C_SHORTCODE");
  const resultUrl = Deno.env.get("NEXORA_MPESA_B2C_RESULT_URL");
  const timeoutUrl = Deno.env.get("NEXORA_MPESA_B2C_TIMEOUT_URL");
  const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
  const initiator = Deno.env.get("MPESA_B2C_INITIATOR_NAME");
  const securityCredential = Deno.env.get("MPESA_B2C_SECURITY_CREDENTIAL");
  const encryptionKey = Deno.env.get("CREATOR_PAYOUT_ENCRYPTION_KEY");

  if (environment !== "sandbox" || !/^\d{5,6}$/.test(shortcode ?? "") || shortcode === "174379") {
    return json({ error: "Set MPESA_B2C_SHORTCODE to the B2C sandbox sender shortcode shown in Daraja B2C test credentials. 174379 is not accepted because it is the STK Push test shortcode." }, 403);
  }
  if (![resultUrl, timeoutUrl, consumerKey, consumerSecret, initiator, securityCredential, encryptionKey].every(Boolean)) {
    return json({ error: "Provider credentials or callback URLs are not fully configured. No payout was claimed." }, 503);
  }
  for (const callbackUrl of [resultUrl!, timeoutUrl!]) {
    const parsed = new URL(callbackUrl);
    if (parsed.protocol !== "https:" || parsed.hostname !== new URL(supabaseUrl).hostname) {
      return json({ error: "Callback URLs must be HTTPS endpoints on this Supabase project." }, 503);
    }
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const workerId = crypto.randomUUID();
  const { data: claimed, error: claimError } = await admin.rpc("claim_creator_mpesa_payout_job", { p_worker_id: workerId });
  if (claimError) {
    console.error("M-Pesa job claim failed:", claimError.message);
    return json({ error: "Could not claim a payout job." }, 500);
  }
  const job = Array.isArray(claimed) ? claimed[0] : null;
  if (!job) return json({ success: true, claimed: false, message: "No approved payout jobs are queued." });

  try {
    const { data: destination, error: destinationError } = await admin
      .from("creator_payout_destinations")
      .select("encrypted_account,encryption_key_version,is_verified,provider")
      .eq("id", job.destination_id)
      .eq("creator_id", job.creator_id)
      .maybeSingle();
    if (destinationError || !destination || destination.is_verified !== true ||
        destination.provider !== "M-Pesa_Daraja" || destination.encryption_key_version !== "v1") {
      throw new Error("The approved payout destination is unavailable or no longer verified.");
    }

    // Recheck the full account/KYC/age eligibility immediately before any provider request.
    const { data: payoutEligible, error: eligibilityError } = await admin.rpc(
      "creator_payout_eligibility_ok",
      { p_user_id: job.creator_id },
    );
    if (eligibilityError || payoutEligible !== true) {
      await markNeedsReview(
        admin,
        job.payout_id,
        "creator_payout_eligibility_changed",
        "Eligibility could not be confirmed immediately before transfer. Manual review is required.",
      );
      return json({ success: false, claimed: true, status: "needs_review", message: "Payout eligibility must be rechecked before transfer." }, 202);
    }
    if (!Number.isInteger(Number(job.amount)) || Number(job.amount) < 1) {
      throw new Error("Safaricom B2C requires a positive whole-KES amount.");
    }
    const phone = await decryptPhone(destination.encrypted_account, encryptionKey!);

    // Persist a merchant-generated originator ID before contacting Safaricom.
    // If the HTTP outcome becomes ambiguous, this ID can be reconciled without retrying.
    const originatorId = "NX" + crypto.randomUUID().replaceAll("-", "").slice(0, 18);
    const { error: originatorSaveError } = await admin.from("creator_payout_jobs").update({
      provider_originator_conversation_id: originatorId,
      updated_at: new Date().toISOString(),
    }).eq("payout_id", job.payout_id).eq("status", "processing");
    if (originatorSaveError) throw new Error("Could not persist the unique provider request identifier.");

    const tokenResponse = await fetch("https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials", {
      headers: { authorization: "Basic " + btoa(consumerKey + ":" + consumerSecret) },
    });
    if (!tokenResponse.ok) throw new Error("Safaricom sandbox authentication failed.");
    const tokenBody = await tokenResponse.json();
    if (typeof tokenBody.access_token !== "string") throw new Error("Safaricom did not return an access token.");

    const requestBody = {
      OriginatorConversationID: originatorId,
      InitiatorName: initiator,
      SecurityCredential: securityCredential,
      CommandID: "BusinessPayment",
      Amount: Math.round(Number(job.amount)),
      PartyA: shortcode,
      PartyB: phone,
      Remarks: "Nexora creator earnings payout",
      QueueTimeOutURL: timeoutUrl,
      ResultURL: resultUrl,
      Occasion: "Creator payout",
    };

    const response = await fetch("https://sandbox.safaricom.co.ke/mpesa/b2c/v3/paymentrequest", {
      method: "POST",
      headers: { authorization: "Bearer " + tokenBody.access_token, "content-type": "application/json" },
      body: JSON.stringify(requestBody),
    });
    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok || String(responseBody.ResponseCode ?? "") !== "0" ||
        String(responseBody.OriginatorConversationID ?? "") !== originatorId || !responseBody.ConversationID) {
      await markNeedsReview(admin, job.payout_id, "mpesa_request_outcome_uncertain",
        "Safaricom did not return a complete accepted response. Reconcile in Daraja before any retry.");
      return json({ success: false, claimed: true, status: "needs_review", message: "Provider outcome requires reconciliation." }, 202);
    }

    const { error: updateError } = await admin.from("creator_payout_jobs").update({
      provider_originator_conversation_id: originatorId,
      provider_conversation_id: String(responseBody.ConversationID),
      last_error_code: null,
      last_error_message: "Safaricom accepted the B2C request; awaiting the final result callback.",
      updated_at: new Date().toISOString(),
    }).eq("payout_id", job.payout_id).eq("status", "processing");
    if (updateError) {
      console.error("Could not persist provider conversation identifiers for payout", job.payout_id);
      await markNeedsReview(admin, job.payout_id, "mpesa_conversation_persist_failed",
        "Safaricom accepted the request but identifiers could not be saved. Manual reconciliation is required.");
      return json({ success: false, claimed: true, status: "needs_review" }, 202);
    }

    return json({ success: true, claimed: true, status: "processing", payout_id: job.payout_id,
      message: "Safaricom accepted the sandbox request. Final settlement depends on the authenticated result callback." }, 202);
  } catch (error) {
    console.error("M-Pesa worker stopped for payout", job.payout_id, error instanceof Error ? error.message : "unknown error");
    await markNeedsReview(admin, job.payout_id, "mpesa_worker_outcome_uncertain",
      "The provider request may have been attempted. No automatic retry or balance release; reconcile first.");
    return json({ success: false, claimed: true, status: "needs_review", message: "Manual reconciliation is required." }, 202);
  }
});
