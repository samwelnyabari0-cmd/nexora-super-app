import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListPartsCommand, ListObjectsV2Command, PutObjectCommand, S3Client, UploadPartCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isValidR2PostObjectKey, isValidR2ChannelObjectKey, isVerifiedR2Upload } from "@/lib/r2-media-policy";
import { UPLOAD_POLICY } from "@/lib/upload-policy";

// R2 single PUT is limited to 5 GB. Larger Studio uploads use multipart parts.
const MAX_SINGLE_PUT_BYTES = 5 * 1024 ** 3;
const MAX_R2_MEDIA_BYTES = 10 * 1024 ** 3;
const R2_MULTIPART_PART_BYTES = 64 * 1024 ** 2;
const MEDIA_TYPES = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;
const mediaTypeSchema = z.enum([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

async function assertR2UploadWithinPlan(
  context: { supabase: any; userId: string },
  size: number,
) {
  const [subscriptionResult, profileResult] = await Promise.all([
    context.supabase
      .from("subscriptions")
      .select("tier,status,current_period_end")
      .eq("user_id", context.userId)
      .maybeSingle(),
    context.supabase
      .from("profiles")
      .select("account_type")
      .eq("id", context.userId)
      .maybeSingle(),
  ]);

  if (subscriptionResult.error) {
    throw new Error("Your subscription status could not be verified. Please retry.");
  }
  if (profileResult.error) {
    throw new Error("Your account type could not be verified. Please retry.");
  }

  const subscription = subscriptionResult.data;
  const expiresAt = Date.parse(String(subscription?.current_period_end ?? ""));
  const hasActivePaidPlan =
    (subscription?.status === "active" || subscription?.status === "trialing") &&
    Number.isFinite(expiresAt) &&
    expiresAt > Date.now();
  const accountType = String(profileResult.data?.account_type ?? "").toLowerCase();
  const isCreator = accountType === "creator" || accountType === "business";
  const tier =
    hasActivePaidPlan && subscription?.tier === "studio"
      ? "studio_vip"
      : hasActivePaidPlan && subscription?.tier === "pro"
        ? "creator_pro"
        : isCreator
          ? "creator"
          : "personal";

  const maxBytes = UPLOAD_POLICY[tier].maxBytes;
  if (size > maxBytes) {
    const readable = maxBytes >= 1024 ** 3 ? `${maxBytes / 1024 ** 3} GB` : `${maxBytes / 1024 ** 2} MB`;
    throw new Error(`This upload exceeds your ${tier.replaceAll("_", " ")} plan limit of ${readable}. Choose a smaller file or upgrade your plan.`);
  }
  return tier;
}

function getR2MediaConfig() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 media storage is not configured. Check the existing R2 environment variables in Vercel.");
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

const uploadInputSchema = z.object({
  contentType: mediaTypeSchema,
  size: z.number().int().positive().max(MAX_SINGLE_PUT_BYTES),
  countsTowardDailyLimit: z.boolean().optional().default(true),
});

export const createR2MediaUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => uploadInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertR2UploadWithinPlan(context, data.size);
    const { client, bucket } = getR2MediaConfig();
    const extension = MEDIA_TYPES[data.contentType];
    const key = `${context.userId}/posts/${crypto.randomUUID()}.${extension}`;
    const { error: storageReservationError } = await (context.supabase as any).rpc("reserve_account_storage", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key, p_bytes: data.size,
    });
    if (storageReservationError) throw new Error(storageReservationError.message || "Your account storage limit has been reached.");
    if (data.countsTowardDailyLimit) {
      const { error: reservationError } = await (context.supabase as any).rpc("reserve_daily_media_upload", { p_object_key: key, p_provider: "r2" });
      if (reservationError) {
        await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key });
        throw new Error(reservationError.message || "Daily media upload limit reached.");
      }
    }
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: data.contentType,
    });
    let uploadUrl: string;
    try {
      uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
    } catch (error) {
      if (data.countsTowardDailyLimit) await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key }).catch(() => undefined);
      throw error;
    }

    return {
      provider: "r2" as const,
      key,
      uploadUrl,
      contentType: data.contentType,
      // Keep the browser PUT request to the required content-type header only.
      // Ownership is enforced by the user-scoped object key and server-side checks.
      uploadHeaders: {
        "Content-Type": data.contentType,
      },
      expiresInSeconds: 300,
    };
  });

