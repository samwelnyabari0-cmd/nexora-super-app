import { describe, expect, it } from "vitest";
import { buildOfflineCreatorDraftAttachments } from "./creator-draft-offline";

describe("offline creator draft attachments", () => {
  it("creates account-scoped upload records for every selected media file", () => {
    const result = buildOfflineCreatorDraftAttachments({
      ownerId: "user-1",
      draftId: "draft-1",
      mediaFiles: [new File(["photo"], "photo.jpg", { type: "image/jpeg" }), new File(["clip"], "clip.mp4", { type: "video/mp4" })],
      createId: (() => { let id = 0; return () => `stable-id-${++id}`; })(),
    });

    expect(result.mediaPaths).toEqual([
      "user-1/draft-1/media-0-stable-id-1.jpg",
      "user-1/draft-1/media-1-stable-id-2.mp4",
    ]);
    expect(result.blobs).toHaveLength(2);
    expect(result.blobs.every((item) => item.ownerId === "user-1" && item.bucket === "creator-drafts")).toBe(true);
    expect(result.blobs.map((item) => item.size)).toEqual([5, 4]);
  });

  it("includes the cover image in the same durable queue and exposes its storage path", () => {
    const result = buildOfflineCreatorDraftAttachments({
      ownerId: "user-1",
      draftId: "draft-2",
      mediaFiles: [],
      cover: new File(["cover"], "cover.png", { type: "image/png" }),
      createId: () => "cover-id",
    });

    expect(result.mediaPaths).toEqual([]);
    expect(result.coverPath).toBe("user-1/draft-2/cover-cover-id.png");
    expect(result.blobs).toHaveLength(1);
    expect(result.blobs[0].path).toBe(result.coverPath);
  });

  it("returns no upload records when there are no local media blobs", () => {
    expect(buildOfflineCreatorDraftAttachments({
      ownerId: "user-1",
      draftId: "draft-3",
      mediaFiles: [],
      createId: () => "unused",
    })).toEqual({ mediaPaths: [], coverPath: null, blobs: [] });
  });
});
