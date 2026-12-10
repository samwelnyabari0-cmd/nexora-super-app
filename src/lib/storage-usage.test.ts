import { describe, expect, it } from "vitest";
import { getStorageUsageWarning } from "./storage-usage";

describe("account storage usage warnings", () => {
  it("warns at 80 percent usage", () => {
    expect(getStorageUsageWarning({ used_bytes: 8, reserved_bytes: 0, quota_bytes: 10 }))
      .toBe("Storage is 80% full. Consider deleting media you no longer need or upgrading your plan.");
  });

  it("shows a stronger warning at 95 percent usage, including reserved uploads", () => {
    expect(getStorageUsageWarning({ used_bytes: 9, reserved_bytes: 0.5, quota_bytes: 10 }))
      .toBe("Storage is 95% full. You are close to your limit; delete media or upgrade before uploading more.");
  });

  it("does not warn below 80 percent or when quota is unavailable", () => {
    expect(getStorageUsageWarning({ used_bytes: 7.99, reserved_bytes: 0, quota_bytes: 10 })).toBeNull();
    expect(getStorageUsageWarning({ used_bytes: 9, reserved_bytes: 0, quota_bytes: 0 })).toBeNull();
  });

  it("caps the displayed percentage at 100", () => {
    expect(getStorageUsageWarning({ used_bytes: 12, reserved_bytes: 0, quota_bytes: 10 }))
      .toContain("Storage is 100% full.");
  });
});
