import { useCallback, useEffect, useRef, useState } from "react";
import type { Cycle, ModuleId } from "./logic";
import { allModules } from "./logic";
import { supabase } from "@/integrations/supabase/client";
import { currentUser } from "@/lib/session";

export type Task = { id: string; text: string; done: boolean; priority?: "high" | "medium" | "low"; dueDate?: string; dueTime?: string; tag?: string; pinned?: boolean; sourceNoteId?: string; sourceNoteTitle?: string; subtasks?: { id: string; text: string; done: boolean }[] };
export type Note = { id: string; text: string; at: number; title?: string; pinned?: boolean; archived?: boolean; draft?: boolean };
export type Sub = { id: string; name: string; amount: number; cycle: Cycle; start: string; category?: string; paused?: boolean; trial?: boolean; trialChargeDate?: string };
export type PaymentRecord = { id: string; subscriptionId: string; name: string; amount: number; paidAt: string };
export type FocusSession = { id: string; completedAt: string; minutes: number; mode: "focus" | "deep"; taskId?: string; taskText?: string };
export type TrustListing = { id: string; title: string; provider: string; city: string; area: string; category: string; price: string; offer: string; label: "sample" | "community"; description: string; createdAt?: string; expiresAt?: string };
export type HubData = {
  modules: ModuleId[];
  hidden: ModuleId[];
  tasks: Task[];
  notes: Note[];
  subs: Sub[];
  paymentHistory: PaymentRecord[];
  focusMinutes: number;
  focusSessions: FocusSession[];
  city: string;
  trustListings: TrustListing[];
  savedTrustListings: string[];
};

const KEY = "nexora.hub.v1";
const SYNC_KEY = "nexora.hub.syncedAt";
const empty: HubData = {
  modules: allModules.map((m) => m.id),
  hidden: [],
  tasks: [],
  notes: [],
  subs: [],
  paymentHistory: [],
  focusMinutes: 0,
  focusSessions: [],
  city: "Nairobi",
  trustListings: [],
  savedTrustListings: [],
};

export type CloudStatus = "off" | "syncing" | "synced" | "error";

