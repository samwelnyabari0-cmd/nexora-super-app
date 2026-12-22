import { afterEach, describe, expect, it, vi } from "vitest";
import { createChronoProject } from "./chrono-project";
import { resolveChronoProjectConflict, saveLocalChronoProject } from "./chrono-project-store";

afterEach(() => vi.restoreAllMocks());

describe("Chrono project persistence", () => {
  it("keeps a newer remote revision as a conflict instead of overwriting it", () => {
    const local = createChronoProject({ id: "p1", ownerId: "u1", now: 10 });
    const remote = { ...local, title: "Remote work", updatedAt: 20 };
    expect(resolveChronoProjectConflict(local, remote)).toEqual({
      local,
      remote,
      reason: "remote-newer",
    });
  });

  it("detects same-time divergent edits", () => {
    const local = createChronoProject({ id: "p1", ownerId: "u1", now: 10 });
    const remote = { ...local, title: "Another edit" };
    expect(resolveChronoProjectConflict(local, remote)?.reason).toBe("same-time-different-content");
  });

  it("rejects cross-account project identity mismatches", () => {
    const local = createChronoProject({ id: "p1", ownerId: "u1", now: 10 });
    const remote = { ...local, ownerId: "u2" };
    expect(() => resolveChronoProjectConflict(local, remote)).toThrow(/identity/i);
  });

  it("fails clearly when IndexedDB is unavailable instead of claiming local recovery", async () => {
    const original = globalThis.indexedDB;
    vi.stubGlobal("indexedDB", undefined);
    const project = createChronoProject({ id: "p1", ownerId: "u1" });
    await expect(saveLocalChronoProject(project)).rejects.toThrow(/unavailable/i);
    vi.stubGlobal("indexedDB", original);
  });
});
