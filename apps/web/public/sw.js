// SPDX-License-Identifier: AGPL-3.0-only
// Incursion offline shell (registered by app/entry.client.tsx in production).
//
// - Page loads: the network first; with no network, the last app shell. The work itself comes from
//   the local copy in the browser, and edits made offline are queued and sent on reconnect.
// - Build files (/assets/*, named by their content): kept once loaded, so a page from an earlier
//   build can still load the files it was built with after a deploy.
// - Never touches /api/, public pages (/spaces/), or other origins.
// - Push: shows each message the server sends (apps/edge/src/auth/push.ts), and opens its work item when pressed.

const SHELL = "qq-shell-v1";
const ASSETS = "qq-assets-v1";
const MAX_ASSETS = 800;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const keepShell = async (response) => {
  const cache = await caches.open(SHELL);
  await cache.put("/", response);
};

// Trimming lists every cached file, so it runs after every TRIM_EVERY new files, not after each one.
const TRIM_EVERY = 100;
let putsSinceTrim = 0;

const trimAssets = async () => {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  if (keys.length > MAX_ASSETS)
    await Promise.all(keys.slice(0, keys.length - MAX_ASSETS).map((key) => cache.delete(key)));
};

// The page gets the file as soon as it arrives; keeping a copy happens in the background. After a
// deploy every file is new, and waiting for each copy (and a full listing of the cache) before
// answering held the first screen back by many seconds.
const assetFromCacheOrNetwork = async (event) => {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  // A missing file comes back as the app's HTML page; never keep that as a script.
  const type = response.headers.get("content-type") || "";
  if (response.ok && !type.includes("text/html")) {
    const copy = response.clone();
    putsSinceTrim += 1;
    const trim = putsSinceTrim >= TRIM_EVERY;
    if (trim) putsSinceTrim = 0;
    event.waitUntil(cache.put(event.request, copy).then(() => (trim ? trimAssets() : undefined)));
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path.startsWith("/spaces/") || path === "/collaboration") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // The app shell only (not the static pages such as /privacy.html).
          if (response.ok && !path.endsWith(".html")) event.waitUntil(keepShell(response.clone()));
          return response;
        })
        .catch(async () => (await caches.match("/", { cacheName: SHELL })) || Response.error())
    );
    return;
  }

  if (path.startsWith("/assets/")) event.respondWith(assetFromCacheOrNetwork(event));
});

// Always shows something: Safari takes the permission away from a site that receives a push silently.
self.addEventListener("push", (event) => {
  const { title, body, url } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/qwertyqas-icon-192.png", data: url }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data));
});
