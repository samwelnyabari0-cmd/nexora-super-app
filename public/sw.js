const SHELL_CACHE = "nexora-shell-v3";
const MEDIA_CACHE = "nexora-commute-media-v1";
const OFFLINE_PAGE = "/offline.html";
const APP_ROOT = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll([OFFLINE_PAGE, "/nexora-icon.svg", "/manifest.webmanifest"])).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Keep two prior shell generations so already-open tabs can still fetch
    // their immutable, content-hashed chunks after a deployment.
    const shellKeys = keys.filter((key) => /^nexora-shell-v\d+$/.test(key)).sort((a, b) => {
      const versionA = Number(a.match(/\d+$/)?.[0] ?? 0);
      const versionB = Number(b.match(/\d+$/)?.[0] ?? 0);
      return versionB - versionA;
    });
    const retained = new Set([SHELL_CACHE, ...shellKeys.filter((key) => key !== SHELL_CACHE).slice(0, 2)]);
    await Promise.all(shellKeys.filter((key) => !retained.has(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});


self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() ?? "" }; }
  const isCall = payload.type === "incoming-call";
  const isMessage = payload.type === "new-message";
  const isChannel = payload.type === "channel-update";
  const title = payload.title || (isCall ? "Incoming NEXORA call" : isMessage ? "New message" : isChannel ? "New channel update" : "NEXORA");
  const options = {
    body: payload.body || (isCall ? "Someone is calling you." : isMessage ? "You have a new message." : isChannel ? "A channel has a new update." : "You have a new notification."),
    icon: "/nexora-icon.svg",
    badge: "/nexora-icon.svg",
    tag: isCall && payload.callId ? "nexora-call-" + payload.callId : (payload.tag || (isMessage && payload.messageId ? "nexora-message-" + payload.messageId : "nexora-notification")),
    renotify: isCall || isMessage,
    requireInteraction: isCall,
    vibrate: isCall ? [450, 250, 450, 250, 700] : isMessage ? [180, 100, 180] : undefined,
    data: { url: isCall ? "/calls" : (payload.url || "/notifications"), callId: payload.callId || null, messageId: payload.messageId || null, channelId: payload.channelId || null, type: payload.type || "notification" },
    actions: isCall ? [{ action: "open-call", title: "Open call" }] : isMessage ? [{ action: "open-message", title: "Open chat" }] : isChannel ? [{ action: "open-channel", title: "Open channel" }] : [{ action: "open", title: "Open" }]
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.url || "/notifications";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        if ("navigate" in client) await client.navigate(new URL(target, self.location.origin).href).catch(() => undefined);
        await client.focus();
        client.postMessage({
          type: data.type === "incoming-call" ? "NEXORA_OPEN_CALL" : data.type === "channel-update" ? "NEXORA_OPEN_CHANNEL" : "NEXORA_OPEN_NOTIFICATION",
          callId: data.callId || null,
          messageId: data.messageId || null,
          channelId: data.channelId || null,
        });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/__nexora_offline__/")) {
    event.respondWith(serveCachedMedia(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          // Cache each successfully loaded app route. Users often open Creator
          // Studio from a deep link, so caching only "/" leaves that route with
          // no offline document fallback after a transient navigation failure.
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        // The cached root document is the application shell, not cached route data.
        // Let the client router resolve the requested deep link after its JS bundles
        // load; never cache or replay authenticated API responses as route HTML.
        const cachedRoute = await caches.match(request, { cacheName: SHELL_CACHE });
        const shell = cachedRoute || await caches.match(APP_ROOT, { cacheName: SHELL_CACHE });
        if (shell) {
          const headers = new Headers(shell.headers);
          headers.set("X-NEXORA-OFFLINE", "1");
          return new Response(await shell.arrayBuffer(), {
            status: shell.status,
            statusText: shell.statusText,
            headers,
          });
        }
        return (await caches.match(OFFLINE_PAGE, { cacheName: SHELL_CACHE })) ||
          new Response("You are offline. Reconnect to load NEXORA.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname === "/manifest.webmanifest" || url.pathname.endsWith(".svg")) {
    event.respondWith((async () => {
      // Vite assets are content-hashed and immutable. Serve a known-good local
      // copy first; a 404 from a newer deployment must not strand an older tab.
      const cache = await caches.open(SHELL_CACHE);
      let cached = await cache.match(request);
      if (!cached && url.pathname.startsWith("/assets/")) {
        // An already-open tab may still request a chunk from the previous
        // deployment. Search retained shell generations before going online.
        const priorShells = (await caches.keys()).filter((key) => key.startsWith("nexora-shell-") && key !== SHELL_CACHE);
        for (const priorShell of priorShells) {
          cached = await caches.match(request, { cacheName: priorShell });
          if (cached) break;
        }
      }
      if (cached && url.pathname.startsWith("/assets/")) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(request, response.clone());
          return response;
        }
        return cached || response;
      } catch {
        return cached || new Response("", { status: 504 });
      }
    })());
  }
});

async function serveCachedMedia(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const url = new URL(request.url);
  const cached = await cache.match(new URL(url.pathname, self.location.origin).toString());
  if (!cached) return new Response("This item is not in your offline pack.", { status: 404 });
  const range = request.headers.get("range");
  if (!range) return cached;

  const blob = await cached.blob();
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return new Response(null, { status: 416 });
  const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]));
  const end = match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= blob.size) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + blob.size } });
  }
  const headers = new Headers(cached.headers);
  headers.set("Content-Range", "bytes " + start + "-" + end + "/" + blob.size);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(end - start + 1));
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}

self.addEventListener("sync", (event) => {
  if (event.tag !== "nexora-outbox-sync") return;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type: "NEXORA_OUTBOX_SYNC" });
  })());
});
