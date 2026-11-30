import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createHmac, randomInt } from "node:crypto";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeKenyanPhoneNumber, sendAfricaTalkingVerificationSms } from "@/lib/africas-talking";
import { encryptPayoutPhone } from "@/lib/payout-destination-crypto";

function secret() {
  const value = process.env.NEXORA_OTP_HASH_SECRET;
  if (!value || value.length < 32) throw new Error("OTP security is not configured.");
  return value;
}
function hashOtp(userId: string, phone: string, code: string) {
  return createHmac("sha256", secret()).update(userId + ":" + phone + ":" + code).digest("hex");
}

export const startPayoutPhoneVerification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ phone: z.string().min(8).max(20) }).parse(input))
  .handler(async ({ data, context }) => {
    const phone = normalizeKenyanPhoneNumber(data.phone);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const code = String(randomInt(100000, 1000000));
    const otpHash = hashOtp(context.userId, phone, code);
    const { data: otpId, error: issueError } = await admin.rpc("issue_promotion_destination_otp", {
      p_user_id: context.userId, p_phone_e164: phone, p_otp_hash: otpHash,
    });
    if (issueError) {
      const message = issueError.message.includes("OTP_COOLDOWN")
        ? "Wait 60 seconds before requesting another code."
        : issueError.message.includes("OTP_HOURLY_LIMIT")
          ? "You have reached the hourly code limit. Try again later."
           : issueError.message.includes("OTP_DAILY_LIMIT")
            ? "You have reached the daily code limit. Try again tomorrow."
            : "Could not start phone verification.";
      return { success: false, error: message };
    }
    try {
      const sent = await sendAfricaTalkingVerificationSms(phone, code);
      const { data: recorded, error: auditError } = await admin.rpc("mark_promotion_destination_otp_send", {
        p_user_id: context.userId, p_otp_id: otpId, p_send_status: "accepted",
        p_message_id: sent.messageId, p_status_code: sent.statusCode,
      });
      if (auditError || recorded !== true) throw new Error("Could not record SMS provider acceptance.");
    } catch (error) {
      await admin.rpc("mark_promotion_destination_otp_send", {
        p_user_id: context.userId, p_otp_id: otpId, p_send_status: "failed",
        p_message_id: "", p_status_code: null,
      });
      throw error;
    }
    return { success: true, message: "SMS provider accepted the code. Sandbox may require simulator setup." };
  });

export const verifyPayoutPhoneOtp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({
    phone: z.string().min(8).max(20), code: z.string().regex(/^\d{6}$/),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const phone = normalizeKenyanPhoneNumber(data.phone);
    let encryptedPhone: string;
    try {
      encryptedPhone = encryptPayoutPhone(phone);
    } catch (error) {
      console.error("[Promotion payout] Destination encryption is not configured", error);
      return { success: false, error: "Secure M-Pesa destination storage is not configured yet." };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const expected = hashOtp(context.userId, phone, data.code);
    const { data: verification, error } = await (supabaseAdmin as any).rpc("verify_promotion_destination_otp", {
      p_user_id: context.userId,
      p_phone_e164: phone,
      p_candidate_hash: expected,
      p_phone_ciphertext: encryptedPhone,
    });
    if (error) return { success: false, error: "Could not verify the code. Try again." };
    const messages: Record<string, string> = {
      invalid: "Incorrect verification code.",
      expired: "Code expired. Request a new one.",
      attempts_exceeded: "Too many attempts. Request a new code.",
      not_found: "No active code. Request a new one.",
      destination_in_use: "This M-Pesa number is already registered to another Nexora account.",
    };
    if (verification?.status && verification.status in messages) return { success: false, error: messages[verification.status] };
    if (verification?.status !== "verified" && verification?.status !== "already_registered") {
      return { success: false, error: "Verification failed." };
    }
    return { success: true, destinationId: verification.destination_id };
  });
