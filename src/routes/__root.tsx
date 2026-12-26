import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { WorkspaceProvider } from "@/features/core/workspace";
import { AppProvider } from "@/features/core/store";
import { AppShell } from "@/components/nexora/AppShell";
import { CallProvider } from "@/components/nexora/CallProvider";
import { NexoraConfirmProvider } from "@/components/nexora/NexoraConfirmProvider";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function isStaleAssetError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name}: ${error.message} ${error.stack ?? ""}` : String(error ?? "");
  return /failed to fetch dynamically imported module|loading chunk|chunkloaderror|importing a module script failed/i.test(message);
}

async function repairStaleAppAssets() {
  // Preserve the media pack and offline outbox; only discard the cached app shell.
  await caches.delete("nexora-shell-v3").catch(() => undefined);
  const registration = await navigator.serviceWorker?.getRegistration("/").catch(() => undefined);
  await registration?.update().catch(() => undefined);
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set("__nexora_asset_recovery", String(Date.now()));
  window.location.replace(nextUrl.toString());
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const staleAsset = isStaleAssetError(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {staleAsset ? "Updating NEXORA" : "This page didn't load"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {staleAsset
            ? "This screen is using an older app file. Repair the app shell and retry this page."
            : "Something went wrong on our end. You can try refreshing or head back home."}
        </p>
        <details className="mt-4 w-full rounded-lg border border-border p-3 text-left text-xs">
          <summary className="cursor-pointer font-medium">Technical error details</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-muted-foreground">
            {error instanceof Error ? error.stack || error.message : String(error ?? "Unknown error")}
          </pre>
        </details>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (staleAsset && navigator.onLine) {
                void repairStaleAppAssets();
                return;
              }
              router.invalidate();
              reset();
              window.location.reload();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {staleAsset ? "Repair app & retry" : "Try again"}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "NEXORA" },
      {
        name: "description",
        content: "NEXORA — one ecosystem for video, social, messaging, AI, discovery and wallet.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/nexora-icon.svg", type: "image/svg+xml" },
      { rel: "alternate icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { name: "theme-color", content: "#101018" },
      { name: "mobile-web-app-capable", content: "yes" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <WorkspaceProvider>
        <AppProvider>
          <AppShell>
            <NexoraConfirmProvider>
              <CallProvider>
                <Outlet />
              </CallProvider>
            </NexoraConfirmProvider>
          </AppShell>
          <Toaster position="top-center" theme="dark" />
        </AppProvider>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}
