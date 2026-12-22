import type { ChronoClip } from "@/lib/chrono-project";

const HANDOFF_KEY = "nexora:chrono:handoff:v1";
const RETURN_KEY = "nexora:chrono:return:v1";

export type ChronoHandoff = {
  version: 1;
  returnTo: "/create";
  draftId: string;
  slot: "cover" | "track";
  mediaIndex?: number;
  clip: Pick<ChronoClip, "id" | "type" | "src" | "aspectRatio" | "trim" | "filter" | "assetId"> & {
    duration: number;
    start: number;
  };
};

export type ChronoReturn = {
  version: 1;
  correlationId: string;
  draftId: string;
  slot: "cover" | "track";
  mediaIndex?: number;
  clip: ChronoHandoff["clip"];
  returnedAt: number;
};

export function saveChronoHandoff(
  draftId: string,
  slot: ChronoHandoff["slot"],
  clip: ChronoHandoff["clip"],
  mediaIndex?: number,
): void {
  if (typeof sessionStorage === "undefined")
    throw new Error("Creator Studio handoff is unavailable.");
  if (!draftId || !clip.id || !clip.src)
    throw new Error("The selected media cannot be handed to Chrono.");
  const payload: ChronoHandoff = {
    version: 1,
    returnTo: "/create",
    draftId,
    slot,
    mediaIndex,
    clip,
  };
  sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(payload));
}

export function readChronoHandoff(): ChronoHandoff | null {
  if (typeof sessionStorage === "undefined") return null;
  const raw = sessionStorage.getItem(HANDOFF_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as ChronoHandoff;
    if (value.version !== 1 || value.returnTo !=¶»§q«^