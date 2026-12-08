import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from "npm:@aws-sdk/client-s3@3.750.0";

const PAGE_SIZE = 100;
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://nexora.app",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getR2() {
  const accountId = Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID");
  const accessKeyId = Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID");
  const secretAccessKey = Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY");
  const bucket = Deno.env.get("CLOUDFLARE_R2_BUCKET_NAME");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("Cloudflare R2 retention storage is not configured.");
  }
  return {
    bucket,
    client: new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}

async function deleteKeys(client: S3Client, bucket: string, keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    if (!batch.length) continue;
    const result = await client.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
    }));
    if (result.Errors?.length) {
      throw new Error(`R2 reported ${result.Errors.length} document deletion failure(s).`);
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  const bearer = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!bearer) return json(401, { error: "Missing scheduled-worker credential." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json(500, { error: "Retention worker database access is not configured." });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authorised, error: authError } = await admin.rpc(
    "verify_kyc_retention_secret",
    { p_token: bearer },
  );
  if (authError || authorised !== true) return json(401, { error: "Invalid scheduled-worker credential." });

  try {
    const { client, bucket } = getR2();
    const now = new Date();
    let deletedDocuments = 0;
    let deletionFailures = 0;
    let orphanedUploadsDeleted = 0;

    // Delete evidence only after the final decision's 90-day deadline.
    while (true) {
      const { data: due, error } = await admin
        .from("kyc_verifications")
        .select("id,front_path,back_path,document_deletion_attempts")
        .lte("documents_delete_after", now.toISOString())
        .is("documents_deleted_at", null)
        .order("documents_delete_after", { ascending: true })
        .limit(PAGE_SIZE);
      if (error) throw new Error("Could not load due KYC document deletions.");
      if (!due?.length) break;

      for (const row of due) {
        const keys = [row.front_path, row.back_path].filter(
          (key): key is string => typeof key === "string" && key.length > 0,
        );
        try {
          await deleteKeys(client, bucket, keys);
          const { error: updateError } = await admin
            .from("kyc_verifications")
            .update({
              front_path: null,
              back_path: null,
              documents_deleted_at: now.toISOString(),
              document_deletion_last_error: null,
            })
            .eq("id", row.id)
            .is("documents_deleted_at", null);
          if (updateError) throw new Error("R2 deletion completed but the database receipt could not be saved.");
          deletedDocuments += keys.length;
        } catch {
          deletionFailures += 1;
          await admin
            .from("kyc_verifications")
            .update({
              document_deletion_attempts: (row.document_deletion_attempts ?? 0) + 1,
              document_deletion_last_error: "Deletion attempt failed; will retry automatically.",
            })
            .eq("id", row.id)
            .is("documents_deleted_at", null);
        }
      }
      if (due.length < PAGE_SIZE) break;
    }

    // Build a reference set so uploads that belong to pending reviews are never removed.
    const referenced = new Set<string>();
    let from = 0;
    while (true) {
      const { data, error } = await admin
        .from("kyc_verifications")
        .select("front_path,back_path")
        .range(from, from + 999);
      if (error) throw new Error("Could not reconcile KYC document references.");
      for (const row of data ?? []) {
        if (row.front_path) referenced.add(row.front_path);
        if (row.back_path) referenced.add(row.back_path);
      }
      if (!data || data.length < 1000) break;
      from += data.length;
    }

    // Only match the exact UUID/UUID/front|back key format used by KYC uploads.
    const kycKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/(front|back)\.(jpg|png|webp)$/i;
    let continuationToken: string | undefined;
    do {
      const page = await client.send(new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: continuationToken,
      }));
      const orphanKeys = (page.Contents ?? [])
        .filter((object) =>
          Boolean(object.Key) &&
          Boolean(object.LastModified) &&
          object.LastModified!.getTime() < now.getTime() - ORPHAN_GRACE_MS &&
          kycKeyPattern.test(object.Key!) &&
          !referenced.has(object.Key!),
        )
        .map((object) => object.Key!);
      if (orphanKeys.length) {
        await deleteKeys(client, bucket, orphanKeys);
        orphanedUploadsDeleted += orphanKeys.length;
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      if (page.IsTruncated && !continuationToken) {
        throw new Error("R2 returned a truncated listing without a continuation token.");
      }
    } while (continuationToken);

    return json(200, {
      success: true,
      deletedDocuments,
      orphanedUploadsDeleted,
      deletionFailures,
      ranAt: now.toISOString(),
    });
  } catch (error) {
    console.error("KYC retention worker failed:", error);
    return json(500, { error: "KYC retention cleanup failed; the next scheduled run will retry." });
  }
});
