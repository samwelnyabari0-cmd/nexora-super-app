import type { OfflineActionBlob } from "./offline-storage";

type OfflinePostAttachmentInput = {
  ownerId: string;
  postId: string;
  mediaFiles: Blob[];
  cover?: Blob | null;
  coverSlideIndex?: number;
  frameRatio?: string;
  slideFrameRatios?: string[];
  focalPoints?: Array<{ x: number; y: number }>;
  zooms?: number[];
  createId?: () => string;
};

function extensionFor(blob: Blob): string {
  const extension = blob.type.split(";")[0].split("/")[1]?.replace(/[^a-z0-9]/gi, "");
  if (extension === "jpeg") return "jpg";
  return extension || "bin";
}

/** Build stable Supabase storage paths and IndexedDB blob records for an offline post. */
export function buildOfflinePostAttachments({
  ownerId,
  postId,
  mediaFiles,
  cover,
  coverSlideIndex = 0,
  frameRatio = "original",
  slideFrameRatios = [],
  focalPoints = [],
  zooms = [],
  createId = () => crypto.randomUUID(),
}: OfflinePostAttachmentInput): {
  mediaPaths: string[];
  mediaUrl: string | null;
  thumbnailPath: string | null;
  mediaItems: Array<Record<string, unknown>>;
  blobs: OfflineActionBlob[];
} {
  const blobs: OfflineActionBlob[] = [];
  const mediaPaths = mediaFiles.map((file, index) => {
    const blobId = createId();
    const path = `${ownerId}/posts/${postId}/media-${index}-${blobId}.${extensionFor(file)}`;
    blobs.push({
      id: blobId,
      ownerId,
      blob: file,
      name: typeof File !== "undefined" && file instanceof File ? file.name : `media-${index}`,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      bucket: "post-media",
      path,
    });
    return path;
  });

  let coverPath: string | null = null;
  if (cover) {
    const blobId = createId();
    coverPath = `${ownerId}/posts/${postId}/cover-${blobId}.${extensionFor(cover)}`;
    blobs.push({
      id: blobId,
      ownerId,
      blob: cover,
      name: "post-cover",
      mimeType: cover.type || "image/jpeg",
      size: cover.size,
      bucket: "post-media",
      path: coverPath,
    });
  }

  const selectedMedia = mediaFiles[coverSlideIndex];
  const thumbnailPath = coverPath ?? (
    selectedMedia?.type.startsWith("image/") ? mediaPaths[coverSlideIndex] ?? null : null
  );
  const mediaItems = mediaFiles.map((file, index) => ({
    position: index,
    media_type: file.type || "application/octet-stream",
    frame_ratio: slideFrameRatios[index] ?? frameRatio,
    focal_x: focalPoints[index]?.x ?? 50,
    focal_y: focalPoints[index]?.y ?? 50,
    zoom: zooms[index] ?? 1,
    is_cover: index === coverSlideIndex,
    storage_provider: "supabase",
    storage_path: mediaPaths[index],
  }));

  return {
    mediaPaths,
    mediaUrl: mediaPaths.length > 1 ? JSON.stringify(mediaPaths) : mediaPaths[0] ?? null,
    thumbnailPath,
    mediaItems,
    blobs,
  };
}