/** Coerce unknown cloud JSON into a valid HubData; bad shapes fall back to defaults. */
export function sanitizeHub(value: unknown): HubData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Partial<HubData>;
  const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const known = (m: unknown): m is ModuleId =>
    typeof m === "string" && allModules.some((a) => a.id === m);
  const tasks = arr(v.tasks).flatMap((t) => {
    const o = t as Partial<Task> | null;
    return o && typeof o.text === "string"
      ? [{
          id: String(o.id ?? Math.random().toString(36).slice(2, 10)),
          text: o.text,
          done: !!o.done,
          priority: o.priority === "high" || o.priority === "low" ? o.priority : "medium",
          dueDate: typeof o.dueDate === "string" ? o.dueDate : undefined,
          dueTime: typeof o.dueTime === "string" ? o.dueTime : undefined,
          tag: typeof o.tag === "string" ? o.tag : undefined,
          pinned: !!o.pinned,
          sourceNoteId: typeof o.sourceNoteId === "string" ? o.sourceNoteId : undefined,
          sourceNoteTitle: typeof o.sourceNoteTitle === "string" ? o.sourceNoteTitle : undefined,
          subtasks: Array.isArray(o.subtasks) ? o.subtasks.flatMap((item) => {
            const sub = item as { id?: unknown; text?: unknown; done?: unknown } | null;
            return sub && typeof sub.text === "string" ? [{ id: String(sub.id ?? Math.random().toString(36).slice(2, 10)), text: sub.text, done: !!sub.done }] : [];
          }) : [],
        }]
      : [];
  });
  const notes = arr(v.notes).flatMap((n) => {
    const o = n as Partial<Note> | null;
    return o && typeof o.text === "string"
      ? [{ id: String(o.id ?? Math.random().toString(36).slice(2, 10)), text: o.text, at: Number(o.at) || 0, title: typeof o.title === "string" ? o.title : undefined, pinned: !!o.pinned, archived: !!o.archived, draft: !!o.draft }]
      : [];
  });
  const subs = arr(v.subs).flatMap((s) => {
    const o = s as Partial<Sub> | null;
    if (!o || typeof o.name !== "string" || typeof o.amount !== "number") return [];
    const cycle: Cycle = o.cycle === "weekly" || o.cycle === "yearly" ? o.cycle : "monthly";
    return [
      {
        id: String(o.id ?? Math.random().toString(36).slice(2, 10)),
        name: o.name,
        amount: o.amount,
        cycle,
        start: typeof o.start === "string" ? o.start : "2026-01-01",
        category: typeof o.category === "string" ? o.category : "other",
        paused: !!o.paused,
        trial: !!o.trial,
        trialChargeDate: typeof o.trialChargeDate === "string" ? o.trialChargeDate : undefined,
      },
    ];
  });
  const hidden = arr(v.hidden).filter(known);
  const modules = [...new Set(arr(v.modules).filter(known))];
  // One-time compatibility migration: make the newly shipped Bible mini-app
  // visible to existing Hub users while respecting an explicit hidden choice.
  if (Array.isArray(v.modules) && !modules.includes("bible") && !hidden.includes("bible")) {
    modules.push("bible");
  }
  return {
    modules,
    hidden,
    tasks,
    notes,
    subs,
    paymentHistory: arr(v.paymentHistory).flatMap((p) => {
      const o = p as Partial<PaymentRecord> | null;
      return o && typeof o.name === "string" && typeof o.amount === "number" && typeof o.paidAt === "string"
        ? [{ id: String(o.id ?? Math.random().toString(36).slice(2, 10)), subscriptionId: String(o.subscriptionId ?? ""), name: o.name, amount: o.amount, paidAt: o.paidAt }]
        : [];
    }),
    focusMinutes: typeof v.focusMinutes === "number" ? v.focusMinutes : 0,
    focusSessions: arr(v.focusSessions).flatMap((item) => { const o = item as Partial<FocusSession> | null; return o && typeof o.completedAt === "string" && typeof o.minutes === "number" ? [{ id: String(o.id ?? Math.random().toString(36).slice(2, 10)), completedAt: o.completedAt, minutes: Math.max(0, Math.round(o.minutes)), mode: o.mode === "deep" ? "deep" as const : "focus" as const, taskId: typeof o.taskId === "string" ? o.taskId : undefined, taskText: typeof o.taskText === "string" ? o.taskText : undefined }] : []; }),
    city: typeof v.city === "string" ? v.city : "Nairobi",
    trustListings: arr(v.trustListings).flatMap((item) => {
      const o = item as Partial<TrustListing> | null;
      return o && typeof o.id === "string" && typeof o.title === "string" && typeof o.provider === "string"
        ? [{ id: o.id, title: o.title, provider: o.provider, city: typeof o.city === "string" ? o.city : "Nairobi", area: typeof o.area === "string" ? o.area : "", category: typeof o.category === "string" ? o.category : "Student & Local", price: typeof o.price === "string" ? o.price : "Ask provider", offer: typeof o.offer === "string" ? o.offer : "", label: o.label === "community" ? "community" as const : "sample" as const, description: typeof o.description === "string" ? o.description : "", createdAt: typeof o.createdAt === "string" ? o.createdAt : undefined, expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : undefined }]
        : [];
    }),
    savedTrustListings: arr(v.savedTrustListings).filter((id): id is string => typeof id === "string"),
  };
}

/** Last-write-wins: cloud wins when its updated_at is newer than this device's last sync. */
export function resolveHub(
  local: HubData,
  cloud: { data: unknown; updated_at: string } | null,
  lastSync: number,
): { data: HubData; winner: "local" | "cloud" } {
  const clean = sanitizeHub(cloud?.data ?? null);
  if (!clean) return { data: local, winner: "local" };
  const cloudTime = Date.parse(cloud?.updated_at ?? "") || 0;
  return cloudTime > lastSync ? { data: clean, winner: "cloud" } : { data: local, winner: "local" };
}

/**
 * Device cache (localStorage) plus per-account cloud sync in profiles/hub_state.
 * Ghost State keeps edits in memory until Commit.
 */
