// SPDX-License-Identifier: AGPL-3.0-only
// Qwertyqas offline shell (registered by app/entry.client.tsx in production).
//
// - Page loads: the network first; with no network, the last app shell. The work itself comes from
//   the local copy in the browser, and edits made offline are queued and sent on reconnect.
// - Build files (/assets/*, named by their content): kept once loaded, so a page from an earlier
//   build can still load the files it was built with after a deploy.
// - Never touches /api/, public pages (/spaces/), or other origins.

const SHELL = "qq-shell-v1";
const ASSETS = "qq-assets-v1";
const MAX_ASSETS = 800;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const keepShell = async (response) => {
  const cache = await caches.open(SHELL);
  await cache.put("/", response);
};

const assetFromCacheOrNetwork = async (request) => {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  // A missing file comes back as the app's HTML page; never keep that as a script.
  const type = response.headers.get("content-type") || "";
  if (response.ok && !type.includes("text/html")) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    if (keys.length > MAX_ASSETS)
      await Promise.all(keys.slice(0, keys.length - MAX_ASSETS).map((key) => cache.delete(key)));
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

  if (path.startsWith("/assets/")) event.respondWith(assetFromCacheOrNetwork(request));
});
