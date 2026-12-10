import { abortR2MultipartUpload, completeR2MultipartUpload, createR2MediaUploadUrl, createR2MultipartUpload, releaseR2MediaUpload, verifyR2MediaUpload } from "@/lib/r2-media.functions";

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

export async function uploadFileInParts(
  file: Blob,
  parts: Array<{ partNumber: number; url: string }>,
  partSize: number,
  onProgress: (loaded: number, total: number) => void,
): Promise<void> {
  const loadedByPart = new Array(parts.length).fill(0);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < parts.length) {
      const index = nextIndex++;
      const part = parts[index];
      const start = index * partSize;
      const chunk = file.slice(start, Math.min(file.size, start + partSize));
      await uploadFileWithProgress(part.url, chunk, {}, (loaded) => {
        loadedByPart[index] = loaded;
        onProgress(loadedByPart.reduce((sum, value) => sum + value, 0), file.size);
      });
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

  const multipart = await createR2MultipartUpload({
    data: { contentType, size: file.size },
  });
  try {
    await uploadFileInParts(file, multipart.parts, multipart.partSize, onProgress);
    const completed = await completeR2MultipartUpload({
      data: {
        key: multipart.key,
        uploadId: multipart.uploadId,
        contentType,
        size: file.size,
      },
    });
    if (!completed.verified) throw new Error("R2 multipart upload could not be verified.");
    return completed;
  } catch (error) {
    await abortR2MultipartUpload({
      data: { key: multipart.key, uploadId: multipart.uploadId },
    }).catch(() => undefined);
    throw error;
  }
}
