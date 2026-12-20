// Keeps Box's app shell on the device so the home-screen app opens instantly and still loads offline.
// Box data always comes from the network: /api requests and stored files are never cached here.

const SHELL = "box-shell-v1";
const ASSETS = "box-assets-v1";
const FONTS = "box-fonts-v1";
// What another app shared to the installed app, until the /share page sends it (src/lib/share-inbox.ts).
const SHARE = "box-share-v1";
const CACHES = [SHELL, ASSETS, FONTS, SHARE];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) =>
        cache.addAll(["/", "/manifest.json", "/apple-icon.png", "/icon0.svg"]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !CACHES.includes(key)).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// The installed app asks for every built file up front, so pages it hasn't opened yet still work offline.
// Files from earlier deploys are dropped, since the server no longer has them either.
self.addEventListener("message", (event) => {
  if (event.data === "precache") event.waitUntil(precacheAssets());
});

async function precacheAssets() {
  const response = await fetch("/asset-manifest.json", { cache: "no-cache" });
  if (!response.ok) return;
  const files = new Set();
  for (const chunk of Object.values(await response.json())) {
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      files.add(new URL("/" + file, self.location.origin).href);
    }
  }
  const cache = await caches.open(ASSETS);
  for (const request of await cache.keys()) {
    if (!files.has(request.url)) await cache.delete(request);
  }
  await Promise.all(
    [...files].map(async (url) => {
      if (!(await cache.match(url))) await cache.add(url).catch(() => {});
    }),
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "POST" && url.origin === self.location.origin && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") return;

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return;
    // A link to a file, such as the iOS Shortcut, goes straight to the network: iOS Safari mishandles downloads a
    // service worker answers, and saving the file as the app shell would replace the home page.
    if (request.mode === "navigate" && /\.[^/]+$/.test(url.pathname)) return;
    // Every route is the same single-page app, so pages load fresh when online and from the saved shell offline.
    if (request.mode === "navigate") {
      event.respondWith(networkFirst(request, SHELL, "/"));
      return;
    }
    // Built files have a content hash in their names, so a saved copy never goes stale.
    if (url.pathname.startsWith("/assets/")) {
      event.respondWith(cacheFirst(request, ASSETS));
      return;
    }
    event.respondWith(networkFirst(request, SHELL, url.pathname));
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(request, FONTS));
  }
});

// The Android share sheet posts here (the manifest's share_target). Only the latest share is kept, and the
// /share page asks which box it goes in.
async function receiveShare(request) {
  const form = await request.formData();
  await caches.delete(SHARE);
  const cache = await caches.open(SHARE);
  const field = (name) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const files = form.getAll("files").filter((f) => typeof f !== "string" && f.size > 0);
  await Promise.all(
    files.map((file, i) =>
      cache.put(
        `/share-inbox/${i}`,
        new Response(file, {
          headers: {
            "Content-Type": file.type || "application/octet-stream",
            "X-Filename": encodeURIComponent(file.name || "file"),
          },
        }),
      ),
    ),
  );
  await cache.put(
    "/share-inbox/meta",
    Response.json({ title: field("title"), text: field("text"), url: field("url"), files: files.length }),
  );
  return Response.redirect(new URL("/share", self.location.origin).href, 303);
}

async function networkFirst(request, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(key, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(key);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") cache.put(request, response.clone());
  return response;
}