const completeInputSchema = z.object({
  key: z.string().min(1).max(512),
  contentType: mediaTypeSchema,
  size: z.number().int().positive().max(MAX_SINGLE_PUT_BYTES),
  countsTowardDailyLimit: z.boolean().optional().default(true),
});

export const verifyR2MediaUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => completeInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertR2UploadWithinPlan(context, data.size);
    if (!isValidR2PostObjectKey(context.userId, data.key)) {
      throw new Error("Invalid media object key.");
    }

    const { client, bucket } = getR2MediaConfig();
    const object = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: data.key }),
    );

    if (!isVerifiedR2Upload({
      ownerId: context.userId,
      contentType: data.contentType,
      size: data.size,
    }, object)) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).catch(() => undefined);
      if (data.countsTowardDailyLimit) await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error("Uploaded media failed server-side verification.");
    }
    const { error: storageCompletionError } = await (context.supabase as any).rpc("complete_account_storage_upload", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key, p_actual_bytes: object.ContentLength ?? data.size,
    });
    if (storageCompletionError) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).catch(() => undefined);
      if (data.countsTowardDailyLimit) await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(storageCompletionError.message || "Could not update account storage usage.");
    }
    const { error: completionError } = data.countsTowardDailyLimit
      ? await (context.supabase as any).rpc("complete_daily_media_upload", { p_object_key: data.key })
      : { error: null };
    if (completionError) {
      const deleted = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key }))
        .then(() => true).catch(() => false);
      if (data.countsTowardDailyLimit) await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      if (deleted) await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(completionError.message || "Could not finalize daily upload allowance.");
    }

    return {
      provider: "r2" as const,
      key: data.key,
      contentType: data.contentType,
      size: object.ContentLength,
      verified: true as const,
    };
  });



const multipartInputSchema = z.object({
  contentType: mediaTypeSchema,
  size: z.number().int().gt(MAX_SINGLE_PUT_BYTES).max(MAX_R2_MEDIA_BYTES),
});

export const createR2MultipartUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => multipartInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const tier = await assertR2UploadWithinPlan(context, data.size);
    if (tier !== "studio_vip") {
      throw new Error("Uploads larger than 5 GB require an active Studio VIP plan.");
    }
    const { client, bucket } = getR2MediaConfig();
    const extension = MEDIA_TYPES[data.contentType];
    const key = `${context.userId}/posts/${crypto.randomUUID()}.${extension}`;
    const { error: storageReservationError } = await (context.supabase as any).rpc("reserve_account_storage", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key, p_bytes: data.size,
    });
    if (storageReservationError) throw new Error(storageReservationError.message || "Your account storage limit has been reached.");
    const { error: reservationError } = await (context.supabase as any).rpc("reserve_daily_media_upload", { p_object_key: key });
    if (reservationError) {
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key });
      throw new Error(reservationError.message || "Daily media upload limit reached.");
    }
    let created: { UploadId?: string };
    try {
      created = await client.send(new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      ContentType: data.contentType,
      }));
    } catch (error) {
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key }).catch(() => undefined);
      throw error;
    }
    if (!created.UploadId) {
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key }).catch(() => undefined);
      throw new Error("R2 could not start the multipart upload.");
    }

    const partCount = Math.ceil(data.size / R2_MULTIPART_PART_BYTES);
    let parts: Array<{ partNumber: number; url: string }>;
    try {
      parts = await Promise.all(
        Array.from({ length: partCount }, async (_, index) => {
          const partNumber = index + 1;
          const url = await getSignedUrl(client, new UploadPartCommand({
            Bucket: bucket,
            Key: key,
            UploadId: created.UploadId!,
            PartNumber: partNumber,
          }), { expiresIn: 3600 });
          return { partNumber, url };
        }),
      );
    } catch (error) {
      await client.send(new AbortMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: created.UploadId,
      })).catch(() => undefined);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key }).catch(() => undefined);
      throw error;
    }

    return {
      provider: "r2" as const,
      key,
      uploadId: created.UploadId,
      partSize: R2_MULTIPART_PART_BYTES,
      parts,
      expiresInSeconds: 3600,
    };
  });

