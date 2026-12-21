export type MultipartUploadFileIdentity = Pick<File, "name" | "size" | "lastModified" | "type">;

export type MultipartUploadSession = {
  key: string;
  uploadId: string;
  partSize: number;
  contentType: string;
  size: number;
  fileName: string;
  lastModified: number;
};

const STORAGE_PREFIX = "nexora:r2-multipart:";

function storageKey(file: MultipartUploadFileIdentity): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(file.name)}:${file.size}:${file.lastModified}:${encodeURIComponent(file.type)}`;
}

export function getMultipartUploadSession(file: MultipartUploadFileIdentity): MultipartUploadSession | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(file));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<MultipartUploadSession>;
    if (
      typeof value.key !== "string" ||
      typeof value.uploadId !== "string" ||
      typeof value.partSize !== "number" ||
      typeof value.contentType !== "string" ||
      typeof value.size !== "number" ||
      typeof value.fileName !== "string" ||
      typeof value.lastModified !== "number" ||
      value.fileName !== file.name ||
      value.size !== file.size ||
      value.lastModified !== file.lastModified ||
      value.contentType !== file.type
    ) return null;
    return value as MultipartUploadSession;
  } catch {
    return null;
  }
}

export function saveMultipartUploadSession(session: MultipartUploadSession): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey({
      name: session.fileName,
      size: session.size,
      lastModified: session.lastModified,
      type: session.contentType,
    }), JSON.stringify(session));
  } catch {
    // Storage can be disabled or full; upload remains available for this session.
  }
}

export function clearMultipartUploadSession(file: MultipartUploadFileIdentity): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(storageKey(file));
  } catch {
    // Ignore storage cleanup failures; the server-side upload remains authoritative.
  }
}
