import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribeToNetworkStatus } from "./network-status";

describe("subscribeToNetworkStatus", () => {
  const originalOnline = navigator.onLine;

  afterEach(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: originalOnline });
  });

  it("reports the initial browser state and follows online/offline events", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const onChange = vi.fn();
    const unsubscribe = subscribeToNetworkStatus(window, onChange);

    expect(onChange).toHaveBeenLastCalledWith(false);

    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
    expect(onChange).toHaveBeenLastCalledWith(true);

    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    window.dispatchEvent(new Event("offline"));
    expect(onChange).toHaveBeenLastCalledWith(false);

    const callsBeforeCleanup = onChange.mock.calls.length;
    unsubscribe();
    window.dispatchEvent(new Event("online"));
    expect(onChange).toHaveBeenCalledTimes(callsBeforeCleanup);
  });
});