export function useHub() {
  const [saved, setSaved] = useState<HubData>(empty);
  const [ghost, setGhost] = useState<HubData | null>(null);
  const [ready, setReady] = useState(false);
  const [cloud, setCloud] = useState<CloudStatus>("off");
  const [syncMessage, setSyncMessage] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState(() => typeof window === "undefined" ? 0 : Number(localStorage.getItem(SYNC_KEY) ?? 0));
  const pulledFor = useRef<string | null>(null);
  const pullReadyRef = useRef(false);
  const editedDuringPull = useRef(false);
  const [pullReady, setPullReady] = useState(false);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userId = currentUser()?.id ?? null;
  const signedIn = !!userId;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
            if (raw) setSaved(sanitizeHub(JSON.parse(raw)) ?? empty);
    } catch {
      /* corrupt cache ignored */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(KEY, JSON.stringify(saved));
      } catch {
        /* quota */
      }
  }, [saved, ready]);

  // Finish the initial cloud pull before allowing pushes, so stale device data cannot overwrite cloud data.
  useEffect(() => {
    if (!ready) return;
    const user = currentUser();
    if (!user) {
      pullReadyRef.current = true;
      setPullReady(true);
      setCloud("off");
      return;
    }
    if (pulledFor.current === user.id) {
      pullReadyRef.current = true;
      setPullReady(true);
      return;
    }
    pulledFor.current = user.id;
    pullReadyRef.current = false;
    editedDuringPull.current = false;
    setPullReady(false);
    let cancelled = false;
    setCloud("syncing");
    void supabase
      .from("hub_state")
      .select("data, updated_at")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          pulledFor.current = null;
          setCloud("error");
          setSyncMessage(error.message || "Could not read your cloud notes. Check your connection and account permissions.");
          return;
        }
        const lastSync = Number(localStorage.getItem(SYNC_KEY) ?? 0);
        const row = data as { data: unknown; updated_at: string } | null;
        setSaved((local) => editedDuringPull.current ? local : resolveHub(local, row, lastSync).data);
        pullReadyRef.current = true;
        setPullReady(true);
        setSyncMessage("");
        setCloud("synced");
      });
    return () => {
      cancelled = true;
    };
  }, [ready, userId]);

  // Debounced push whenever signed in and data changes.
  useEffect(() => {
    if (!ready || !signedIn) {
      setCloud("off");
      return;
    }
    if (!pullReady || !pullReadyRef.current) return;
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(async () => {
      const user = currentUser();
      if (!user) return;
      setCloud("syncing");
      const { error } = await supabase.from("hub_state").upsert({ user_id: user.id, data: saved });
      if (error) {
        setCloud("error");
        setSyncMessage(error.message || "Cloud save failed. Your notes are still stored on this device.");
        return;
      }
      await supabase.from("profiles").update({ modules: saved.modules }).eq("id", user.id);
      const syncedAt = Date.now();
      localStorage.setItem(SYNC_KEY, String(syncedAt));
      setLastSyncedAt(syncedAt);
      setSyncMessage("");
      setCloud("synced");
    }, 900);
    return () => {
      if (pushTimer.current) clearTimeout(pushTimer.current);
    };
  }, [saved, ready, signedIn, pullReady]);

  const syncNow = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    const user = currentUser();
    if (!user) {
      setCloud("off");
      setSyncMessage("You are not signed in. Notes are saved on this device only; sign in to sync across devices.");
      return { ok: true, message: "Saved on this device. Sign in to sync across devices." };
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setCloud("error");
      setSyncMessage("You are offline. Notes remain saved on this device and will sync when you reconnect.");
      return { ok: false, message: "You are offline. Your notes remain saved on this device and will sync when you reconnect." };
    }
    setCloud("syncing");
    const { error } = await supabase.from("hub_state").upsert({ user_id: user.id, data: saved });
    if (error) {
      setCloud("error");
      const detail = error.message || "The cloud rejected the save request.";
      setSyncMessage(detail);
      return { ok: false, message: `Sync failed: ${detail}. Your local copy is safe.` };
    }
    await supabase.from("profiles").update({ modules: saved.modules }).eq("id", user.id);
    const syncedAt = Date.now();
    localStorage.setItem(SYNC_KEY, String(syncedAt));
    setLastSyncedAt(syncedAt);
    setSyncMessage("");
    setCloud("synced");
    return { ok: true, message: "MindGrid synced successfully." };
  }, [saved]);

  const data = ghost ?? saved;
  const update = useCallback(
    (fn: (d: HubData) => HubData) => {
      if (ghost) setGhost((g) => (g ? fn(g) : g));
      else {
        if (!pullReadyRef.current) editedDuringPull.current = true;
        setSaved(fn);
      }
    },
    [ghost],
  );
  return {
    data,
    update,
    ready,
    ghostOn: !!ghost,
    cloud,
    syncMessage,
    lastSyncedAt,
    syncNow,
    enterGhost: () => setGhost(structuredClone(saved)),
    commitGhost: () => {
      if (ghost) {
        if (!pullReadyRef.current) editedDuringPull.current = true;
        setSaved(ghost);
      }
      setGhost(null);
    },
    discardGhost: () => setGhost(null),
  };
}
export const newId = () => Math.random().toString(36).slice(2, 10);
