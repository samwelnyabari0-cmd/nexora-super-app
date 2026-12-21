import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearMultipartUploadSession,
  getMultipartUploadSession,
  saveMultipartUploadSession,
  type MultipartUploadSession,
} from "./multipart-upload-session";

const session: MultipartUploadSession = {
  key: "owner/posts/video.mp4",
  uploadId: "upload-123",
  partSize: 64 * 1024 * 1024,
  contentType: "video/mp4",
  size: 6 * 1024 ** 3,
  fileName: "video.mp4",
  lastModified: 12345,
};

describe("multipart upload session persistence", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("persists an upload session so a selected file can resume after reload", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });

    saveMultipartUploadSession(session);
    expect(getMultipartUploadSession({
      name: "video.mp4", size: 6 * 1024 ** 3, lastModified: 12345, type: "video/mp4",
    })).toEqual(session);
  });

  it("does not reuse a session when the selected file metadata differs", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });

    saveMultipartUploadSession(session);
    expect(getMultipartUploadSession({
      name: "different.mp4", size: session.size, lastModified: session.lastModified, type: session.contentType,
    })).toBeNull();
  });

  it("removes the saved session after successful completion", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });

    saveMultipartUploadSession(session);
    clearMultipartUploadSession({
      name: "video.mp4", size: session.size, lastModified: session.lastModified, type: session.contentType,
    });
    expect(getMultipartUploadSession({
      name: "video.mp4", size: session.size, lastModified: session.lastModified, type: session.contentType,
    })).toBeNull();
  });
});
