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

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const expected = Deno.env.get("NEXORA_MPESA_B2C_CALLBACK_TOKEN");
  const supplied = new URL(req.url).searchParams.get("token") ?? "";
  if (!expected || !constantTimeEqual(supplied, expected)) return json({ error: "Unauthorized." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Callback processor is not configured." }, 503);

  let payload: unknown;
  try { payload = await req.json(); }
  catch { return json({ error: "Invalid callback JSON." }, 400); }
  if (!payload || typeof payload !== "object") return json({ error: "Invalid callback payload." }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.rpc("record_creator_mpesa_b2c_result", { p_payload: payload });
  if (error) {
    console.error("M-Pesa callback processing failed:", error.message);
    return json({ error: "Callback could not be processed." }, 500);
  }
  return json({ ResultCode: 0, ResultDesc: "Accepted", processing: data });
});
