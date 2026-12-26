import { describe, expect, it } from "vitest";
import { buildOfflinePostAttachments } from "./offline-post-attachments";

describe("offline post attachments", () => {
  it("creates account-scoped upload records and multi-media row paths", () => {
    const result = buildOfflinePostAttachments({
      ownerId: "user-1",
      postId: "post-1",
      mediaFiles: [
        new File(["photo"], "photo.jpg", { type: "image/jpeg" }),
        new File(["clip"], "clip.mp4", { type: "video/mp4" }),
      ],
      createId: (() => { let n = 0; return () => `blob-${++n}`; })(),
      slideFrameRatios: ["4:5", "9:16"],
      focalPoints: [{ x: 42, y: 55 }, { x: 50, y: 40 }],
      zooms: [1.2, 1],
    });

    expect(result.mediaPaths).toEqual([
      "user-1/posts/post-1/media-0-blob-1.jpg",
      "user-1/posts/post-1/media-1-blob-2.mp4",
    ]);
    expect(result.mediaUrl).toBe(JSON.stringify(result.mediaPaths));
    expect(result.thumbnailPath).toBe(result.mediaPaths[0]);
    expect(result.blobs.map((item) => item.bucket)).toEqual(["post-media", "post-media"]);
    expect(result.blobs.map((item) => item.size)).toEqual([5, 4]);
    expect(result.mediaItems[1]).toMatchObject({ position: 1, frame_ratio: "9:16", focal_x: 50, focal_y: 40, storage_path: result.mediaPaths[1] });
  });

  it("queues an explicit cover separately and uses it as the thumbnail", () => {
    const result = buildOfflinePostAttachments({
      ownerId: "user-1",
      postId: "post-2",
      mediaFiles: [new File(["clip"], "clip.mp4", { type: "video/mp4" })],
      cover: new File(["cover"], "cover.png", { type: "image/png" }),
      createId: (() => { let n = 0; return () => `id-${++n}`; })(),
    });

    expect(result.thumbnailPath).toBe("user-1/posts/post-2/cover-id-2.png");
    expect(result.blobs).toHaveLength(2);
    expect(result.blobs[1].path).toBe(result.thumbnailPath);
  });

  it("supports text-only posts without inventing an attachment", () => {
    const result = buildOfflinePostAttachments({ ownerId: "user-1", postId: "post-3", mediaFiles: [] });
    expect(result).toMatchObject({ mediaPaths: [], mediaUrl: null, thumbnailPath: null, mediaItems: [], blobs: [] });
  });
});