const multipartResumeSchema = z.object({
  key: z.string().min(1).max(512),
  uploadId: z.string().min(1).max(512),
  contentType: mediaTypeSchema,
  size: z.number().int().gt(MAX_SINGLE_PUT_BYTES).max(MAX_R2_MEDIA_BYTES),
});

export const resumeR2MultipartUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => multipartResumeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const tier = await assertR2UploadWithinPlan(context, data.size);
    if (tier !== "studio_vip") throw new Error("Only active Studio VIP accounts can resume uploads larger than 5 GB.");
    if (!isValidR2PostObjectKey(context.userId, data.key)) throw new Error("Invalid media object key.");

    const { client, bucket } = getR2MediaConfig();
    const listed = await client.send(new ListPartsCommand({
      Bucket: bucket,
      Key: data.key,
      UploadId: data.uploadId,
    }));
    if (listed.IsTruncated) throw new Error("R2 returned an incomplete multipart part listing. Retry resume.");

    const expectedParts = Math.ceil(data.size / R2_MULTIPART_PART_BYTES);
    const uploaded = (listed.Parts ?? [])
      .filter((part) => typeof part.PartNumber === "number" && typeof part.ETag === "string")
      .sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));
    if (uploaded.some((part, index) => {
      const number = part.PartNumber ?? 0;
      const expectedSize = number === expectedParts
        ? data.size - (expectedParts - 1) * R2_MULTIPART_PART_BYTES
        : R2_MULTIPART_PART_BYTES;
      return number < 1 || number > expectedParts || (index > 0 && uploaded[index - 1].PartNumber === number) || part.Size !== expectedSize;
    })) {
      throw new Error("The saved multipart upload contains unexpected part data and cannot be resumed safely.");
    }

    const uploadedPartNumbers = new Set(uploaded.map((part) => part.PartNumber!));
    const missingParts = await Promise.all(
      Array.from({ length: expectedParts }, async (_, index) => index + 1)
        .filter((partNumber) => !uploadedPartNumbers.has(partNumber))
        .map(async (partNumber) => ({
          partNumber,
          url: await getSignedUrl(client, new UploadPartCommand({
            Bucket: bucket,
            Key: data.key,
            UploadId: data.uploadId,
            PartNumber: partNumber,
          }), { expiresIn: 3600 }),
        })),
    );

    return {
      provider: "r2" as const,
      key: data.key,
      uploadId: data.uploadId,
      partSize: R2_MULTIPART_PART_BYTES,
      uploadedParts: uploaded.map((part) => ({ partNumber: part.PartNumber!, size: part.Size ?? 0 })),
      parts: missingParts,
      expiresInSeconds: 3600,
    };
  });

const multipartCompleteSchema = z.object({
  key: z.string().min(1).max(512),
  uploadId: z.string().min(1).max(512),
  contentType: mediaTypeSchema,
  size: z.number().int().gt(MAX_SINGLE_PUT_BYTES).max(MAX_R2_MEDIA_BYTES),
});

