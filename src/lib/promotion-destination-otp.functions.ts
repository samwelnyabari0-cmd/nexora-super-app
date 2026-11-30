import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createHmac, randomInt } from "node:crypto";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeKenyanPhoneNumber, sendAfricaTalkingVerificationSms } from "@/lib/africas-talking";

function secret() {
 const value=process.env.NEXORA_OTP_HASH_SECRET;
 if(!value || value.length<32) throw new Error("OTP security is not configured.");
 return value;
}
function hashOtp(userId:string, phone:string, code:string) {
 return createHmac("sha256",secret()).update(userId+":"+phone+":"+code).digest("hex");
}
export const startPayoutPhoneVerification=createServerFn({method:"POST"})
.middleware([requireSupabaseAuth])
.validator((input:unknown)=>z.object({phone:z.string().min(8).max(20)}).parse(input))
.handler(async({data,context})=>{
 const phone=normalizeKenyanPhoneNumber(data.phone);
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const admin=supabaseAdmin as any;
 const now=new Date();
 const {data:recent,error:readErr}=await admin.from("promotion_destination_otps").select("last_sent_at").eq("user_id",context.userId).eq("phone_e164",phone).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(readErr) throw new Error("Could not check OTP rate limit.");
 if(recent && now.getTime()-new Date(recent.last_sent_at).getTime()<60_000) return {success:false,error:"Wait 60 seconds before requesting another code."};
 const code=String(randomInt(100000,1000000));
 const otpHash=hashOtp(context.userId,phone,code);
 const {error}=await admin.from("promotion_destination_otps").insert({user_id:context.userId,method:"mpesa",phone_e164:phone,otp_hash:otpHash,expires_at:new Date(now.getTime()+5*60_000).toISOString(),last_sent_at:now.toISOString()});
 if(error) throw new Error("Could not start phone verification.");
 try { await sendAfricaTalkingVerificationSms(phone,code); }
 catch(e){ await admin.from("promotion_destination_otps").delete().eq("user_id",context.userId).eq("otp_hash",otpHash); throw e; }
 return {success:true,message:"SMS provider accepted the code. Sandbox may require simulator setup."};
});
export const verifyPayoutPhoneOtp=createServerFn({method:"POST"})
.middleware([requireSupabaseAuth])
.validator((input:unknown)=>z.object({phone:z.string().min(8).max(20),code:z.string().regex(/^\\d{6}$/)}).parse(input))
.handler(async({data,context})=>{
 const phone=normalizeKenyanPhoneNumber(data.phone);
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const admin=supabaseAdmin as any;
 const {data:otp,error}=await admin.from("promotion_destination_otps").select("*").eq("user_id",context.userId).eq("phone_e164",phone).eq("method","mpesa").is("verified_at",null).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(error||!otp) return {success:false,error:"No active code. Request a new code."};
 if(new Date(otp.expires_at).getTime()<Date.now()) return {success:false,error:"Code expired. Request a new one."};
 if(otp.attempts>=5) return {success:false,error:"Too many attempts. Request a new code."};
 const {error:attemptErr}=await admin.from("promotion_destination_otps").update({attempts:otp.attempts+1}).eq("id",otp.id);
 if(attemptErr) return {success:false,error:"Verification unavailable."};
 const expected=hashOtp(context.userId,phone,data.code);
 if(expected!==otp.otp_hash) return {success:false,error:"Incorrect verification code."};
 const {data:marked,error:markErr}=await admin.from("promotion_destination_otps").update({verified_at:new Date().toISOString()}).eq("id",otp.id).eq("otp_hash",expected).select("id").maybeSingle();
 if(markErr||!marked) return {success:false,error:"Code verification failed."};
 const {data:destination,error:destErr}=await admin.rpc("create_promotion_verified_phone_destination",{p_user_id:context.userId,p_method:"mpesa",p_phone_e164:phone,p_last4:phone.slice(-4)});
 if(destErr) return {success:false,error:"Verified, but destination registration failed. Contact support."};
 return {success:true,destinationId:destination};
});
