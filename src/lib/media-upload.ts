import { completeR2MultipartUpload, createR2MediaUploadUrl, createR2MultipartUpload, resumeR2MultipartUpload, releaseR2MediaUpload, verifyR2MediaUpload, createR2ChannelMediaUploadUrl, releaseR2ChannelMediaUpload, verifyR2ChannelMediaUpload } from "@/lib/r2-media.functions";
import { clearMultipartUploadSession, getMultipartUploadSession, saveMultipartUploadSession } from "@/lib/multipart-upload-session";

export function uploadFileWithProgress(
  url: string,
  file: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value));
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    });
    request.addEventListener("load", () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
        return;
      }

      const responseDetail = request.responseText
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 180);
      const status = [request.status, request.statusText].filter(Boolean).join(" ");
      reject(new Error(
        `Storage upload rejected (${status || "unknown HTTP status"})${responseDetail ? `: ${responseDetail}` : ""}.`,
      ));
    });
    request.addEventListener("error", () => {
      // A presigned URL contains temporary credentials in its query string.
      // Report only its hostname and the header names supplied by the app.
      let targetHost = "unknown";
      try {
        targetHost = new URL(url).hostname;
      } catch {
        // Keep the diagnostic safe if the URL cannot be parsed.
      }
      const requestHeaderNames = Object.keys(headers);
      const diagnostic = {
        status: request.status,
        statusText: request.statusText,
        readyState: request.readyState,
        targetHost,
        requestHeaderNames,
      };
      console.error("Media upload transport error", diagnostic);
      reject(new Error(
        `Network/CORS failure while contacting storage (status ${request.status || 0}, readyState ${request.readyState}). Target host: ${targetHost}. Upload header names: ${requestHeaderNames.join(", ") || "none"}. The browser could not complete the upload request.`,
      ));
    });
    request.addEventListener("abort", () => reject(new Error("Media upload was cancelled.")));
    request.addEventListener("timeout", () => reject(new Error("Storage upload timed out. Please retry on a stable connection.")));
    request.send(file);
  });
}


const MAX_SINGLE_R2_PUT_BYTES = 5 * 1024 ** 3;
type R2MediaContentType =
  | "video/mp4" | "video/webm" | "video/quicktime" | "video/x-matroska"
  | "image/jpeg" | "image/png" | "image/webp" | "image/avif";

const MULTIPART_PART_MAX_ATTEMPTS = 4;

function isRetryableMultipartError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const statusMatch = message.match(/\((\d{3})/);
  if (!statusMatch) return true;
  const status = Number(statusMatch[1]);
  return status === 408 || status === 429 || status >= 500;
}

const waitForMultipartRetry = (attempt: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, Math.min(8000, 500 * 2 ** (attempt - 1))));

export async function uploadFileInParts(
  file: Blob,
  parts: Array<{ partNumber: number; url: string }>,
  partSize: number,
  onProgress: (loaded: number, total: number) => void,
  alreadyUploadedParts: Array<{ partNumber: number; size: number }> = [],
): Promise<void> {
  const loadedByPart = new Array(parts.length).fill(0);
  const previouslyUploadedBytes = alreadyUploadedParts.reduce((sum, part) => sum + part.size, 0);
  const reportProgress = () => onProgress(
    previouslyUploadedBytes + loadedByPart.reduce((sum, value) => sum + value, 0),
    file.size,
  );
  reportProgress();
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < parts.length) {
      const index = nextIndex++;
      const part = parts[index];
      const start = (part.partNumber - 1) * partSize;
      const chunk = file.slice(start, Math.min(file.size, start + partSize));
      let lastError: unknown;
      for (let attempt = 1; attempt <= MULTIPART_PART_MAX_ATTEMPTS; attempt += 1) {
        loadedByPart[index] = 0;
        reportProgress();
        try {
          await uploadFileWithProgress(part.url, chunk, {}, (loaded) => {
            loadedByPart[index] = loaded;
            reportProgress();
          });
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          if (attempt === MULTIPART_PART_MAX_ATTEMPTS || !isRetryableMultipartError(error)) break;
          await waitForMultipartRetry(attempt);
        }
      }
      if (lastError) throw lastError;
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, parts.length) }, () => worker()));
}