export const completeR2MultipartUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => multipartCompleteSchema.parse(input))
  .handler(async ({ data, context }) => {
    const tier = await assertR2UploadWithinPlan(context, data.size);
    if (tier !== "studio_vip") throw new Error("Only active Studio VIP accounts can complete uploads larger than 5 GB.");
    if (!isValidR2PostObjectKey(context.userId, data.key)) {
      throw new Error("Invalid media object key.");
    }
    const { client, bucket } = getR2MediaConfig();
    const listed = await client.send(new ListPartsCommand({
      Bucket: bucket,
      Key: data.key,
      UploadId: data.uploadId,
    }));
    const uploadedParts = (listed.Parts ?? []).filter((part) =>
      typeof part.PartNumber === "number" && typeof part.ETag === "string"
    );
    const expectedParts = Math.ceil(data.size / R2_MULTIPART_PART_BYTES);
    const uploadedBytes = uploadedParts.reduce((sum, part) => sum + (part.Size ?? 0), 0);
    if (
      listed.IsTruncated ||
      uploadedParts.length !== expectedParts ||
      uploadedBytes !== data.size ||
      uploadedParts.some((part, index) => part.PartNumber !== index + 1)
    ) {
      throw new Error("Multipart upload is incomplete or has an unexpected size.");
    }

    await client.send(new CompleteMultipartUploadCommand({
      Bucket: bucket,
      Key: data.key,
      UploadId: data.uploadId,
      MultipartUpload: {
        Parts: uploadedParts.map((part) => ({
          PartNumber: part.PartNumber!,
          ETag: part.ETag!,
        })),
      },
    }));

    const object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: data.key }));
    if (!isVerifiedR2Upload({
      ownerId: context.userId,
      contentType: data.contentType,
      size: data.size,
    }, object)) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key }));
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error("Completed media failed server-side verification.");
    }
    const { error: storageCompletionError } = await (context.supabase as any).rpc("complete_account_storage_upload", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key, p_actual_bytes: object.ContentLength ?? data.size,
    });
    if (storageCompletionError) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).catch(() => undefined);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(storageCompletionError.message || "Could not update account storage usage.");
    }
    const { error: completionError } = await (context.supabase as any).rpc("complete_daily_media_upload", { p_object_key: data.key });
    if (completionError) {
      const deleted = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key }))
        .then(() => true).catch(() => false);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      if (deleted) await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(completionError.message || "Could not finalize daily upload allowance.");
    }
    return {
      provider: "r2" as const,
      key: data.key,
      contentType: data.contentType,
      size: object.ContentLength,
      verified: true as const,
    };
  });

const abortMultipartSchema = z.object({
  key: z.string().min(1).max(512),
  uploadId: z.string().min(1).max(512),
});

export const abortR2MultipartUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => abortMultipartSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!isValidR2PostObjectKey(context.userId, data.key)) {
      throw new Error("Invalid media object key.");
    }
    const { client, bucket } = getR2MediaConfig();
    await client.send(new AbortMultipartUploadCommand({
      Bucket: bucket,
      Key: data.key,
      UploadId: data.uploadId,
    }));
    await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key });
    await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key });
    return { aborted: true as const };
  });



const releaseUploadSchema = z.object({ key: z.string().min(1).max(512) });

export const releaseR2MediaUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => releaseUploadSchema.parse(input))
  .handler(async ({ data, context }) => {
    const prefix = `${context.userId}/posts/`;
    if (!data.key.startsWith(prefix) || data.key.includes("..")) {
      throw new Error("Invalid media upload key.");
    }
    const { client, bucket } = getR2MediaConfig();
    const deleted = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key }))
      .then(() => true).catch(() => false);
    await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key });
    await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key });
    if (deleted) await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key });
    return { released: true as const };
  });

const playbackInputSchema = z.object({
  postId: z.string().uuid(),
  asset: z.enum(["media", "thumbnail"]),
});

export const createR2MediaPlaybackUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => playbackInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    // Query through the caller's Supabase session so existing RLS policies apply.
    const { data: post, error } = await (context.supabase as any)
      .from("user_media_posts")
      .select("id, user_id, audience, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key")
      .eq("id", data.postId)
      .maybeSingle();

    if (error || !post) throw new Error("Media post is unavailable.");

    // A row is returned only when this caller satisfies the table's RLS SELECT policy.
    // This preserves owner, public, and active-subscriber access rules in one place.

    const provider = data.asset === "media"
      ? post.media_storage_provider
      : post.thumbnail_storage_provider;
    const key = data.asset === "media"
      ? post.media_storage_key
      : post.thumbnail_storage_key;

    if (provider !== "r2" || typeof key !== "string" || !isValidR2PostObjectKey(post.user_id, key)) {
      throw new Error("R2 media reference is invalid.");
    }

    const { client, bucket } = getR2MediaConfig();
    try {
      // Confirm the object exists before returning a URL that would leave the
      // browser's video element waiting forever when the stored key is stale.
      await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      const errorName = (error as { name?: string })?.name || "UnknownError";
      console.warn("NEXORA R2 playback HEAD check failed", { postId: data.postId, asset: data.asset, status: status ?? null, errorName });
      if (status === 404 || errorName === "NotFound") {
        throw new Error("The media file is missing from R2 (HTTP 404). Re-upload this video to restore playback.");
      }
      throw new Error(`R2 could not verify this media file${status ? ` (HTTP ${status})` : ""}. Check storage access and try again.`);
    }
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 900 },
    );
    return { url, expiresInSeconds: 900 };
  });


