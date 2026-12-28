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
      .toThrow(/account-scoped storage path/i);
  });

  it("accepts a group storage path scoped to the same account", () => {
    expect(() => validateOfflineActionBlobs("user-1", [blob({ path: "groups/group-1/user-1/photo.jpg" })])).not.toThrow();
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

import { beforeEach, vi } from "vitest";
import { flushOfflineActionQueue } from "./offline-action-sync";
import { applyOfflineSocialAction } from "./offline-social-sync";
import type { OfflineAction } from "./offline-storage";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
  getBlob: vi.fn(),
  getReady: vi.fn(),
  update: vi.fn(),
  events: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: vi.fn(() => ({ upload: mocks.upload, list: mocks.list, remove: mocks.remove })) },
    rpc: mocks.rpc,
    from: vi.fn(() => ({
      insert: (row: unknown) => {
        mocks.events.push("insert");
        const result = mocks.insert(row);
        return Object.assign(result, {
          select: () => ({ single: () => result }),
        });
      },
    })),
  },
}));

vi.mock("./offline-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./offline-storage")>();
  return {
    ...actual,
    getOfflineActionBlob: mocks.getBlob,
    getReadyOfflineActions: mocks.getReady,
    updateOfflineAction: mocks.update,
    removeOfflineAction: mocks.remove,
  };
});

function messageAction(): OfflineAction {
  return {
    id: "action-1",
    ownerId: "user-1",
    kind: "message.direct",
    payload: { row: { recipient_id: "user-2", body: "Hello", media_path: "user-1/message-1/photo.jpg" } },
    blobIds: ["blob-1"],
    createdAt: 1,
    updatedAt: 1,
    attempts: 0,
    nextAttemptAt: 0,
    status: "pending",
  };
}

function storedBlob(overrides: Partial<OfflineActionBlob> = {}): OfflineActionBlob {
  return blob({
    id: "blob-1",
    path: "user-1/message-1/photo.jpg",
    blob: new Blob(["image-bytes"], { type: "image/jpeg" }),
    size: 11,
    ...overrides,
  });
}

