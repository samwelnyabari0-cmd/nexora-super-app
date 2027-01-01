import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Home,
  ArrowLeft,
  Compass,
  PlusSquare,
  MessageCircle,
  Sparkles,
  MapPin,
  Tv,
  Wallet,
  User,
  Wifi,
  WifiOff,
  Bell,
  CloudUpload,
  Search,
  BarChart3,
  Bookmark,
  Settings,
  HelpCircle,
  LayoutGrid,
  Radio,
  Server,
  Phone,
  Trophy,
  Gamepad2,
  GraduationCap,
  ShieldCheck,
  Clapperboard,
  Video,
  Scissors,
  CirclePlus,
  Heart,
  TrendingUp,
  Megaphone,
  X,
} from "lucide-react";
import { useWorkspace } from "@/features/core/workspace";
import { Button } from "@/components/ui/button";
import { useApp } from "@/features/core/store";
import { Avatar } from "./ui";
import { NexoraStories } from "@/components/nexora/NexoraStories";
import { NexoraMark } from "./NexoraMark";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { OfflinePackManager } from "./OfflinePackManager";
import { OfflineActivityPanel } from "./OfflineActivityPanel";
import { flushOfflineMessages } from "@/lib/offline-messages";
import { getQueuedMessages, pauseOfflineCommuteDownloads, requestPersistentStorage, resumeInterruptedCommuteDownloads } from "@/lib/offline-storage";
import { applyNexoraAppearance, readNexoraAppearance } from "@/lib/nexora-appearance";
import { isCallsHubActiveNavItem } from "@/lib/calls-navigation";

const nav = [
  // Core social destinations stay first so the mobile bar follows this same order.
  { to: "/", label: "Home", icon: Home },
  { to: "/explore", label: "Explore", icon: Compass },
  { to: "/reels", label: "Reels", icon: Clapperboard },
  { to: "/create", label: "Create", icon: PlusSquare },
  { to: "/videos", label: "Videos", icon: Video },
  { to: "/messages", label: "Messages", icon: MessageCircle },
  { to: "/profile", label: "Profile", icon: User },
  // NEXORA-native destinations remain available alongside the social experience.
  { to: "/match-center", label: "Arena", icon: Gamepad2 },
  { to: "/ai", label: "AI", icon: Sparkles },
  { to: "/maps", label: "Maps", icon: MapPin },
  { to: "/watch", label: "Watch", icon: Tv },
  { to: "/wallet", label: "Wallet", icon: Wallet },
  { to: "/subscriptions", label: "Memberships", icon: Sparkles },
  { to: "/creator-marketplace", label: "Creator Marketplace", icon: Heart },
  { to: "/promote-content", label: "Promotions", icon: Megaphone },
  { to: "/hub", label: "Hub", icon: LayoutGrid },
  { to: "/calls", label: "Calls", icon: Phone },
  { to: "/clubs", label: "Squads", icon: Trophy },
  { to: "/learn", label: "Academy", icon: GraduationCap },
  { to: "/live", label: "LIVE", icon: Radio },
  { to: "/platform", label: "Platform", icon: Server },
  { to: "/dashboard", label: "Creator dashboard", icon: BarChart3 },
  { to: "/saved", label: "Saved", icon: Bookmark },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/help", label: "Help", icon: HelpCircle },
] as const;

export const mobileNav = ["/", "/explore", "/reels", "/create", "/videos", "/messages", "/profile"] as const;
const mobileNavSet = new Set<string>(mobileNav);

const fullScreenEditorRoutes = new Set(["/create", "/chrono", "/edits", "/editor", "/new-post", "/cutstudio"]);

export function isCallsHubRoute(path: string) {
  return path === "/calls";
}

