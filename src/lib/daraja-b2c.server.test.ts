import { afterEach, describe, expect, it, vi } from "vitest";
import { DarajaRequestError, requestMpesaB2cPayment } from "./daraja-b2c.server";

const originalEnv = { ...process.env };

function setEnv() {
  Object.assign(process.env, {
    MPESA_ENVIRONMENT: "sandbox",
    MPESA_CONSUMER_KEY: "sandbox-key",
    MPESA_CONSUMER_SECRET: "sandbox-secret",
    MPESA_B2C_INITIATOR_NAME: "testapi",
    MPESA_B2C_SECURITY_CREDENTIAL: "encrypted-sandbox-credential",
    MPESA_B2C_SHORTCODE: "600990",
    NEXORA_MPESA_B2C_RESULT_URL: "https://example.test/api/mpesa/b2c/result",
    NEXORA_MPESA_B2C_TIMEOUT_URL: "https://example.test/api/mpesa/b2c/timeout",
  });
}

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("Daraja B2C sandbox client", () => {
  it("uses sandbox OAuth and the v3 B2C endpoint with the verified recipient", async () => {
    setEnv();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "sandbox-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ConversationID: "AG_test_conversation",
        OriginatorConversationID: "NX0123456789ABCDEF",
        ResponseCode: "0",
        ResponseDescription: "Accepted",
      }), { status: 200 }));

    const result = await requestMpesaB2cPayment({
      amountKes: 480,
      recipientPhoneE164: "+254708374149",
      originatorConversationId: "NX0123456789ABCDEF",
      remarks: "Nexora creator payout",
    }, fetcher);

    expect(result.ResponseCode).toBe("0");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[0][0])).toContain("/oauth/v1/generate");
    expect(String(fetcher.mock.calls[1][0])).toBe("https://sandbox.safaricom.co.ke/mpesa/b2c/v3/paymentrequest");
    const body = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
    expect(body.PartyA).toBe("600990");
    expect(body.PartyB).toBe("254708374149");
    expect(body.CommandID).toBe("BusinessPayment");
    expect(body.SecurityCredential).toBe("encrypted-sandbox-credential");
  });

  it("refuses any non-sandbox environment before making network calls", async () => {
    setEnv();
    process.env.MPESA_ENVIRONMENT = "production";
    const fetcher = vi.fn();
    await expect(requestMpesaB2cPayment({
      amountKes: 500,
      recipientPhoneE164: "+254708374149",
      originatorConversationId: "NX0123456789ABCDEF",
      remarks: "Nexora payout",
    }, fetcher)).rejects.toThrow("locked to Sandbox");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects malformed recipients and non-whole-KES amounts", async () => {
    setEnv();
    const fetcher = vi.fn();
    await expect(requestMpesaB2cPayment({
      amountKes: 500.25,
      recipientPhoneE164: "+254708374149",
      originatorConversationId: "NX0123456789ABCDEF",
      remarks: "Nexora payout",
    }, fetcher)).rejects.toBeInstanceOf(DarajaRequestError);
    await expect(requestMpesaB2cPayment({
      amountKes: 500,
      recipientPhoneE164: "0708374149",
      originatorConversationId: "NX0123456789ABCDEF",
      remarks: "Nexora payout",
    }, fetcher)).rejects.toBeInstanceOf(DarajaRequestError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not retry a request whose network outcome is unknown", async () => {
    setEnv();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "sandbox-token" }), { status: 200 }))
      .mockRejectedValueOnce(new Error("socket reset"));
    let error: unknown;
    try {
      await requestMpesaB2cPayment({
        amountKes: 500,
        recipientPhoneE164: "+254708374149",
        originatorConversationId: "NX0123456789ABCDEF",
        remarks: "Nexora payout",
      }, fetcher);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DarajaRequestError);
    expect((error as DarajaRequestError).outcomeUnknown).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