export async function uploadR2MediaFile(
  file: File,
  onProgress: (loaded: number, total: number) => void,
) {
  const contentType = file.type as R2MediaContentType;
  if (file.size <= MAX_SINGLE_R2_PUT_BYTES) {
    const signed = await createR2MediaUploadUrl({
      data: { contentType, size: file.size },
    });
    try {
      await uploadFileWithProgress(signed.uploadUrl, file, signed.uploadHeaders, onProgress);
      const verified = await verifyR2MediaUpload({
        data: { key: signed.key, contentType, size: file.size },
      });
      if (!verified.verified) throw new Error("R2 upload could not be verified.");
      return verified;
    } catch (error) {
      await releaseR2MediaUpload({ data: { key: signed.key } }).catch(() => undefined);
      throw error;
    }
  }

  const savedSession = getMultipartUploadSession(file);
  let multipart: {
    key: string;
    uploadId: string;
    partSize: number;
    parts: Array<{ partNumber: number; url: string }>;
    uploadedParts: Array<{ partNumber: number; size: number }>;
  };

  if (savedSession) {
    const resumed = await resumeR2MultipartUpload({
      data: {
        key: savedSession.key,
        uploadId: savedSession.uploadId,
        contentType,
        size: file.size,
      },
    });
    multipart = resumed;
  } else {
    const created = await createR2MultipartUpload({
      data: { contentType, size: file.size },
    });
    multipart = { ...created, uploadedParts: [] };
    saveMultipartUploadSession({
      key: created.key,
      uploadId: created.uploadId,
      partSize: created.partSize,
      contentType,
      size: file.size,
      fileName: file.name,
      lastModified: file.lastModified,
    });
  }

  await uploadFileInParts(file, multipart.parts, multipart.partSize, onProgress, multipart.uploadedParts);
  const completed = await completeR2MultipartUpload({
    data: {
      key: multipart.key,
      uploadId: multipart.uploadId,
      contentType,
      size: file.size,
    },
  });
  if (!completed.verified) throw new Error("R2 multipart upload could not be verified.");
  clearMultipartUploadSession(file);
  return completed;
}

const CHANNEL_UPLOAD_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/avif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg",
]);

export type ChannelMediaType = "image" | "video" | "audio";
type ChannelMediaContentType = "image/jpeg" | "image/png" | "image/webp" | "image/avif" | "video/mp4" | "video/webm" | "video/quicktime" | "audio/webm" | "audio/mp4" | "audio/ogg" | "audio/mpeg";

export async function uploadR2ChannelMediaFile(
  channelId: string,
  file: File,
  onProgress: (loaded: number, total: number) => void,
) {
  const normalizedContentType = file.type.split(";")[0].trim().toLowerCase();
  if (!CHANNEL_UPLOAD_TYPES.has(normalizedContentType)) {
    throw new Error("This file format is not supported. Use JPG, PNG, WebP, AVIF, MP4, WebM, MOV, or a supported audio recording.");
  }
  if (file.size <= 0) throw new Error("The selected media file is empty.");
  const contentType = normalizedContentType as ChannelMediaContentType;
  const mediaType: ChannelMediaType = contentType.startsWith("image/")
    ? "image"
    : contentType.startsWith("video/") ? "video" : "audio";
  const signed = await createR2ChannelMediaUploadUrl({
    data: { channelId, contentType, size: file.size },
  });
  try {
    await uploadFileWithProgress(signed.uploadUrl, file, signed.uploadHeaders, onProgress);
    const verified = await verifyR2ChannelMediaUpload({
      data: { key: signed.key, contentType, size: file.size },
    });
    if (!verified.verified) throw new Error("Channel media upload could not be verified.");
    return { provider: "r2" as const, key: verified.key, contentType, mediaType, size: file.size };
  } catch (error) {
    await releaseR2ChannelMediaUpload({ data: { key: signed.key } }).catch(() => undefined);
    throw error;
  }
}

export async function releaseChannelMediaObject(key: string) {
  await releaseR2ChannelMediaUpload({ data: { key } });
}