export function shouldRenderMobileDock(isAuthRoute: boolean, _keyboardOpen: boolean, path = "") {
  // Keep the seven-item dock anchored above the keyboard on normal app routes.
  // Full-screen editors and auth flows retain their dedicated viewport.
  return !isAuthRoute && !fullScreenEditorRoutes.has(path);
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const mobileDockRef = useRef<HTMLElement | null>(null);
  const isAuthRoute = path === "/auth" || path.startsWith("/auth/");
  const isCreatorForge = path === "/create";
  const isChronoStudio = path === "/chrono";
  const isFullScreenEditor = fullScreenEditorRoutes.has(path);
  const isProfileHub = path === "/profile";
  const isPublicProfile = path.startsWith("/profile/") || isProfileHub;
  const search = useRouterState({ select: (s) => s.location.search });
  const isHubMiniApp = (path === "/hub" && typeof (search as Record<string, unknown>).module === "string") || path.startsWith("/hub/");
  const activeConversation = path === "/messages" && Boolean(
    (search as Record<string, unknown>).recipient || (search as Record<string, unknown>).group
  );
  const isMessagesInbox = path === "/messages" && !activeConversation;
  const isCallsHub = isCallsHubRoute(path);
  const { online, relay, syncRelay, passport, conversations } = useApp();
  const { notices } = useWorkspace();
  const { user } = useSession();

  useEffect(() => {
    // Ask the browser to protect the offline database from routine eviction.
    // The API is best-effort; the app continues normally when unsupported or denied.
    void requestPersistentStorage();
  }, []);

  useEffect(() => {
    applyNexoraAppearance(readNexoraAppearance());
    const syncAppearance = (event: StorageEvent) => {
      if (event.key === "nexora_appearance") applyNexoraAppearance(readNexoraAppearance(), false);
    };
    window.addEventListener("storage", syncAppearance);
    return () => window.removeEventListener("storage", syncAppearance);
  }, []);

  // Route all single-value HTML selects through one NEXORA picker surface.
  // The original select remains authoritative; bubbling native events preserve React form state.
  useEffect(() => {
    let backdrop: HTMLDivElement | null = null;
    let activeSelect: HTMLSelectElement | null = null;
    let previousFocus: HTMLElement | null = null;
    // A touch that opens the picker can deliver its synthesized click to the
    // newly-created backdrop. Ignore backdrop dismissal during that carry-over.
    let pickerOpenedAt = 0;
    const closePicker = () => {
      if (!backdrop) return;
      backdrop.classList.remove("open");
      activeSelect?.removeAttribute("data-nx-picker");
      activeSelect = null;
      document.body.style.overflow = "";
      previousFocus?.focus();
      previousFocus = null;
    };
    const openNexoraPicker = (select: HTMLSelectElement) => {
      if (select.disabled || select.multiple || select.size > 1) return;
      if (!backdrop) {
        backdrop = document.createElement("div");
        backdrop.id = "nxPickerBackdrop";
        backdrop.className = "nx-picker-backdrop nx-theme";
        const sheet = document.createElement("section");
        sheet.className = "nx-picker-sheet nx-sheet";
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-modal", "true");
        const head = document.createElement("div");
        head.className = "nx-picker-head";
        const title = document.createElement("span");
        title.id = "nxPickerTitle";
        const close = document.createElement("button");
        close.type = "button";
        close.className = "nx-picker-close";
        close.setAttribute("aria-label", "Close picker");
        close.textContent = "✕";
        const list = document.createElement("div");
        list.id = "nxPickerList";
        list.className = "nx-picker-list";
        list.setAttribute("role", "listbox");
        head.append(title, close);
        sheet.append(head, list);
        backdrop.append(sheet);
        document.body.append(backdrop);
        close.addEventListener("click", closePicker);
        // Keep interactions inside the sheet from reaching the backdrop.
        sheet.addEventListener("click", (event) => event.stopPropagation());
        backdrop.addEventListener("click", (event) => {
          if (event.target !== backdrop) return;
          // Android can dispatch the synthesized tap after the overlay is mounted. Keep the
          // first carry-over click from dismissing the sheet; the explicit close control
          // remains available immediately.
          if (performance.now() - pickerOpenedAt < 600) return;
          closePicker();
        });
      }
      activeSelect = select;
      previousFocus = select;
      select.setAttribute("data-nx-picker", "open");
      const title = backdrop.querySelector<HTMLElement>("#nxPickerTitle");
      const list = backdrop.querySelector<HTMLElement>("#nxPickerList");
      if (!title || !list) return;
      title.textContent = select.getAttribute("aria-label") || select.labels?.[0]?.textContent?.trim() || "Select an option";
      list.replaceChildren();
      Array.from(select.options).forEach((option) => {
        if (option.hidden) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nx-picker-opt";
        button.disabled = option.disabled || Boolean(option.parentElement?.matches("optgroup:disabled"));
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", String(option.value === select.value));
        if (option.value === select.value) button.classList.add("is-selected");
        const label = document.createElement("span");
        label.textContent = option.label || option.textContent || option.value;
        const meta = document.createElement("span");
        meta.className = "nx-picker-meta";
        if (option.dataset.badge) meta.textContent = option.dataset.badge;
        const radio = document.createElement("span");
        radio.className = "nx-radio";
        radio.setAttribute("aria-hidden", "true");
        button.append(label, meta, radio);
        button.addEventListener("click", () => {
          if (!activeSelect) return;
          const valueSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
          if (valueSetter) valueSetter.call(activeSelect, option.value);
          else activeSelect.value = option.value;
          activeSelect.dispatchEvent(new Event("input", { bubbles: true }));
          activeSelect.dispatchEvent(new Event("change", { bubbles: true }));
          closePicker();
        });
        list.append(button);
      });
      document.body.style.overflow = "hidden";
      pickerOpenedAt = performance.now();
      backdrop.classList.add("open");
      window.requestAnimationFrame(() => backdrop?.querySelector<HTMLButtonElement>(".nx-picker-opt:not(:disabled)")?.focus());
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const select = target.closest("select");
      if (!(select instanceof HTMLSelectElement) || select.disabled || select.multiple || select.size > 1) return;
      event.preventDefault();
      openNexoraPicker(select);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && backdrop?.classList.contains("open")) { event.preventDefault(); closePicker(); return; }
      const target = event.target;
      if (!(target instanceof HTMLSelectElement) || target.disabled || target.multiple || target.size > 1) return;
      if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") { event.preventDefault(); openNexoraPicker(target); }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      backdrop?.remove();
      document.body.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const dock = mobileDockRef.current;
    if (!dock) {
      root.style.setProperty("--app-dock-h", "0px");
      return;
    }
    const measureDock = () => {
      const rect = dock.getBoundingClientRect();
      const computed = window.getComputedStyle(dock);
      const safeInset = Number.parseFloat(computed.paddingBottom) || 0;
      root.style.setProperty("--app-dock-h", `${Math.max(0, rect.height - safeInset)}px`);
    };
    measureDock();
    const observer = new ResizeObserver(measureDock);
    observer.observe(dock);
    window.addEventListener("resize", measureDock);
    window.addEventListener("orientationchange", measureDock);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureDock);
      window.removeEventListener("orientationchange", measureDock);
      root.style.setProperty("--app-dock-h", "0px");
    };
  }, [isAuthRoute, activeConversation, isProfileHub, isCreatorForge, isChronoStudio, isMessagesInbox, keyboardOpen]);

  // App-wide media lifecycle: pause videos when they scroll out of view,
  // the route changes, or the app is backgrounded/closed.
  useEffect(() => {
    const pauseElement = (element: Element) => {
      if (element instanceof HTMLVideoElement) {
        element.pause();
        element.preload = "none";
      } else if (element instanceof HTMLIFrameElement && (element.src.includes("youtube.com/embed/") || element.src.includes("youtube-nocookie.com/embed/"))) {
        try {
          element.contentWindow?.postMessage(JSON.stringify({
            event: "command", func: "pauseVideo", args: [],
          }), "*");
        } catch { /* Player may not be ready. */ }
      }
    };
    const pauseAll = () => document.querySelectorAll("video, iframe[src*='youtube']").forEach(pauseElement);
    const observer = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.25) {
              pauseElement(entry.target);
            } else if (entry.target instanceof HTMLVideoElement && entry.target.preload === "none") {
              entry.target.preload = "metadata";
            }
          });
        }, { threshold: [0, 0.25, 0.5] })
      : null;
    const prepareNode = (node: Node) => {
      if (!(node instanceof Element)) return;
      const media = [
        ...(node.matches("video, iframe[src*='youtube']") ? [node] : []),
        ...Array.from(node.querySelectorAll("video, iframe[src*='youtube']")),
      ];
      media.forEach((element) => {
        if (element instanceof HTMLVideoElement) {
          element.playsInline = true;
          if (element.preload === "auto") element.preload = "metadata";
        } else if (element instanceof HTMLIFrameElement) {
          if (element.getBoundingClientRect().top > window.innerHeight * 1.25) element.loading = "lazy";
        }
        observer?.observe(element);
      });
      node.querySelectorAll("img").forEach((image) => {
        image.decoding = "async";
        if (image.getBoundingClientRect().top > window.innerHeight * 1.25 && image.loading === "eager") image.loading = "lazy";
      });
    };
    prepareNode(document.documentElement);
    const mutations = new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach(prepareNode));
    });
    mutations.observe(document.documentElement, { childList: true, subtree: true });
    const onVisibility = () => { if (document.visibilityState !== "visible") pauseAll(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pauseAll);
    window.addEventListener("beforeunload", pauseAll);
    return () => {
      mutations.disconnect();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pauseAll);
      window.removeEventListener("beforeunload", pauseAll);
      pauseAll();
    };
  }, [path]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "NEXORA_OUTBOX_SYNC") {
        window.dispatchEvent(new Event("nexora:outbox-sync"));
      }
    };
    const onOnline = () => window.dispatchEvent(new Event("nexora:outbox-sync"));
    navigator.serviceWorker.addEventListener("message", onMessage);
    window.addEventListener("online", onOnline);
    void navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .then((registration) => registration.update())
      .catch((error) => {
        console.warn("NEXORA offline support could not be registered:", error);
      });
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
      window.removeEventListener("online", onOnline);
    };
  }, []);
  useEffect(() => {
    const recoverDownloads = () => { void resumeInterruptedCommuteDownloads(); };
    const pauseDownloads = () => { void pauseOfflineCommuteDownloads(); };
    recoverDownloads();
    const recoveryInterval = window.setInterval(recoverDownloads, 30_000);
    window.addEventListener("online", recoverDownloads);
    window.addEventListener("offline", pauseDownloads);
    return () => {
      window.clearInterval(recoveryInterval);
      window.removeEventListener("online", recoverDownloads);
      window.removeEventListener("offline", pauseDownloads);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    let syncing = false;

    const syncAllQueuedMessages = async () => {
      if (!active || syncing || !navigator.onLine) return;
      syncing = true;
      try {
        const queued = await getQueuedMessages(user.id);
        const visited = new Set<string>();
        let sentCount = 0;

        for (const item of queued) {
          const key = item.kind + ":" + item.conversationId;
          if (visited.has(key)) continue;
          visited.add(key);
          const result = await flushOfflineMessages(
            supabase as any,
            user.id,
            item.kind,
            item.conversationId,
          );
          sentCount += result.sent;
          if (result.error) {
            console.warn("NEXORA could not sync a queued message yet:", result.error);
          }
        }

        if (active && sentCount > 0) {
          window.dispatchEvent(new Event("nexora:outbox-updated"));
        }
      } catch (error) {
        console.warn("NEXORA offline message sync will retry:", error);
      } finally {
        syncing = false;
      }
    };

    void syncAllQueuedMessages();
    window.addEventListener("online", syncAllQueuedMessages);
    window.addEventListener("nexora:outbox-sync", syncAllQueuedMessages);
    return () => {
      active = false;
      window.removeEventListener("online", syncAllQueuedMessages);
      window.removeEventListener("nexora:outbox-sync", syncAllQueuedMessages);
    };
  }, [user?.id]);

  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setIsPlatformAdmin(false);
      return () => { active = false; };
    }
    void (supabase as any).rpc("my_is_platform_admin").then(({ data, error }: { data: unknown; error: unknown }) => {
      if (active) setIsPlatformAdmin(!error && data === true);
    });
    return () => { active = false; };
  }, [user?.id]);
  useEffect(() => {
    const isTextEntry = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.matches("input:not([type='file']):not([type='button']):not([type='submit']), textarea, [contenteditable='true']") ||
        target.isContentEditable);

    const updateKeyboardState = () => {
      const viewport = window.visualViewport;
      const viewportReduced = Boolean(viewport && window.innerHeight - viewport.height > 120);
      setKeyboardOpen(viewportReduced || isTextEntry(document.activeElement));
    };
    const handleFocusOut = () => window.setTimeout(updateKeyboardState, 0);

    document.addEventListener("focusin", updateKeyboardState);
    document.addEventListener("focusout", handleFocusOut);
    window.addEventListener("resize", updateKeyboardState);
    window.visualViewport?.addEventListener("resize", updateKeyboardState);
    updateKeyboardState();
    return () => {
      document.removeEventListener("focusin", updateKeyboardState);
      document.removeEventListener("focusout", handleFocusOut);
      window.removeEventListener("resize", updateKeyboardState);
      window.visualViewport?.removeEventListener("resize", updateKeyboardState);
    };
  }, []);

  const navItems = isPlatformAdmin
    ? [...nav, { to: "/admin/finance" as const, label: "Admin Finance", icon: ShieldCheck }]
    : nav;
  const isFeaturePage =
    path.startsWith("/admin") ||
    moreLinks.some(({ to }) => path === to || path.startsWith(`${to}/`));

  // Track authenticated activity across every page rendered inside AppShell.
  useEffect(() => {
    if (!user?.id) return;

    const updateLastSeen = async () => {
      if (document.visibilityState !== "visible") return;
      await (supabase as any)
        .from("user_presence")
        .upsert(
          { user_id: user.id, last_seen: new Date().toISOString() },
          { onConflict: "user_id" }
        );
    };

    void updateLastSeen();
    const interval = window.setInterval(() => void updateLastSeen(), 30000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void updateLastSeen();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", updateLastSeen);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", updateLastSeen);
    };
  }, [user?.id]);

  const [remoteUnread, setRemoteUnread] = useState(0);
  useEffect(() => {
    if (!user) {
      setRemoteUnread(0);
      return;
    }
    let active = true;
    const refreshUnread = async () => {
      const { count, error } = await (supabase as any)
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", user.id)
        .is("read_at", null);
      if (active && !error) setRemoteUnread(count ?? 0);
    };
    void refreshUnread();
    const channel = supabase
      .channel(`notification-badge:${user.id}`, { config: { private: true } })
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "notifications",
        filter: `recipient_id=eq.${user.id}`,
      }, () => void refreshUnread())
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);
  useEffect(() => {
    if (!createSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCreateSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createSheetOpen]);

  useEffect(() => {
    const openCreate = () => setCreateSheetOpen(true);
    window.addEventListener("nexora:open-create", openCreate);
    return () => window.removeEventListener("nexora:open-create", openCreate);
  }, []);

  const selectCreateOption = (option: string) => {
    setCreateSheetOpen(false);
    if (option === "live") { void navigate({ to: "/live" }); return; }
    if (option === "ad") { void navigate({ to: "/promote-content" }); return; }
    if (option === "channel") { void navigate({ to: "/channels" }); return; }
    if (option === "highlights") { void navigate({ to: "/highlights" }); return; }
    if (option === "story") { void navigate({ to: "/stories/create" }); return; }
    try { window.sessionStorage.setItem("nexora:create-type", option); } catch { /* Storage may be unavailable. */ }
    void navigate({ to: "/create" });
  };

  const noticeCount = notices.filter((n) => !n.read).length + remoteUnread;
  const unread = conversations.reduce((a, c) => a + c.unread, 0);

  return (
    <div className="nx-theme min-h-screen md:pl-20 lg:pl-60">
      {/* Desktop rail */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col border-r bg-sidebar px-3 py-5 md:flex lg:w-60">
        <Link to="/" className="mb-8 flex items-center gap-2 px-2" aria-label="NEXORA home">
          <NexoraMark className="h-9 w-9 rounded-xl shadow-glow" />
          <span className="hidden font-display text-xl font-bold tracking-tight lg:block">
            NEXORA
          </span>
        </Link>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto" aria-label="Main">
          {navItems.map(({ to, label, icon: Icon }) => {
            const active = isCallsHubActiveNavItem(path, to);
            return (
              <Link
                key={to}
                to={to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition duration-200",
                  active
                    ? "bg-gradient-to-r from-violet-500/15 via-fuchsia-500/10 to-cyan-400/10 text-foreground shadow-sm ring-1 ring-inset ring-primary/15"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <Icon className={cn("h-5 w-5 shrink-0", active && "text-primary drop-shadow-[0_0_8px_hsl(var(--primary)/0.45)]")} aria-hidden />
                <span className="hidden lg:inline">{label}</span>
                {to === "/messages" && unread > 0 && (
                  <span className="ml-auto hidden rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground lg:inline">
                    {unread}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="hidden rounded-2xl border bg-card p-3 lg:block">
          <div className="flex items-center gap-2">
            <Avatar name={passport.name} size={34} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{passport.name}</p>
              <p className="text-xs text-muted-foreground">Pulse rep {passport.reputation}</p>
            </div>
          </div>
        </div>
      </aside>

      {!activeConversation && !isProfileHub && !isPublicProfile && path !== "/messages" && !isCallsHub && (
      <>
      {/* Top bar */}
      <header className={cn("glass sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 md:px-6", (isCreatorForge || isChronoStudio) && "hidden")}>
        {isFeaturePage ? (
          <Link
            to="/hub"
            search={{}}
            className="inline-flex min-w-0 items-center gap-2 rounded-full px-1 py-2 text-sm font-semibold transition hover:text-primary"
            aria-label="Back to Tools & Services"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">Tools &amp; Services</span>
          </Link>
        ) : (
          <Link to="/" className="flex items-center gap-2 md:hidden" aria-label="NEXORA home">
            <NexoraMark className="h-8 w-8 rounded-lg" />
            <span className="font-display text-lg font-bold">NEXORA</span>
          </Link>
        )}
        <Link
          to="/explore"
          search={{ post: "" }}
          className="hidden items-center gap-2 text-sm text-muted-foreground sm:flex"
          aria-label="Universal search"
        >
          <Search className="h-4 w-4" />
          Search NEXORA
        </Link>
        <div className="ml-auto flex items-center gap-2">
          {relay.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={syncRelay}
              disabled={!online}
              className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent disabled:opacity-60"
              aria-label={`Offline relay: ${relay.length} queued. ${online ? "Sync now" : "Waiting for connection"}`}
            >
              <CloudUpload className="h-3.5 w-3.5" aria-hidden /> {relay.length} queued
              {online ? " · Sync" : ""}
            </Button>
          )}
          <div
            role="status"
            aria-live="polite"
            aria-label={online ? "Internet connection available" : "No internet connection"}
            title={online ? "Internet connection available" : "Offline — saved content and queued actions remain available"}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold",
              online ? "border-border text-success" : "border-destructive/40 bg-destructive/10 text-destructive",
            )}
          >
            {online ? (
              <Wifi className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <WifiOff className="h-3.5 w-3.5" aria-hidden />
            )}
            {online ? "Online" : "Offline"}
          </div>
          <OfflineActivityPanel />
          <Link
            to="/live"
            className="flex items-center gap-1 rounded-full bg-destructive px-2.5 py-1 text-xs font-bold text-destructive-foreground"
            aria-label="LIVE now"
          >
            <Radio className="h-3.5 w-3.5" />
            LIVE
          </Link>
          <Link
            to="/ai"
            className="hidden h-9 w-9 place-items-center rounded-full hover:bg-muted sm:grid"
            aria-label="AI assistant"
          >
            <Sparkles className="h-5 w-5" />
          </Link>
          <Button asChild variant="ghost" size="icon" className="relative rounded-full">
            <Link to="/notifications" aria-label={noticeCount > 0 ? `Notifications, ${noticeCount} unread` : "Notifications"}>
              <Bell className="h-5 w-5" />
              {noticeCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground shadow-sm">
                  {noticeCount > 9 ? "9+" : noticeCount}
                </span>
              )}
            </Link>
          </Button>
        </div>
      </header>
      </>
      )}

      <main
        data-testid="nexora-app-page"
        className={cn(
          "nx-app-page min-w-0 w-full max-w-none overflow-x-clip",
          isFullScreenEditor
            ? "h-[100dvh] overflow-hidden p-0"
            : isAuthRoute
              ? "overflow-visible p-0"
              : activeConversation
                ? "overflow-x-hidden p-0"
                : isCallsHub
                  ? "h-[calc(100dvh-var(--app-dock-h))] overflow-y-auto overflow-x-hidden p-0"
                  : isMessagesInbox
                    ? "h-[calc(100dvh-70px)] overflow-hidden p-0"
                  : isHubMiniApp
                    ? "h-[calc(100dvh-56px-52px-env(safe-area-inset-bottom,0px))] overflow-hidden p-0 md:h-[calc(100dvh-56px)]"
                    : (path === "/wallet" || path === "/explore" || path === "/search")
                      ? "h-[calc(100dvh-3.5rem)] overflow-hidden p-0"
                      : isProfileHub
                        ? "h-[calc(100dvh-var(--app-dock-h))] overflow-hidden p-0"
                        : isPublicProfile
                          ? "px-0 pb-28 pt-0 md:pb-12"
                          : "px-3 pb-28 pt-3 md:px-5 md:pb-12",
          !activeConversation && keyboardOpen && !isHubMiniApp && "pb-5",
        )}
      >
        {!isAuthRoute && !isFullScreenEditor && !isHubMiniApp && <NexoraStories showTray={path === "/"} />}
        {children}
      </main>

      {/* Mobile bottom nav */}
      {shouldRenderMobileDock(isAuthRoute, keyboardOpen, path) && <nav
        ref={mobileDockRef}
        aria-label="Main"
        className="glass fixed inset-x-0 bottom-0 z-40 grid h-[calc(64px+env(safe-area-inset-bottom))] grid-cols-7 items-center gap-0 border-t px-1 pb-[env(safe-area-inset-bottom)] pt-0 backdrop-blur-2xl md:hidden"
      >
        {navItems
          .filter((n) => mobileNavSet.has(n.to))
          .map(({ to, label, icon: Icon }) => {
            const active = to === "/" ? path === "/" : path.startsWith(to);
            if (to === "/create")
              return (
                <button
                  key={to}
                  type="button"
                  aria-label="Create"
                  onClick={() => setCreateSheetOpen(true)}
                  className="mx-auto grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-500 to-cyan-400 text-white shadow-[0_4px_18px_rgba(168,85,247,0.35)] ring-1 ring-white/20 transition-transform active:scale-95"
                >
                  <PlusSquare className="h-5 w-5" />
                </button>
              );
            return (
              <Link
                key={to}
                to={to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] leading-none transition-all duration-200",
                  active
                    ? "bg-gradient-to-t from-violet-500/15 via-fuchsia-500/[0.06] to-transparent font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("h-5 w-5 transition-all duration-200", active && "scale-110 text-primary drop-shadow-[0_0_8px_hsl(var(--primary)/0.45)]")} aria-hidden />
                {label}
                {to === "/messages" && unread > 0 && (
                  <span className="absolute right-2 top-0 h-2 w-2 rounded-full bg-primary" />
                )}
              </Link>
            );
          })}
      </nav>}
      {createSheetOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/65 backdrop-blur-[1px] md:items-center md:p-4"
          onClick={() => setCreateSheetOpen(false)}
          data-testid="nexora-create-sheet-backdrop"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Create"
            className="w-full max-w-md animate-in slide-in-from-bottom duration-200 rounded-t-3xl border border-white/10 bg-[#16171D] pb-[max(env(safe-area-inset-bottom),1.25rem)] text-white shadow-2xl md:rounded-3xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex justify-center pt-3 pb-2"><span className="h-1 w-10 rounded-full bg-white/30" /></div>
            <div className="flex items-center justify-center border-b border-white/10 px-5 pb-3">
              <h2 className="text-center text-base font-bold tracking-tight">Create</h2>
              <button type="button" onClick={() => setCreateSheetOpen(false)} aria-label="Close create menu" className="absolute right-4 grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[75vh] divide-y divide-white/10 overflow-y-auto">
              {([
                { id: "reel", label: "Reel", Icon: Clapperboard },
                { id: "video", label: "Video", Icon: Video },
                { id: "edits", label: "Edits", Icon: Scissors, badge: "New" },
                { id: "post", label: "Post", Icon: LayoutGrid },
                { id: "story", label: "Story", Icon: CirclePlus },
                { id: "highlights", label: "Highlights", Icon: Heart },
                { id: "live", label: "Live", Icon: Radio },
                { id: "ad", label: "Ad", Icon: TrendingUp },
                { id: "channel", label: "Channel", Icon: Megaphone },
              ] as const).map(({ id, label, Icon, ...meta }) => (
                <button key={id} type="button" onClick={() => selectCreateOption(id)} className="flex w-full items-center justify-between px-5 py-3.5 text-left transition hover:bg-white/5 active:bg-white/10">
                  <span className="flex items-center gap-4"><Icon className="h-6 w-6 text-white/90" strokeWidth={1.75} /><span className="text-[15px] font-medium">{label}</span></span>
                  {"badge" in meta && meta.badge && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold">{meta.badge}</span>}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export const moreLinks = nav.filter((n) => !mobileNavSet.has(n.to));