const cleanupInputSchema = z.object({
  keys: z.array(z.string().min(1).max(512)).min(1).max(2),
});

export const cleanupR2MediaObjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => cleanupInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const prefix = `${context.userId}/posts/`;
    if (data.keys.some((key) => !key.startsWith(prefix) || key.includes(".."))) {
      throw new Error("Invalid media cleanup key.");
    }
    const { client, bucket } = getR2MediaConfig();
    await Promise.all(data.keys.map(async (Key) => {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
      // Only outstanding reservations are released. Completed uploads still count for the day.
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: Key });
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: Key });
      await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: Key });
    }));
    return { deleted: data.keys.length };
  });



const syncStorageInputSchema = z.object({});
export const syncMyR2StorageUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => syncStorageInputSchema.parse(input))
  .handler(async ({ context }) => {
    const { client, bucket } = getR2MediaConfig();
    let continuationToken: string | undefined;
    do {
      const listed = await client.send(new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: `${context.userId}/posts/`,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }));
      for (const entry of listed.Contents ?? []) {
        const key = entry.Key;
        if (!key || !isValidR2PostObjectKey(context.userId, key)) continue;
        const size = entry.Size;
        if (typeof size !== "number" || size <= 0) continue;
        const { error: registerError } = await (context.supabase as any).rpc("register_legacy_r2_storage_object", {
          p_object_key: key, p_bytes: size,
        });
        if (registerError) throw new Error(registerError.message || "Could not reconcile existing R2 storage.");
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    const { data: usage, error: usageError } = await (context.supabase as any).rpc("get_my_account_storage_usage");
    if (usageError) throw new Error(usageError.message || "Could not load account storage usage.");
    return usage;
  });

function createPublicSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured.");

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(
          typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
        );
        if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        if ((key.startsWith("sb_publishable_") || key.startsWith("sb_secret_")) && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export const createPublicR2MediaPlaybackUrl = createServerFn({ method: "POST" })
  .validator((input: unknown) => playbackInputSchema.parse(input))
  .handler(async ({ data }) => {
    // Anonymous callers may receive URLs only for posts explicitly marked public.
    const publicSupabase = createPublicSupabaseClient();
    const { data: post, error } = await (publicSupabase as any)
      .from("user_media_posts")
      .select("id, user_id, audience, media_storage_provider, media_storage_key, thumbnail_storage_provider, thumbnail_storage_key")
      .eq("id", data.postId)
      .eq("audience", "public")
      .maybeSingle();

    if (error || !post) throw new Error("Public media post is unavailable.");

    const provider = data.asset === "media"
      ? post.media_storage_provider
      : post.thumbnail_storage_provider;
    const key = data.asset === "media"
      ? post.media_storage_key
      : post.thumbnail_storage_key;

    if (provider !== "r2" || typeof key !== "string" || !isValidR2PostObjectKey(post.user_id, key)) {
      throw new Error("Public R2 media reference is invalid.");
    }

    const { client, bucket } = getR2MediaConfig();
    try {
      // Confirm the object exists before returning a URL that would leave the
      // browser's video element waiting forever when the stored key is stale.
      await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      const errorName = (error as { name?: string })?.name || "UnknownError";
      console.warn("NEXORA R2 playback HEAD check failed", { postId: data.postId, asset: data.asset, status: status ?? null, errorName });
      if (status === 404 || errorName === "NotFound") {
        throw new Error("The media file is missing from R2 (HTTP 404). Re-upload this video to restore playback.");
      }
      throw new Error(`R2 could not verify this media file${status ? ` (HTTP ${status})` : ""}. Check storage access and try again.`);
    }
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 900 },
    );
    return { url, expiresInSeconds: 900 };
  });


