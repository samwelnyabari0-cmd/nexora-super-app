import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { normalizeSavedCollections, withSavedCollections } from "./saved-collections";
import { DEFAULT_PREFERENCES, normalizePreferences } from "./preferences";
import { enqueueOfflineAction, type OfflineActionBlob } from "@/lib/offline-storage";
export type Draft = {
  id: string;
  caption: string;
  media?: string;
  mediaType?: string;
  mediaPaths?: string[];
  mediaComposition?: { version: 1; coverSlideIndex: number; slideFrameRatios: string[]; focalPoints?: { x: number; y: number }[]; zooms?: number[]; coverPath?: string | null };
  contentType?: string;
  tags: string[];
  audience: "public" | "private";
  filter?: string;
  format?: string;
};
export type Notice = {
  id: string;
  title: string;
  detail: string;
  read: boolean;
  kind: "activity" | "safety";
};
export type Preferences = {
  privateProfile: boolean;
  allowMessages: boolean;
  activityNotices: boolean;
  reduceMotion: boolean;
  largeText: boolean;
  highContrast: boolean;
  themeMode: ThemeMode;
};
export type ThemeMode = "obsidian" | "highContrast" | "light";
function useWorkspaceState() {
  const { user } = useSession();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const replaceDrafts = useCallback((next: Draft[]) => setDrafts(next), []);
  const [collections, setCollections] = useState<Record<string, string[]>>({});
  const [collectionsReadyForUser, setCollectionsReadyForUser] = useState<string | null>(null);
  const [collectionsPersistenceAllowed, setCollectionsPersistenceAllowed] = useState(false);
  const [following, setFollowing] = useState<string[]>([]);
  const [muted, setMuted] = useState<string[]>([]);
  const muteWriteQueue = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setMuted([]);
      return () => { active = false; };
    }
    void (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { settings?: Record<string, unknown> } | null; error: unknown }) => {
        if (!active || error) return;
        const stored = data?.settings?.muted_profiles;
        setMuted(Array.isArray(stored) ? stored.filter((value): value is string => typeof value === "string") : []);
      });
    return () => { active = false; };
  }, [user?.id]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(() => {
    if (typeof window === "undefined") return DEFAULT_PREFERENCES;
    try {
      const saved = window.localStorage.getItem("nexora-theme-mode");
      return saved === "obsidian" || saved === "highContrast" || saved === "light"
        ? { ...DEFAULT_PREFERENCES, themeMode: saved, highContrast: saved === "highContrast" }
        : DEFAULT_PREFERENCES;
    } catch { return DEFAULT_PREFERENCES; }
  });

  useEffect(() => {
    const mode = preferences.highContrast ? "highContrast" : preferences.themeMode;
    try { window.localStorage.setItem("nexora-theme-mode", mode); } catch { /* storage may be unavailable */ }
    document.documentElement.dataset.theme = mode;
    document.documentElement.classList.toggle("dark", mode !== "light");
    return () => { delete document.documentElement.dataset.theme; };
  }, [preferences.themeMode, preferences.highContrast]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setPreferences((current) => ({ ...DEFAULT_PREFERENCES, themeMode: current.themeMode }));
      return () => { active = false; };
    }
    void (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { settings?: Record<string, unknown> } | null; error: unknown }) => {
        if (!active) return;
        if (error) {
          console.error("Could not load account preferences:", error);
          return;
        }
        setPreferences(normalizePreferences(data?.settings));
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    setCollections({});
    setCollectionsReadyForUser(null);
    setCollectionsPersistenceAllowed(false);
    if (!user) return () => { active = false; };

    void (async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("settings")
        .eq("id", user.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        console.error("Could not load saved collections:", error.message);
        toast.error("Saved collections could not be loaded. Try refreshing.");
        setCollectionsReadyForUser(user.id);
        return;
      }
      setCollections(normalizeSavedCollections(data?.settings?.saved_collections));
      setCollectionsPersistenceAllowed(true);
      setCollectionsReadyForUser(user.id);
    })();

    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    if (!user || collectionsReadyForUser !== user.id || !collectionsPersistenceAllowed) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        const { data: profile, error: readError } = await (supabase as any)
          .from("profiles")
          .select("settings")
          .eq("id", user.id)
          .maybeSingle();
        if (readError || !profile) {
          console.error("Could not prepare saved collection update:", readError?.message ?? "Profile not found");
          toast.error("Saved collections could not be saved.");
          return;
        }
        const settings = withSavedCollections(profile.settings, collections);
        const { error: saveError } = await (supabase as any)
          .from("profiles")
          .update({ settings })
          .eq("id", user.id);
        if (saveError) {
          console.error("Could not save saved collections:", saveError.message);
          toast.error("Saved collections could not be saved. Try again.");
        }
      })();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [collections, collectionsPersistenceAllowed, collectionsReadyForUser, user?.id]);

  const notify = (title: string, detail: string, kind: Notice["kind"] = "activity") => {
    if (kind === "activity" && !preferences.activityNotices) return;
    setNotices((n) =>
      [{ id: crypto.randomUUID(), title, detail, kind, read: false }, ...n].slice(0, 50),
    );
  };
  return {
    drafts,
    replaceDrafts,
    collections,
    following,
    muted,
    notices,
    preferences,
    setPreferences,
    saveDraft: (d: Draft, options: { announce?: boolean; blobs?: OfflineActionBlob[] } = {}) => {
      setDrafts((ds) => [d, ...ds.filter((x) => x.id !== d.id)]);
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id);
      const hasDurableMedia = !d.media?.startsWith("blob:") || (d.mediaPaths?.length ?? 0) > 0;
      if (user?.id && isUuid && hasDurableMedia) {
        void enqueueOfflineAction({
          id: d.id,
          ownerId: user.id,
          kind: "draft.upsert",
          payload: {
            row: {
              caption: d.caption,
              media_paths: d.mediaPaths ?? [],
              media_type: d.mediaType ?? null,
              content_type: d.contentType ?? "post",
              tags: d.tags,
              audience: d.audience,
              filter: d.filter ?? "original",
              format: d.format ?? "square",
              media_composition: d.mediaComposition ?? {},
              story_editor_state: {},
              story_audience: "everyone",
              story_reply_permission: "everyone",
            },
          },
          blobs: options.blobs,
        }).then(() => {
          if (options.announce !== false) toast.success("Draft saved on this device and queued for account sync");
        }).catch(() => toast.error("Draft is visible locally but could not be added to the sync queue."));
      } else if (options.announce !== false) {
        toast.success("Draft saved on this device");
      }
      if (options.announce !== false) notify("Draft saved", d.caption || "Untitled draft");
    },
    removeDraft: (id: string) => {
      setDrafts((ds) => ds.filter((d) => d.id !== id));
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      if (user?.id && isUuid) {
        void enqueueOfflineAction({
          id: crypto.randomUUID(),
          ownerId: user.id,
          kind: "draft.delete",
          payload: { draftId: id },
        }).catch(() => toast.error("Draft was removed locally but its server deletion could not be queued."));
      }
    },
    addCollection: (name: string) => {
      const n = name.trim();
      if (n === "All saved" || Object.hasOwn(collections, n)) {
        toast.error("Choose a different collection name");
        return;
      }
      if (n) setCollections((c) => ({ ...c, [n]: [] }));
    },
    removeCollection: (name: string) =>
      setCollections((c) => Object.fromEntries(Object.entries(c).filter(([key]) => key !== name))),
    collect: (name: string, id: string) =>
      setCollections((c) => ({
        ...c,
        [name]: c[name]?.includes(id) ? c[name].filter((x) => x !== id) : [...(c[name] ?? []), id],
      })),
    toggleFollow: (id: string) => {
      setFollowing((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
      notify(
        following.includes(id) ? "Creator unfollowed" : "Creator followed",
        "Your local Following feed has been updated.",
      );
    },
    toggleMute: (id: string) => {
      if (!user?.id) {
        toast.error("Sign in to sync muted creators across your devices.");
        return;
      }
      const operation = muteWriteQueue.current.then(async () => {
        const { data: profile, error: readError } = await (supabase as any)
          .from("profiles").select("settings").eq("id", user.id).maybeSingle();
        if (readError || !profile) throw readError ?? new Error("Profile not found");
        const settings = profile.settings && typeof profile.settings === "object" ? profile.settings : {};
        const current = Array.isArray(settings.muted_profiles)
          ? settings.muted_profiles.filter((value: unknown): value is string => typeof value === "string")
          : [];
        const next = current.includes(id) ? current.filter((value: string) => value !== id) : [...current, id];
        const { error: saveError } = await (supabase as any)
          .from("profiles").update({ settings: { ...settings, muted_profiles: next } }).eq("id", user.id);
        if (saveError) throw saveError;
        setMuted(next);
        toast.success(next.includes(id) ? "Creator muted on your account" : "Creator unmuted on your account");
      });
      muteWriteQueue.current = operation.then(() => undefined, () => undefined);
      void operation.catch((error) => {
        console.error("Could not sync muted creators:", error);
        toast.error("Your muted creators could not be synced. Please try again.");
      });
    },
    notify,
    markRead: (id?: string) =>
      setNotices((n) => n.map((x) => (!id || x.id === id ? { ...x, read: true } : x))),
  };
}
type Workspace = ReturnType<typeof useWorkspaceState>;
const Context = createContext<Workspace | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const state = useWorkspaceState();
  return (
    <Context.Provider value={state}>
      <div
        data-theme={state.preferences.highContrast ? "highContrast" : state.preferences.themeMode}
        className={[
          state.preferences.reduceMotion ? "reduce-motion" : "",
          state.preferences.largeText ? "large-text" : "",
          state.preferences.highContrast ? "high-contrast" : "",
          "nx-theme-root",
        ].join(" ")}
      >
        {children}
      </div>
    </Context.Provider>
  );
}
export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error("Workspace provider missing");
  return value;
}
