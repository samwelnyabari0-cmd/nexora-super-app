import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type CachedResponse = { ok: boolean; clone: () => CachedResponse };
type NavigationEvent = {
  request?: { method: string; mode: string; url: string };
  respondWith?: (response: Promise<CachedResponse>) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
};

describe("NEXORA service-worker navigation cache", () => {
  it("caches a successful deep-link response under its own URL for offline recovery", async () => {
    const listeners = new Map<string, (event: NavigationEvent) => void>();
    const put = vi.fn(async (_key: unknown, _response: unknown) => undefined);
    const cache = { put, match: vi.fn(async (_key?: unknown) => undefined) };
    const cachesMock = {
      open: vi.fn(async () => cache),
      match: vi.fn(async (_key?: unknown) => undefined),
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
    };
    const selfMock = {
      location: { origin: "https://nexora.test" },
      addEventListener: (type: string, listener: (event: NavigationEvent) => void) => listeners.set(type, listener),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(async () => []) },
    };
    const response: CachedResponse = { ok: true, clone: () => response };
    const networkFetch = vi.fn(async () => response);
    const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
    const request = { method: "GET", mode: "navigate", url: "https://nexora.test/create" };

    runInNewContext(source, {
      self: selfMock,
      caches: cachesMock,
      fetch: networkFetch,
      URL,
      Promise,
      Set,
      Number,
      RegExp,
    });

    let navigationResponse: Promise<CachedResponse> | undefined;
    listeners.get("fetch")?.({
      request,
      respondWith: (nextResponse) => { navigationResponse = nextResponse; },
    });

    expect(navigationResponse).toBeDefined();
    await navigationResponse;
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe(request);
  });
});