describe("offline attachment replay integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.events.length = 0;
    mocks.getBlob.mockResolvedValue(storedBlob());
    mocks.list.mockResolvedValue({ data: [], error: null });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.upload.mockImplementation(async () => {
      mocks.events.push("upload");
      return { error: null };
    });
    mocks.insert.mockResolvedValue({ data: { id: "post-1" }, error: null });
    mocks.getReady.mockResolvedValue([messageAction()]);
    mocks.update.mockResolvedValue(undefined);
    mocks.remove.mockResolvedValue(undefined);
  });

  it("uploads the persisted attachment before inserting the server message", async () => {
    await applyOfflineSocialAction(messageAction());
    expect(mocks.events).toEqual(["upload", "insert"]);
  });

  it("reserves storage and daily upload allowance before uploading offline post media", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      id: "post-1",
      kind: "post.create",
      payload: { row: { caption: "Offline post", media_url: "user-1/posts/post-1/photo.jpg" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-1/photo.jpg",
      name: "photo.jpg",
      size: 11,
    }));
    await applyOfflineSocialAction(action);
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "reserve_daily_media_upload", {
      p_object_key: "user-1/posts/post-1/photo.jpg", p_provider: "supabase",
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "reserve_account_storage", {
      p_provider: "supabase", p_bucket_id: "post-media", p_object_key: "user-1/posts/post-1/photo.jpg", p_bytes: 11,
    });
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("complete_account_storage_upload", expect.objectContaining({
      p_bucket_id: "post-media", p_object_key: "user-1/posts/post-1/photo.jpg", p_actual_bytes: 11,
    }));
    expect(mocks.rpc).toHaveBeenCalledWith("complete_daily_media_upload", {
      p_object_key: "user-1/posts/post-1/photo.jpg", p_provider: "supabase",
    });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("keeps a post queued and preserves reservations after an ambiguous media upload failure", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      id: "post-failed",
      kind: "post.create",
      payload: { row: { caption: "Must not publish" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-failed/photo.jpg",
      name: "photo.jpg",
      size: 11,
    }));
    mocks.upload.mockResolvedValueOnce({ error: { statusCode: "503", message: "Service Unavailable" } });

    await expect(applyOfflineSocialAction(action)).rejects.toMatchObject({ statusCode: "503" });
    expect(mocks.insert).not.toHaveBeenCalled();
    // The server may have stored the bytes before the upload response was lost.
    // Keep reservations so replay can discover and finalize the object safely.
    expect(mocks.rpc).not.toHaveBeenCalledWith("release_account_storage_reservation", expect.anything());
    expect(mocks.rpc).not.toHaveBeenCalledWith("release_daily_media_upload", expect.anything());
  });

  it("does not upload or reserve quota again when the media object already exists", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      id: "post-existing",
      kind: "post.create",
      payload: { row: { caption: "Previously uploaded" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-existing/photo.jpg",
      name: "photo.jpg",
      size: 11,
    }));
    mocks.list.mockResolvedValueOnce({ data: [{ name: "photo.jpg" }], error: null });

    await applyOfflineSocialAction(action);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_daily_media_upload", {
      p_object_key: "user-1/posts/post-existing/photo.jpg", p_provider: "supabase",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_account_storage", {
      p_provider: "supabase", p_bucket_id: "post-media", p_object_key: "user-1/posts/post-existing/photo.jpg", p_bytes: 11,
    });
    expect(mocks.rpc).toHaveBeenCalledWith("complete_account_storage_upload", expect.objectContaining({
      p_bucket_id: "post-media", p_object_key: "user-1/posts/post-existing/photo.jpg", p_actual_bytes: 11,
    }));
    expect(mocks.rpc).toHaveBeenCalledWith("complete_daily_media_upload", {
      p_object_key: "user-1/posts/post-existing/photo.jpg", p_provider: "supabase",
    });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("preserves an uploaded object and completes quota accounting on retry after a finalization interruption", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      id: "post-interrupted",
      kind: "post.create",
      payload: { row: { caption: "Resume interrupted upload" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-interrupted/photo.jpg",
      name: "photo.jpg",
      size: 11,
    }));
    mocks.getBlob.mockResolvedValue(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-interrupted/photo.jpg",
      name: "photo.jpg",
      size: 11,
    }));
    mocks.list.mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [{ name: "photo.jpg" }], error: null });
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "complete_daily_media_upload" && mocks.rpc.mock.calls.filter(([called]) => called === name).length === 1) {
        return { error: { message: "temporary completion interruption", statusCode: "503" } };
      }
      return { error: null };
    });

    await expect(applyOfflineSocialAction(action)).rejects.toMatchObject({
      statusCode: "503",
    });
    expect(mocks.remove).not.toHaveBeenCalled();

    mocks.rpc.mockImplementation(async () => ({ error: null }));
    await expect(applyOfflineSocialAction(action)).resolves.toBeDefined();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("complete_account_storage_upload", expect.objectContaining({
      p_bucket_id: "post-media", p_object_key: "user-1/posts/post-interrupted/photo.jpg", p_actual_bytes: 11,
    }));
    expect(mocks.rpc).toHaveBeenCalledWith("complete_daily_media_upload", {
      p_object_key: "user-1/posts/post-interrupted/photo.jpg", p_provider: "supabase",
    });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("does not consume daily upload allowance for a cover image", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      id: "post-2",
      kind: "post.create",
      payload: { row: { caption: "Offline video post" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({
      bucket: "post-media",
      path: "user-1/posts/post-2/cover.jpg",
      name: "post-cover",
      size: 11,
    }));
    await applyOfflineSocialAction(action);
    expect(mocks.rpc).not.toHaveBeenCalledWith("reserve_daily_media_upload", expect.anything());
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_account_storage", expect.objectContaining({ p_bucket_id: "post-media" }));
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("replays group attachments through the same upload-before-insert contract", async () => {
    const action = {
      ...messageAction(),
      kind: "message.group" as const,
      payload: { row: { group_id: "group-1", body: "Hello group", media_path: "groups/group-1/user-1/photo.jpg" } },
    };
    mocks.getBlob.mockResolvedValueOnce(storedBlob({ path: "groups/group-1/user-1/photo.jpg" }));
    await applyOfflineSocialAction(action);
    expect(mocks.events).toEqual(["upload", "insert"]);
  });

  it("does not insert the message when attachment upload fails", async () => {
    mocks.upload.mockImplementation(async () => {
      mocks.events.push("upload");
      return { error: { statusCode: "503", message: "Service Unavailable" } };
    });
    await expect(applyOfflineSocialAction(messageAction())).rejects.toMatchObject({ statusCode: "503" });
    expect(mocks.events).toEqual(["upload"]);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(isRetryableOfflineSyncError({ statusCode: "503", message: "Service Unavailable" }, true)).toBe(true);
  });

  it("keeps an action pending after an upload failure, then removes it only after a successful replay", async () => {
    const action = messageAction();
    mocks.getReady.mockResolvedValueOnce([action]).mockResolvedValueOnce([action]);
    mocks.upload.mockImplementationOnce(async () => {
      mocks.events.push("upload");
      return { error: { statusCode: "503", message: "Service Unavailable" } };
    }).mockImplementationOnce(async () => {
      mocks.events.push("upload");
      return { error: null };
    });

    const failed = await flushOfflineActionQueue("user-1", { "message.direct": applyOfflineSocialAction }, () => true);
    expect(failed.deferred).toBe(1);
    expect(mocks.update).toHaveBeenCalledWith("action-1", expect.objectContaining({ status: "pending", attempts: 1 }));
    expect(mocks.remove).not.toHaveBeenCalled();

    const replayed = await flushOfflineActionQueue("user-1", { "message.direct": applyOfflineSocialAction }, () => true);
    expect(replayed.synced).toBe(1);
    expect(mocks.remove).toHaveBeenCalledWith("action-1");
    expect(mocks.events).toEqual(["upload", "upload", "insert"]);
  });
});


describe("offline repost replay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ error: null });
  });

  it("replays a queued repost through the authenticated repost RPC", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      kind: "post.repost",
      payload: { postId: "post-1" },
      blobIds: [],
    };
    await applyOfflineSocialAction(action);
    expect(mocks.rpc).toHaveBeenCalledWith("repost_user_media_post", {
      target_post_id: "post-1",
    });
  });

  it("replays a queued repost removal through the authenticated unrepost RPC", async () => {
    const action: OfflineAction = {
      ...messageAction(),
      kind: "post.unrepost",
      payload: { postId: "post-1" },
      blobIds: [],
    };
    await applyOfflineSocialAction(action);
    expect(mocks.rpc).toHaveBeenCalledWith("unrepost_user_media_post", {
      target_post_id: "post-1",
    });
  });
});
