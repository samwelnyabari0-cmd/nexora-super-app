import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatOfflineBytes,
  getOfflineRetryDelay,
  MAX_COMMUTE_ITEM_BYTES,
  MAX_COMMUTE_PACK_BYTES,
  MAX_COMMUTE_ITEMS,
  resolveOfflineActionBlobIds,
  isCommuteMediaMimeCompatible,
  getEvictableCommuteItems,
  requestPersistentStorage,
  type CommuteMediaItem,
} from "./offline-storage";
import { isLikelyNetworkFailure } from "./offline-messages";

describe("NEXORA offline helpers", () => {
  it("formats local storage sizes clearly", () => {
    expect(formatOfflineBytes(0)).toBe("0 MB");
    expect(formatOfflineBytes(1024)).toBe("1 KB");
    expect(formatOfflineBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("keeps the commute pack within conservative limits", () => {
    expect(MAX_COMMUTE_ITEMS).toBe(15);
    expect(MAX_COMMUTE_ITEM_BYTES).toBe(60 * 1024 * 1024);
    expect(MAX_COMMUTE_PACK_BYTES).toBe(150 * 1024 * 1024);
  });

  it("accepts matching media types and generic binary responses, but rejects mismatches", () => {
    expect(isCommuteMediaMimeCompatible("video", "video/mp4")).toBe(true);
    expect(isCommuteMediaMimeCompatible("audio", "audio/mpeg")).toBe(true);
    expect(isCommuteMediaMimeCompatible("video", "application/octet-stream")).toBe(true);
    expect(isCommuteMediaMimeCompatible("image", "video/mp4")).toBe(false);
    expect(isCommuteMediaMimeCompatible("document", "application/pdf")).toBe(true);
  });

  it("never includes pinned media in automatic cleanup candidates", () => {
    const items = [
      { id: "saved-1", pinnedAt: undefined },
      { id: "saved-2", pinnedAt: 123 },
      { id: "saved-3", pinnedAt: undefined },
    ] as CommuteMediaItem[];
    expect(getEvictableCommuteItems(items).map((item) => item.id)).toEqual([
      "saved-1",
      "saved-3",
    ]);
  });

  it("uses bounded exponential retry delays for durable actions", () => {
    const first = getOfflineRetryDelay(0);
    const capped = getOfflineRetryDelay(20);
    expect(first).toBeGreaterThanOrEqual(800);
    expect(first).toBeLessThanOrEqual(1200);
    expect(capped).toBeGreaterThanOrEqual(48 * 60 * 1000);
    expect(capped).toBeLessThanOrEqual(72 * 60 * 1000);
  });

  it("preserves already-queued attachment blobs when a draft action is updated without new files", () => {
    expect(resolveOfflineActionBlobIds(["media-1", "cover-1"], [])).toEqual([
      "media-1",
      "cover-1",
    ]);
    expect(resolveOfflineActionBlobIds(["old-blob"], ["new-blob"])).toEqual(["new-blob"]);
    expect(resolveOfflineActionBlobIds(undefined, [])).toEqual([]);
  });

  it("recognizes dropped connections as retryable", () => {
    expect(isLikelyNetworkFailure(new Error("Failed to fetch"))).toBe(true);
    expect(isLikelyNetworkFailure(new Error("Permission denied"))).toBe(false);
  });
});

describe("persistent browser storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("requests durable storage when the browser supports it", async () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("navigator", { storage: { persist } });
    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });

  it("continues safely when durable storage is unsupported", async () => {
    vi.stubGlobal("navigator", {});
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });

  it("treats a browser denial as a non-fatal result", async () => {
    vi.stubGlobal("navigator", {
      storage: { persist: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });
});
