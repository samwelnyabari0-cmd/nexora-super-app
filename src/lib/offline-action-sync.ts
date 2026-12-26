import {
  getOfflineRetryDelay,
  getReadyOfflineActions,
  removeOfflineAction,
  updateOfflineAction,
  type OfflineAction,
} from "@/lib/offline-storage";

export type OfflineActionResult = { serverId?: string };
export type OfflineActionHandler = (action: OfflineAction) => Promise<OfflineActionResult | void>;

/** Classify transient transport and storage service failures without retrying permanent client errors. */
export function isRetryableOfflineSyncError(error: unknown, isOnline: boolean): boolean {
  if (!isOnline) return true;
  if (error && typeof error === "object") {
    const value = error as { status?: unknown; statusCode?: unknown; httpStatus?: unknown; code?: unknown };
    const rawStatus = value.statusCode ?? value.status ?? value.httpStatus;
    const status = typeof rawStatus === "number" ? rawStatus : Number(rawStatus);
    if (Number.isFinite(status) && status > 0) {
      return status === 408 || status === 425 || status === 429 || status >= 500;
    }
    const code = typeof value.code === "string" ? value.code.toUpperCase() : "";
    if (/^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|NETWORK_ERROR|FETCH_ERROR)$/.test(code)) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /network|fetch|connection|timeout|offline|temporar|service unavailable|rate limit|too many requests/i.test(message);
}

export type OfflineSyncSummary = {
  synced: number;
  deferred: number;
  conflicts: number;
  stoppedOffline: boolean;
};

/**
 * Replays one account's durable outbox in creation order. The caller supplies
 * real server mutations; this module never treats a local state update as sync.
 */
export async function flushOfflineActionQueue(
  ownerId: string,
  handlers: Partial<Record<OfflineAction["kind"], OfflineActionHandler>>,
  isOnline: () => boolean = () => typeof navigator === "undefined" || navigator.onLine,
): Promise<OfflineSyncSummary> {
  const summary: OfflineSyncSummary = { synced: 0, deferred: 0, conflicts: 0, stoppedOffline: false };
  if (!isOnline()) return { ...summary, stoppedOffline: true };

  const pending = await getReadyOfflineActions(ownerId);
  for (const action of pending) {
    if (!isOnline()) {
      summary.stoppedOffline = true;
      break;
    }
    const handler = handlers[action.kind];
    if (!handler) {
      await updateOfflineAction(action.id, {
        status: "conflict",
        lastError: "This action is not supported by the current sync handler.",
      });
      summary.conflicts += 1;
      continue;
    }

    await updateOfflineAction(action.id, { status: "syncing", lastError: undefined });
    try {
      const result = await handler(action);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("nexora:offline-action-synced", {
          detail: { actionId: action.id, kind: action.kind, payload: action.payload, serverId: result?.serverId },
        }));
      }
      // Only a completed server mutation allows removal from the durable queue.
      await removeOfflineAction(action.id);
      summary.synced += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const retryable = isRetryableOfflineSyncError(error, isOnline());
      if (retryable) {
        const attempts = action.attempts + 1;
        await updateOfflineAction(action.id, {
          status: "pending",
          attempts,
          nextAttemptAt: Date.now() + getOfflineRetryDelay(attempts),
          lastError: message,
        });
        summary.deferred += 1;
        if (!isOnline()) {
          summary.stoppedOffline = true;
          break;
        }
      } else {
        await updateOfflineAction(action.id, { status: "conflict", lastError: message });
        summary.conflicts += 1;
      }
    }
  }
  return summary;
}
