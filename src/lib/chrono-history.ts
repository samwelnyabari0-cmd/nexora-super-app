import type { ChronoProject } from "./chrono-project";

export type ChronoHistory = {
  past: ChronoProject[];
  future: ChronoProject[];
};

export function createChronoHistory(): ChronoHistory {
  return { past: [], future: [] };
}

export function pushChronoHistory(
  history: ChronoHistory,
  current: ChronoProject,
  limit = 50,
): ChronoHistory {
  return {
    past: [...history.past, current].slice(-Math.max(1, limit)),
    future: [],
  };
}

export function undoChronoHistory(
  history: ChronoHistory,
  current: ChronoProject,
): { history: ChronoHistory; project: ChronoProject } | null {
  const previous = history.past.at(-1);
  if (!previous) return null;
  return {
    project: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future],
    },
  };
}

export function redoChronoHistory(
  history: ChronoHistory,
  current: ChronoProject,
): { history: ChronoHistory; project: ChronoProject } | null {
  const next = history.future[0];
  if (!next) return null;
  return {
    project: next,
    history: {
      past: [...history.past, current],
      future: history.future.slice(1),
    },
  };
}

export function getChronoAnimatedValue(
  keyframes: ChronoProject["tracks"][number]["clips"][number]["keyframes"],
  property: "opacity" | "scale",
  time: number,
  fallback: number,
): number {
  const points = (keyframes ?? [])
    .filter((keyframe) => keyframe.property === property)
    .sort((a, b) => a.time - b.time);
 ¶»§q«^