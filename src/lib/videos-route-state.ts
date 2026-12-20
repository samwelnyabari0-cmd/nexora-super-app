export const VIDEO_CATEGORY_LABELS = [
  "Home",
  "Music",
  "Gaming",
  "Sports",
  "Movies",
  "Series & Shows",
  "Education",
  "News",
  "Technology",
  "Comedy",
] as const;

export type VideoCategory = (typeof VIDEO_CATEGORY_LABELS)[number];
export type VideosSearchState = {
  post?: string;
  category?: string;
  view?: "library" | "discovery";
  libraryFilter: "Movies" | "Episodes" | "All";
  returnTo?: string;
};

export function validateVideosSearch(search: Record<string, unknown>): VideosSearchState {
  return {
    post: typeof search.post === "string" ? search.post : undefined,
    category: typeof search.category === "string" ? search.category : undefined,
    view: search.view === "library" || search.view === "discovery" ? search.view : undefined,
    libraryFilter: search.libraryFilter === "Movies" || search.libraryFilter === "Episodes" ? search.libraryFilter : "All",
    returnTo: typeof search.returnTo === "string" && search.returnTo.startsWith("/") && !search.returnTo.startsWith("//")
      ? search.returnTo
      : undefined,
  };
}

export function mergeVideosSearch(
  current: VideosSearchState,
  patch: Partial<VideosSearchState>,
): VideosSearchState {
  return { ...current, ...patch };
}

export function createVideosPlaybackSession() {
  let activeVideoId: string | null = null;
  let disposed = false;

  return {
    activate(videoId: string | null) {
      if (!disposed) activeVideoId = videoId;
    },
    isCurrent(videoId: string) {
      return !disposed && activeVideoId === videoId;
    },
    dispose() {
      disposed = true;
      activeVideoId = null;
    },
  };
}

export function getOptionalTechnologyFeedError(storiesFailed: boolean, videosFailed: boolean): string {
  if (storiesFailed && videosFailed) return "Technology feeds are temporarily unavailable. Please try again shortly.";
  if (storiesFailed) return "Technology stories are temporarily unavailable.";
  if (videosFailed) return "Technology videos are temporarily unavailable.";
  return "";
}


export function matchesVideosSearch(query: string, fields: Array<string | null | undefined>): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return true;
  return fields.some((field) => field?.toLocaleLowerCase().includes(normalizedQuery) ?? false);
}