// Channel uploads use a separate namespace and the same authenticated quota controls as creator media.
const CHANNEL_MEDIA_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
} as const;

const channelMediaTypeSchema = z.enum([
  "image/jpeg", "image/png", "image/webp", "image/avif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg",
]);

async function assertCanPostChannelMedia(context: { supabase: any; userId: string }, channelId: string) {
  const { data: channel, error } = await context.supabase
    .from("channels")
    .select("id,owner_id,allow_member_replies")
    .eq("id", channelId)
    .maybeSingle();
  if (error || !channel) throw new Error("Channel is unavailable.");
  if (channel.owner_id === context.userId) return;
  const { data: member, error: memberError } = await context.supabase
    .from("channel_members")
    .select("role")
    .eq("channel_id", channelId)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (memberError || !member) throw new Error("Join this channel before uploading media.");
  if (member.role !== "moderator" && !channel.allow_member_replies) {
    throw new Error("The creator has turned off member replies.");
  }
}

const channelUploadInputSchema = z.object({
  channelId: z.string().uuid(),
  contentType: channelMediaTypeSchema,
  size: z.number().int().positive().max(MAX_SINGLE_PUT_BYTES),
});

export const createR2ChannelMediaUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => channelUploadInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertR2UploadWithinPlan(context, data.size);
    await assertCanPostChannelMedia(context as { supabase: any; userId: string }, data.channelId);
    const { client, bucket } = getR2MediaConfig();
    const key = `${context.userId}/channels/${crypto.randomUUID()}.${CHANNEL_MEDIA_TYPES[data.contentType]}`;
    const { error: storageError } = await (context.supabase as any).rpc("reserve_account_storage", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key, p_bytes: data.size,
    });
    if (storageError) throw new Error(storageError.message || "Your account storage limit has been reached.");
    const { error: dailyError } = await (context.supabase as any).rpc("reserve_daily_media_upload", { p_object_key: key, p_provider: "r2" });
    if (dailyError) {
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key });
      throw new Error(dailyError.message || "Daily media upload limit reached.");
    }
    try {
      const uploadUrl = await getSignedUrl(client, new PutObjectCommand({
        Bucket: bucket, Key: key, ContentType: data.contentType,
      }), { expiresIn: 300 });
      return {
        provider: "r2" as const, key, uploadUrl, contentType: data.contentType,
        uploadHeaders: { "Content-Type": data.contentType }, expiresInSeconds: 300,
      };
    } catch (error) {
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: key }).catch(() => undefined);
      throw error;
    }
  });

const verifyChannelUploadSchema = z.object({
  key: z.string().min(1).max(512),
  contentType: channelMediaTypeSchema,
  size: z.number().int().positive().max(MAX_SINGLE_PUT_BYTES),
});

export const verifyR2ChannelMediaUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => verifyChannelUploadSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertR2UploadWithinPlan(context, data.size);
    if (!isValidR2ChannelObjectKey(context.userId, data.key)) throw new Error("Invalid channel media object key.");
    const { client, bucket } = getR2MediaConfig();
    const object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: data.key }));
    if (!isVerifiedR2Upload({ ownerId: context.userId, contentType: data.contentType, size: data.size }, object)) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).catch(() => undefined);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error("Uploaded channel media failed server-side verification.");
    }
    const { error: storageError } = await (context.supabase as any).rpc("complete_account_storage_upload", {
      p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key, p_actual_bytes: object.ContentLength ?? data.size,
    });
    if (storageError) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).catch(() => undefined);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(storageError.message || "Could not update account storage usage.");
    }
    const { error: dailyError } = await (context.supabase as any).rpc("complete_daily_media_upload", { p_object_key: data.key });
    if (dailyError) {
      const deleted = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).then(() => true).catch(() => false);
      await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key }).catch(() => undefined);
      if (deleted) await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key }).catch(() => undefined);
      throw new Error(dailyError.message || "Could not finalize daily upload allowance.");
    }
    return { provider: "r2" as const, key: data.key, contentType: data.contentType, size: object.ContentLength, verified: true as const };
  });

