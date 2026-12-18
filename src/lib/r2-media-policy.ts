type R2UploadExpectation = {
  ownerId: string;
  contentType: string;
  size: number;
};

type R2HeadObject = {
  ContentLength?: number;
  ContentType?: string;
};

export function isValidR2PostObjectKey(ownerId: string, key: string): boolean {
  return key.startsWith(`${ownerId}/posts/`) && !key.includes("..");
}

export function isVerifiedR2Upload(
  expected: R2UploadExpectation,
  object: R2HeadObject,
): boolean {
  // Ownership is enforced by isValidR2PostObjectKey before this check.
  // Avoid requiring custom x-amz metadata headers from browser uploads.
  return (
    object.ContentLength === expected.size &&
    object.ContentType === expected.contentType
  );
}

/** Channel media objects live in a separate owner-scoped namespace from post media. */
export function isValidR2ChannelObjectKey(ownerId: string, key: string): boolean {
  const prefix = `${ownerId}/channels/`;
  const fileName = key.startsWith(prefix) ? key.slice(prefix.length) : "";
  return Boolean(fileName) && !fileName.includes("/") && !fileName.includes("..") && /^[a-f0-9-]+\\.(jpg|png|webp|avif|mp4|webm|mov|ogg|mp3|m4a)$/.test(fileName);
}
