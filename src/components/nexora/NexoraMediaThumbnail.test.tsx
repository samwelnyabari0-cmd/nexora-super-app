import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { NexoraMediaThumbnail } from "./NexoraMediaThumbnail";

describe("NexoraMediaThumbnail offline cache", () => {
  const onlineDescriptor = Object.getOwnPropertyDescriptor(navigator, "onLine");
  const cachesDescriptor = Object.getOwnPropertyDescriptor(window, "caches");

  afterEach(() => {
    if (onlineDescriptor) Object.defineProperty(navigator, "onLine", onlineDescriptor);
    else Reflect.deleteProperty(navigator, "onLine");
    if (cachesDescriptor) Object.defineProperty(window, "caches", cachesDescriptor);
    else Reflect.deleteProperty(window, "caches");
    vi.restoreAllMocks();
  });

  it("renders a previously cached poster when offline and no signed URL is available", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const cachedResponse = new Response(new Blob(["poster"]), {
      headers: { "Content-Type": "image/jpeg" },
    });
    const match = vi.fn().mockResolvedValue(cachedResponse);
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: { open: vi.fn().mockResolvedValue({ match }) },
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:nexora-cached-poster");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    render(
      <NexoraMediaThumbnail
        src={null}
        cacheKey="media-poster:posts/creator/cover.jpg"
        alt="Saved video poster"
      />,
    );

    await waitFor(() => {
      expect(document.querySelector("img")?.getAttribute("src")).toBe("blob:nexora-cached-poster");
    });
    expect(match).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
