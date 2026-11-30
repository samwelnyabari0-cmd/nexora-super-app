import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeKenyanPhoneNumber, sendAfricaTalkingVerificationSms } from "./africas-talking";

describe("Africa's Talking payout verification SMS", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalizes common Kenyan mobile formats", () => {
    expect(normalizeKenyanPhoneNumber("0712 345 678")).toBe("+254712345678");
    expect(normalizeKenyanPhoneNumber("254712345678")).toBe("+254712345678");
    expect(normalizeKenyanPhoneNumber("+254712345678")).toBe("+254712345678");
  });

  it("rejects non-Kenyan or malformed numbers", () => {
    expect(() => normalizeKenyanPhoneNumber("071234")).toThrow(/valid Kenyan mobile number/);
    expect(() => normalizeKenyanPhoneNumber("+15551234567")).toThrow(/valid Kenyan mobile number/);
  });

  it("posts a form-encoded SMS request to the sandbox and accepts queued status", async () => {
    vi.stubEnv("AFRICASTALKING_USERNAME", "sandbox");
    vi.stubEnv("AFRICASTALKING_API_KEY", "test-api-key");
    vi.stubEnv("AFRICASTALKING_ENVIRONMENT", "sandbox");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      SMSMessageData: { Recipients: [{ number: "+254712345678", statusCode: 102, messageId: "ATX-test" }] },
    }), { status: 201, headers: { "Content-Type": "application/json" } }));

    const result = await sendAfricaTalkingVerificationSms("0712345678", "123456", fetchMock);
    expect(result.statusCode).toBe(102);
    expect(result.messageId).toBe("ATX-test");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.sandbox.africastalking.com/version1/messaging",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ apiKey: "test-api-key" }),
      }),
    );
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(String(options.body)).toContain("username=sandbox");
    expect(String(options.body)).toContain("to=%2B254712345678");
    expect(String(options.body)).toContain("123456");
  });

  it("does not treat a provider-level rejection as success", async () => {
    vi.stubEnv("AFRICASTALKING_USERNAME", "sandbox");
    vi.stubEnv("AFRICASTALKING_API_KEY", "test-api-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      SMSMessageData: { Recipients: [{ statusCode: 403 }] },
    }), { status: 201 }));
    await expect(sendAfricaTalkingVerificationSms("0712345678", "123456", fetchMock))
      .rejects.toThrow(/did not accept/);
  });
});
