// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

describe("NEXORA service-worker navigation shell cache", () => {
  it("stores a successful deep-link navigation as the offline app shell", async () => {
    const listeners = new Map<string, (event: any) => void>();
    const put = vi.fn(async () => undefined);
    const cache = { put, match: vi.fn(async () => undefined) };
    const cachesMock = {
      open: vi.fn(async () => cache),
      match: vi.fn(async () => undefined),
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
    };
    const selfMock = {
      location: { origin: "https://nexora.test" },
      addEventListener: (type: string, listener: (event: any) => void) => listeners.set(type, listener),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(async () => []) },
    };
    const networkFetch = vi.fn(async () => new Response("<div id=\"root\"></div>", { status: 200 }));
    const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

    runInNewContext(source, {
      self: selfMock,
      caches: cachesMock,
      fetch: networkFetch,
      URL,
      Headers,
      Response,
      Promise,
      Set,
      Number,
      RegExp,
    });

    let navigationResponse: Promise<Response> | undefined;
    listeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://nexora.test/create",
      },
      respondWith: (response: Promise<Response>) => { navigationResponse = response; },
    });

    expect(navigationResponse).toBeDefined();
    await navigationResponse;
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe("/");
  });
});
