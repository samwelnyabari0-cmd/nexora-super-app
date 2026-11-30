import { Buffer } from "node:buffer";

const SANDBOX_ORIGIN = "https://sandbox.safaricom.co.ke";
const TOKEN_PATH = "/oauth/v1/generate?grant_type=client_credentials";
const B2C_PATH = "/mpesa/b2c/v3/paymentrequest";

export type MpesaB2cRequest = {
  amountKes: number;
  recipientPhoneE164: string;
  originatorConversationId: string;
  remarks: string;
  occasion?: string;
};

export type MpesaB2cAcknowledgement = {
  ConversationID: string;
  OriginatorConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
};

export class DarajaRequestError extends Error {
  readonly outcomeUnknown: boolean;
  constructor(message: string, outcomeUnknown = false) {
    super(message);
    this.name = "DarajaRequestError";
    this.outcomeUnknown = outcomeUnknown;
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new DarajaRequestError(`Missing server configuration: ${name}`);
  return value;
}

function callbackUrl(name: string): string {
  const value = requiredEnv(name);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DarajaRequestError(`${name} must be a valid HTTPS URL.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new DarajaRequestError(`${name} must be a public HTTPS URL.`);
  }
  return url.toString();
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DarajaRequestError("Daraja returned an invalid response.");
  }
  return value as Record<string, unknown>;
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new DarajaRequestError("Daraja returned a non-JSON response.", true);
  }
  return parseJsonObject(value);
}

async function accessToken(fetcher: typeof fetch): Promise<string> {
  const key = requiredEnv("MPESA_CONSUMER_KEY");
  const secret = requiredEnv("MPESA_CONSUMER_SECRET");
  const basic = Buffer.from(`${key}:${secret}`, "utf8").toString("base64");
  let response: Response;
  try {
    response = await fetcher(`${SANDBOX_ORIGIN}${TOKEN_PATH}`, {
      method: "GET",
      headers: { Authorization: `Basic ${basic}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new DarajaRequestError("Could not reach Daraja OAuth. No payout request was sent.", false);
  }
  const payload = await readJson(response);
  if (!response.ok || typeof payload.access_token !== "string" || !payload.access_token) {
    throw new DarajaRequestError("Daraja OAuth authentication failed.");
  }
  return payload.access_token;
}

/**
 * Sends one B2C request to the Daraja Sandbox only.
 * A transport failure after the POST begins is marked outcomeUnknown: callers must reconcile,
 * never blindly retry the same payment with a new originator ID.
 */
export async function requestMpesaB2cPayment(
  input: MpesaB2cRequest,
  fetcher: typeof fetch = fetch,
): Promise<MpesaB2cAcknowledgement> {
  if (process.env.MPESA_ENVIRONMENT !== "sandbox") {
    throw new DarajaRequestError("M-Pesa payouts are locked to Sandbox in this build.");
  }
  const partyA = requiredEnv("MPESA_B2C_SHORTCODE");
  if (!/^\\d{5,8}$/.test(partyA)) {
    throw new DarajaRequestError("MPESA_B2C_SHORTCODE is invalid.");
  }
  if (!/^\\+254[17]\\d{8}$/.test(input.recipientPhoneE164)) {
    throw new DarajaRequestError("Recipient must be a verified Kenyan mobile number.");
  }
  if (!Number.isSafeInteger(input.amountKes) || input.amountKes < 1 || input.amountKes > 99_999_999) {
    throw new DarajaRequestError("B2C amount must be a whole KES amount within the provider limit.");
  }
  if (!/^NX[A-F0-9]{16}$/.test(input.originatorConversationId)) {
    throw new DarajaRequestError("Invalid payout conversation identifier.");
  }
  const remarks = input.remarks.trim();
  const occasion = (input.occasion ?? "Nexora creator withdrawal").trim();
  if (remarks.length < 2 || remarks.length > 100 || occasion.length > 100) {
    throw new DarajaRequestError("B2C remarks or occasion is outside the allowed length.");
  }

  const initiatorName = requiredEnv("MPESA_B2C_INITIATOR_NAME");
  const securityCredential = requiredEnv("MPESA_B2C_SECURITY_CREDENTIAL");
  const resultUrl = callbackUrl("NEXORA_MPESA_B2C_RESULT_URL");
  const timeoutUrl = callbackUrl("NEXORA_MPESA_B2C_TIMEOUT_URL");
  const token = await accessToken(fetcher);

  let response: Response;
  try {
    response = await fetcher(`${SANDBOX_ORIGIN}${B2C_PATH}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        OriginatorConversationID: input.originatorConversationId,
        InitiatorName: initiatorName,
        SecurityCredential: securityCredential,
        CommandID: "BusinessPayment",
        Amount: input.amountKes,
        PartyA: partyA,
        PartyB: input.recipientPhoneE164.replace(/^\\+/, ""),
        Remarks: remarks,
        QueueTimeOutURL: timeoutUrl,
        ResultURL: resultUrl,
        Occassion: occasion,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new DarajaRequestError(
      "Daraja connection was interrupted after the payout request began. Its outcome is unknown; reconcile before any retry.",
      true,
    );
  }

  const payload = await readJson(response);
  const ack: MpesaB2cAcknowledgement = {
    ConversationID: String(payload.ConversationID ?? ""),
    OriginatorConversationID: String(payload.OriginatorConversationID ?? ""),
    ResponseCode: String(payload.ResponseCode ?? ""),
    ResponseDescription: String(payload.ResponseDescription ?? ""),
  };
  if (!response.ok || ack.ResponseCode !== "0" ||
      ack.OriginatorConversationID !== input.originatorConversationId ||
      !ack.ConversationID) {
    throw new DarajaRequestError("Daraja did not acknowledge the B2C request.");
  }
  return ack;
}
