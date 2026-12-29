import { describe, expect, it } from "vitest";
import { isCallsHubActiveNavItem } from "./calls-navigation";

describe("Calls Hub mobile dock selection", () => {
  it("highlights Profile on Calls", () => {
    expect(isCallsHubActiveNavItem("/calls", "/profile")).toBe(true);
    expect(isCallsHubActiveNavItem("/calls", "/messages")).toBe(false);
    expect(isCallsHubActiveNavItem("/calls", "/")).toBe(false);
  });
  it("retains normal route selection elsewhere", () => {
    expect(isCallsHubActiveNavItem("/messages", "/messages")).toBe(true);
    expect(isCallsHubActiveNavItem("/", "/")).toBe(true);
  });
});
