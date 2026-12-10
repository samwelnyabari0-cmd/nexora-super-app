export interface AccountStorageUsage {
  used_bytes: number;
  reserved_bytes: number;
  quota_bytes: number;
}

export function getStorageUsagePercent(usage: AccountStorageUsage): number | null {
  if (!Number.isFinite(usage.quota_bytes) || usage.quota_bytes <= 0) return null;
  const used = Math.max(0, usage.used_bytes) + Math.max(0, usage.reserved_bytes);
  return Math.min(100, Math.floor((used / usage.quota_bytes) * 100));
}

export function getStorageUsageWarning(usage: AccountStorageUsage): string | null {
  const percent = getStorageUsagePercent(usage);
  if (percent === null || percent < 80) return null;
  if (percent >= 95) {
    return `Storage is ${percent}% full. You are close to your limit; delete media or upgrade before uploading more.`;
  }
  return `Storage is ${percent}% full. Consider deleting media you no longer need or upgrading your plan.`;
}
