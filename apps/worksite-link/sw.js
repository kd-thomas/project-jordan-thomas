// JORDAN service worker: keeps the app shell available with no signal.
// Worksite data is never cached here. Pages keep their own copy of the
// last brief they loaded and say when it is out of date.
// Map tiles someone has already looked at are kept so jobsite maps still
// draw with no signal (up to TILE_LIMIT tiles, oldest dropped first).
const CACHE = "jordan-shell-v6"; // Bump on every release so phones drop the old app files.
const TILES = "jordan-tiles-v1";
const TILE_LIMIT = 1500;
const SHELL = [
  "/",
  "/worksite/",
  "/worksite/?panel=editor",
  "/worksite/crew.html",
  "/worksite/styles.css",
  "/worksite/app.js",
  "/worksite/crew.js",
  "/apps/jordan/app.js",
  "/apps/jordan/workday.js",
  "/apps/jordan/company.js",
  "/apps/jordan/photos.js",
  "/apps/jordan/api.js",
  "/apps/jordan/ui.js",
  "/apps/jordan/i18n.js",
  "/apps/jordan/es.js",
  "/apps/jordan/native.js",
  "/apps/jordan/app.css",
  "/apps/jordan/brand/wordmark.png",
  "/apps/jordan/brand/wordmark@3x.png",
  "/apps/jordan/brand/wordmark-light@3x.png",
  "/apps/worksite-link/config.js",
  "/apps/worksite-link/preview.js",
  "/apps/worksite-link/preview.css",
  "/apps/worksite-link/field-theme.css",
  "/apps/jordan/vendor/qrcode.js",
  "/apps/jordan/privacy.html",
  "/apps/jordan/doc.css",
  "/apps/worksite-link/icons/jordan-mark-128.png",
  "/apps/worksite-link/icons/jordan-app-192.png",
  "/apps/worksite-link/vendor/leaflet/leaflet.css",
  "/apps/worksite-link/vendor/leaflet/leaflet.js",
  "/apps/worksite-link/vendor/fonts/overpass-latin-600-normal.woff2",
  "/apps/worksite-link/vendor/fonts/overpass-latin-800-normal.woff2",
  "/apps/worksite-link/vendor/fonts/overpass-latin-900-normal.woff2",
  "/apps/worksite-link/vendor/fonts/dotgothic16-latin-400-normal.woff2",
];

// Each file is fetched on its own, so one missing file never leaves the
// phone without an offline copy of everything else.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((path) => cache.add(path).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE && key !== TILES) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "GET" && /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname)) {
    event.respondWith(tile(request));
    return;
  }
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    // Network first so crews always get the newest app; cached copy without signal.
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) (await caches.open(CACHE)).put(url.pathname + url.search, response.clone());
        return response;
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match(url.pathname + url.search, { ignoreSearch: url.pathname === "/worksite/crew.html" }))
          || (await cache.match(url.pathname, { ignoreSearch: true }))
          || cache.match("/");
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    const network = fetch(request).then(async (response) => {
      if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
      return response;
    }).catch(() => cached || Response.error());
    return cached || network;
  })());
});

// Network first so maps stay current; the saved tile when there is no signal.
let tileWrites = 0;
async function tile(request) {
  const cache = await caches.open(TILES);
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
      if (++tileWrites % 50 === 0) {
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - TILE_LIMIT))) await cache.delete(old);
      }
    }
    return response;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}
