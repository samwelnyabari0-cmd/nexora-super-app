import type { OfflineActionBlob } from "./offline-storage";

type OfflineCreatorDraftAttachmentInput = {
  ownerId: string;
  draftId: string;
  mediaFiles: Blob[];
  cover?: Blob | null;
  createId?: () => string;
};

function extensionFor(blob: Blob): string {
  const mimeExtension = blob.type.split(";")[0].split("/")[1]?.replace(/[^a-z0-9]/gi, "");
  if (mimeExtension === "jpeg") return "jpg";
  return mimeExtension || "bin";
}

/** Prepare IndexedDB-backed blobs for the shared offline action queue. */
export function buildOfflineCreatorDraftAttachments({
  ownerId,
  draftId,
  mediaFiles,
  cover,
  createId = () => crypto.randomUUID(),
}: OfflineCreatorDraftAttachmentInput): {
  mediaPaths: string[];
  coverPath: string | null;
  blobs: OfflineActionBlob[];
} {
  const blobs: OfflineActionBlob[] = [];
  const mediaPaths = mediaFiles.map((file, index) => {
    const blobId = createId();
    const path = `${ownerId}/${draftId}/media-${index}-${blobId}.${extensionFor(file)}`;
    blobs.push({
      id: blobId,
      ownerId,
      blob: file,
      name: `media-${index}`,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      bucket: "creator-drafts",
      path,
    });
    return path;
  });
  let coverPath: string | null = null;
  if (cover) {
    const blobId = createId();
    coverPath = `${ownerId}/${draftId}/cover-${blobId}.${extensionFor(cover)}`;
    blobs.push({
      id: blobId,
      ownerId,
      blob: cover,
      name: "cover",
      mimeType: cover.type || "application/octet-stream",
      size: cover.size,
      bucket: "creator-drafts",
      path: coverPath,
    });
  }
  return { mediaPaths, coverPath, blobs };
}
