import { describe, expect, it } from "vitest";
import { decryptPayoutPhone, encryptPayoutPhone } from "./payout-destination-crypto";

const key = Buffer.from("nexora-test-destination-encryption-key-32-bytes!!").subarray(0, 32).toString("base64");

describe("payout destination encryption", () => {
  it("encrypts and decrypts a verified Kenyan phone number", () => {
    const encrypted = encryptPayoutPhone("+254712345678", key);
    expect(encrypted).not.toContain("+254712345678");
    expect(decryptPayoutPhone(encrypted, key)).toBe("+254712345678");
  });

  it("uses a fresh nonce for every encryption", () => {
    const first = encryptPayoutPhone("+254712345678", key);
    const second = encryptPayoutPhone("+254712345678", key);
    expect(second).not.toBe(first);
    expect(decryptPayoutPhone(first, key)).toBe("+254712345678");
    expect(decryptPayoutPhone(second, key)).toBe("+254712345678");
  });

  it("rejects malformed ciphertext and authentication tampering", () => {
    expect(() => decryptPayoutPhone("not-a-ciphertext", key)).toThrow();
    const encrypted = encryptPayoutPhone("+254712345678", key);
    const parts = encrypted.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptPayoutPhone(parts.join("."), key)).toThrow();
  });

  it("rejects encryption keys that are not exactly 32 bytes", () => {
    expect(() => encryptPayoutPhone("+254712345678", "short")).toThrow();
  });
});
