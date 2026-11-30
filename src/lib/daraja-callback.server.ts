import { createHash, timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function matchesSecret(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function handleDarajaB2cCallback(
  request: Request,
  pathToken: string,
  callbackType: "result" | "timeout",
): Promise<Response> {
  const expectedToken = process.env.NEXORA_MPESA_B2C_CALLBACK_TOKEN;
  if (!expectedToken || expectedToken.length < 32 || !matchesSecret(expectedToken, pathToken)) {
    return new Response("Not found", { status: 404 });
  }

  const raw = await request.text();
  if (!raw || raw.length > 64_000) return new Response("Invalid callback body", { status: 400 });

  let body: Record<string, unknown>;
  try {
    const parsed = asObject(JSON.parse(raw));
    if (!parsed) return new Response("Invalid callback JSON", { status: 400 });
    body = parsed;
  } catch {
    return new Response("Invalid callback JSON", { status: 400 });
  }

  const result = asObject(body.Result) ?? body;
  const originatorId = typeof result.OriginatorConversationID === "string"
    ? result.OriginatorConversationID
    : "";
  if (!/^NX[A-F0-9]{16}$/.test(originatorId)) {
    return new Response("Invalid callback reference", { status: 400 });
  }

  const conversationId = typeof result.ConversationID === "string" && result.ConversationID.length <= 100
    ? result.ConversationID
    : null;
  const resultParameters = Array.isArray(result.ResultParameters)
    ? result.ResultParameters.map(asObject).filter((item): item is Record<string, unknown> => item !== null)
    : [];
  const receiptParameter = resultParameters.find((item) =>
    item.Key === "TransactionReceipt" || item.Key === "ReceiptNo"
  );
  const transactionIdValue = result.TransactionID ??
    receiptParameter?.Value;
  const transactionId = typeof transactionIdValue === "string" && transactionIdValue.length <= 100
    ? transactionIdValue
    : typeof transactionIdValue === "number" && Number.isSafeInteger(transactionIdValue)
      ? String(transactionIdValue)
      : null;
  const description = typeof result.ResultDesc === "string" ? result.ResultDesc.slice(0, 500) : "";
  let resultCode: number | null = null;

  if (callbackType === "result") {
    const rawCode = result.ResultCode;
    if (!(typeof rawCode === "number" || (typeof rawCode === "string" && /^-?\d+$/.test(rawCode)))) {
      return new Response("Invalid result code", { status: 400 });
    }
    resultCode = Number(rawCode);
    if (!Number.isSafeInteger(resultCode)) return new Response("Invalid result code", { status: 400 });
  }

  const payloadHash = createHash("sha256").update(raw, "utf8").digest("hex");
  const { data, error } = await (supabaseAdmin as any).rpc("process_mpesa_b2c_callback", {
    p_originator_conversation_id: originatorId,
    p_callback_type: callbackType,
    p_result_code: resultCode,
    p_conversation_id: conversationId,
    p_transaction_id: transactionId,
    p_result_description: description,
    p_payload_sha256: payloadHash,
  });

  if (error) {
    console.error("[Daraja B2C callback] Database processing failed", error.message);
    return new Response("Callback processing failed", { status: 500 });
  }
  if (data?.status === "unknown_originator") {
    console.warn("[Daraja B2C callback] Unknown originator conversation ID");
    return Response.json({ ResultCode: 0, ResultDesc: "Callback received" });
  }
  return Response.json({ ResultCode: 0, ResultDesc: "Callback received" });
}