const releaseChannelUploadSchema = z.object({ key: z.string().min(1).max(512) });

export const releaseR2ChannelMediaUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => releaseChannelUploadSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!isValidR2ChannelObjectKey(context.userId, data.key)) throw new Error("Invalid channel media object key.");
    // A private SECURITY DEFINER check still detects published messages after their sender leaves the channel.
    const { data: referenced, error: referenceError } = await (context.supabase as any)
      .rpc("is_channel_media_key_referenced", { p_object_key: data.key });
    if (referenceError) throw new Error("Could not verify whether this upload is already published.");
    if (referenced) throw new Error("Published channel media cannot be released as an abandoned upload.");
    const { client, bucket } = getR2MediaConfig();
    const deleted = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: data.key })).then(() => true).catch(() => false);
    await (context.supabase as any).rpc("release_daily_media_upload", { p_object_key: data.key });
    await (context.supabase as any).rpc("release_account_storage_reservation", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key });
    if (deleted) await (context.supabase as any).rpc("release_account_storage_object", { p_provider: "r2", p_bucket_id: "nexora-media", p_object_key: data.key });
    return { released: true as const };
  });

const channelPlaybackSchema = z.object({ messageIds: z.array(z.string().uuid()).min(1).max(50) });

export const createR2ChannelMediaPlaybackUrls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => channelPlaybackSchema.parse(input))
  .handler(async ({ data, context }) => {
    // RLS on channel_messages is the access-control boundary: private-channel non-members return no rows.
    const { data: messages, error } = await (context.supabase as any)
      .from("channel_messages")
      .select("id,sender_id,media_storage_provider,media_storage_key,media_content_type,media_type")
      .in("id", data.messageIds)
      .not("media_storage_key", "is", null);
    if (error) throw new Error("Channel media access could not be checked.");
    const { client, bucket } = getR2MediaConfig();
    const media = await Promise.all((messages ?? []).map(async (message: any) => {
      const key = message.media_storage_key;
      if (message.media_storage_provider !== "r2" || typeof key !== "string" || !isValidR2ChannelObjectKey(message.sender_id, key)) {
        throw new Error("Channel media reference is invalid.");
      }
      try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      } catch {
        return { messageId: message.id, url: null, mediaType: message.media_type, contentType: message.media_content_type };
      }
      const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 900 });
      return { messageId: message.id, url, mediaType: message.media_type, contentType: message.media_content_type };
    }));
    return { media, expiresInSeconds: 900 };
  });


export const createPublicR2ChannelMediaPlaybackUrls = createServerFn({ method: "POST" })
  .validator((input: unknown) => channelPlaybackSchema.parse(input))
  .handler(async ({ data }) => {
    // Anonymous RLS can return only messages from public channels.
    const publicSupabase = createPublicSupabaseClient();
    const { data: messages, error } = await (publicSupabase as any)
      .from("channel_messages")
      .select("id,sender_id,media_storage_provider,media_storage_key,media_content_type,media_type")
      .in("id", data.messageIds)
      .not("media_storage_key", "is", null);
    if (error) throw new Error("Public channel media access could not be checked.");
    const { client, bucket } = getR2MediaConfig();
    const media = await Promise.all((messages ?? []).map(async (message: any) => {
      const key = message.media_storage_key;
      if (message.media_storage_provider !== "r2" || typeof key !== "string" || !isValidR2ChannelObjectKey(message.sender_id, key)) {
        throw new Error("Public channel media reference is invalid.");
      }
      try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      } catch {
        return { messageId: message.id, url: null, mediaType: message.media_type, contentType: message.media_content_type };
      }
      const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 900 });
      return { messageId: message.id, url, mediaType: message.media_type, contentType: message.media_content_type };
    }));
    return { media, expiresInSeconds: 900 };
  });
