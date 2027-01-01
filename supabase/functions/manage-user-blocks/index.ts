import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BLOCKED_ACCOUNTS = 500;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function blockedIds(rows: Array<{ blocked_id: string }> | null) {
  return [...new Set((rows ?? []).map((row) => row.blocked_id))];
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET" && request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Sign in to manage blocked accounts." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "The block service is not configured." }, 503);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  const user = authData.user;
  if (authError || !user) {
    return jsonResponse({ error: "Your session is invalid. Sign in again." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (request.method === "GET") {
    const { data, error } = await admin
      .from("dm_blocks")
      .select("blocked_id")
      .eq("blocker_id", user.id)
      .order("blocked_id", { ascending: true })
      .limit(MAX_BLOCKED_ACCOUNTS);
    if (error) return jsonResponse({ error: "Could not load your blocked accounts." }, 500);
    return jsonResponse({ blockedUserIds: blockedIds(data) });
  }

  const body = await request.json().catch(() => null);
  const action = body?.action;
  const targetUserId = body?.targetUserId;
  if (!body || (action !== "block" && action !== "unblock") ||
      typeof targetUserId !== "string" || !UUID_PATTERN.test(targetUserId) ||
      targetUserId === user.id) {
    return jsonResponse({ error: "Choose a valid account and action." }, 400);
  }

  if (action === "block") {
    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id")
      .eq("id", targetUserId)
      .maybeSingle();
    if (targetError) return jsonResponse({ error: "Could not verify this account." }, 500);
    if (!target) return jsonResponse({ error: "This account could not be found." }, 404);

    const { count, error: countError } = await admin
      .from("dm_blocks")
      .select("blocked_id", { count: "exact", head: true })
      .eq("blocker_id", user.id);
    if (countError) return jsonResponse({ error: "Could not verify your block limit." }, 500);

    const { data: existing, error: existingError } = await admin
      .from("dm_blocks")
      .select("blocked_id")
      .eq("blocker_id", user.id)
      .eq("blocked_id", targetUserId)
      .maybeSingle();
    if (existingError) return jsonResponse({ error: "Could not verify the current block." }, 500);
    if (!existing && (count ?? 0) >= MAX_BLOCKED_ACCOUNTS) {
      return jsonResponse({ error: "You have reached the blocked-account limit." }, 429);
    }

    const { error: insertError } = await admin
      .from("dm_blocks")
      .upsert(
        { blocker_id: user.id, blocked_id: targetUserId },
        { onConflict: "blocker_id,blocked_id", ignoreDuplicates: true },
      );
    if (insertError) return jsonResponse({ error: "Could not block this account." }, 500);
  } else {
    const { error: deleteError } = await admin
      .from("dm_blocks")
      .delete()
      .eq("blocker_id", user.id)
      .eq("blocked_id", targetUserId);
    if (deleteError) return jsonResponse({ error: "Could not unblock this account." }, 500);
  }

  const { data: updatedRows, error: listError } = await admin
    .from("dm_blocks")
    .select("blocked_id")
    .eq("blocker_id", user.id)
    .order("blocked_id", { ascending: true })
    .limit(MAX_BLOCKED_ACCOUNTS);
  if (listError) return jsonResponse({ error: "The block was saved, but the list could not be refreshed." }, 500);

  return jsonResponse({
    success: true,
    action,
    blockedUserIds: blockedIds(updatedRows),
  });
});
