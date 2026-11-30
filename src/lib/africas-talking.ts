type AfricaTalkingConfig = {
  username: string;
  apiKey: string;
  environment: "sandbox" | "production";
  senderId?: string;
};

type SmsSendResult = { messageId: string; statusCode: number; number: string };

function normalizeKenyanPhoneNumber(input: string): string {
  const compact = input.replace(/[\s()-]/g, "");
  const normalized = compact.startsWith("0")
    ? `+254${compact.slice(1)}`
    : compact.startsWith("254")
      ? `+${compact}`
      : compact;
  if (!/^\+254[17]\d{8}$/.test(normalized)) {
    throw new Error("Enter a valid Kenyan mobile number, for example +254712345678.");
  }
  return normalized;
}

function getAfricaTalkingConfig(): AfricaTalkingConfig {
  const username = process.env.AFRICASTALKING_USERNAME;
  const apiKey = process.env.AFRICASTALKING_API_KEY;
  const environment = process.env.AFRICASTALKING_ENVIRONMENT === "production" ? "production" : "sandbox";
  const senderId = process.env.AFRICASTALKING_SENDER_ID;
  if (!username || !apiKey) {
    throw new Error("Africa's Talking SMS is not configured. Add the server-side username and API key.");
  }
  if (environment === "sandbox" && username !== "sandbox") {
    throw new Error("Africa's Talking sandbox must use the username 'sandbox'.");
  }
  return { username, apiKey, environment, senderId };
}

/**
 * Server-only SMS transport. OTP generation, hashing, expiry and rate limits
 * belong in the authenticated server workflow, never in the browser.
 */
export async function sendAfricaTalkingVerificationSms(
  phoneNumber: string,
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SmsSendResult> {
  if (!/^\d{6}$/.test(code)) throw new Error("Verification code must be six digits.");
  const recipient = normalizeKenyanPhoneNumber(phoneNumber);
  const config = getAfricaTalkingConfig();
  const endpoint = config.environment === "sandbox"
    ? "https://api.sandbox.africastalking.com/version1/messaging"
    : "https://api.africastalking.com/version1/messaging";
  const message = `Your Nexora payout verification code is ${code}. It expires in 5 minutes. Do not share it with anyone.`;
  const body = new URLSearchParams({
    username: config.username,
    to: recipient,
    message,
  });
  if (config.senderId) body.set("from", config.senderId);

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      apiKey: config.apiKey,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`Africa's Talking rejected the SMS request (HTTP ${response.status}).`);
  }

  const payload = await response.json() as {
    SMSMessageData?: { Recipients?: Array<{ number?: string; statusCode?: number; messageId?: string }> };
  };
  const recipientResult = payload.SMSMessageData?.Recipients?.[0];
  const statusCode = Number(recipientResult?.statusCode);
  if (!recipientResult || ![100, 101, 102].includes(statusCode)) {
    throw new Error("Africa's Talking did not accept the verification SMS.");
  }
  return {
    messageId: String(recipientResult.messageId ?? ""),
    statusCode,
    number: recipient,
  };
}

export { normalizeKenyanPhoneNumber };
