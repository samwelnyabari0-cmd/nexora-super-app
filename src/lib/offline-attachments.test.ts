import { describe, expect, it } from "vitest";
import { validateOfflineActionBlobs, type OfflineActionBlob } from "./offline-storage";
import { isRetryableOfflineSyncError } from "./offline-action-sync";

function blob(overrides: Partial<OfflineActionBlob> = {}): OfflineActionBlob {
  return {
    id: "blob-1",
    ownerId: "user-1",
    blob: new Blob(["attachment"], { type: "image/jpeg" }),
    name: "photo.jpg",
    mimeType: "image/jpeg",
    size: 10,
    bucket: "chat-media",
    path: "user-1/message-1/blob-1.jpg",
    ...overrides,
  };
}

describe("offline attachment enqueue integrity", () => {
  it("accepts a complete attachment owned by the queued account", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob()])).not.toThrow();
  });

  it("rejects a blob belonging to another account", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob({ ownerId: "user-2" })]))
      .toThrow(/owner/i);
  });

  it("rejects missing storage destinations before persisting the action", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob({ bucket: undefined, path: undefined })]))
      .toThrow(/destination/i);
  });

  it("rejects paths outside the owner's storage namespace", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob({ path: "user-2/message-1/photo.jpg" })]))
      .toThrow(/account path/i);
  });

  it("rejects duplicate blob identifiers in one action", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob(), blob()]))
      .toThrow(/duplicate/i);
  });
});

describe("offline attachment retry classification", () => {
  it("retries temporary storage service failures", () => {
    expect(isRetryableOfflineSyncError({ statusCode: "503", message: "Service Unavailable" }, true)).toBe(true);
    expect(isRetryableOfflineSyncError({ status: 429, message: "Too Many Requests" }, true)).toBe(true);
    expect(isRetryableOfflineSyncError({ statusCode: 408, message: "Request Timeout" }, true)).toBe(true);
  });

  it("does not retry permanent authorization or validation failures while online", () => {
    expect(isRetryableOfflineSyncError({ statusCode: "403", message: "Permission denied" }, true)).toBe(false);
    expect(isRetryableOfflineSyncError({ statusCode: "400", message: "Invalid object path" }, true)).toBe(false);
  });

  it("retries any interrupted request after connectivity is lost", () => {
    expect(isRetryableOfflineSyncError(new Error("Permission denied"), false)).toBe(true);
  });
});
