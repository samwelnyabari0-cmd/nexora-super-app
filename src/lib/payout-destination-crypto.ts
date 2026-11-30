import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function parseKey(encodedKey: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encodedKey)) {
    throw new Error("Payout destination encryption key must be base64 encoded.");
  }
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32 || key.toString("base64") !== encodedKey) {
    throw new Error("Payout destination encryption key must decode to exactly 32 bytes.");
  }
  return key;
}

function configuredKey(): string {
  const key = process.env.NEXORA_PAYOUT_DESTINATION_ENCRYPTION_KEY;
  if (!key) throw new Error("Payout destination encryption is not configured.");
  return key;
}

/** Encrypts a verified phone number before it is stored in the payout destination row. */
export function encryptPayoutPhone(phoneE164: string, encodedKey = configuredKey()): string {
  if (!/^\+254[17]\d{8}$/.test(phoneE164)) {
    throw new Error("Payout phone number must be a normalized Kenyan mobile number.");
  }
  const key = parseKey(encodedKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from("nexora:payout-destination:v1", "utf8"));
  const ciphertext = Buffer.concat([cipher.update(phoneE164, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

/** Decrypts a payout phone only inside trusted server-side payout code. */
export function decryptPayoutPhone(payload: string, encodedKey = configuredKey()): string {
  const [version, ivEncoded, tagEncoded, ciphertextEncoded, extra] = payload.split(".");
  if (version !== VERSION || !ivEncoded || !tagEncoded || !ciphertextEncoded || extra !== undefined) {
    throw new Error("Unsupported or malformed payout destination ciphertext.");
  }
  const iv = Buffer.from(ivEncoded, "base64url");
  const tag = Buffer.from(tagEncoded, "base64url");
  const ciphertext = Buffer.from(ciphertextEncoded, "base64url");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
    throw new Error("Malformed payout destination ciphertext.");
  }
  const decipher = createDecipheriv(ALGORITHM, parseKey(encodedKey), iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from("nexora:payout-destination:v1", "utf8"));
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  if (!/^\+254[17]\d{8}$/.test(plaintext)) {
    throw new Error("Decrypted payout destination is invalid.");
  }
  return plaintext;
}
