const SHELL_CACHE = "resonare-shell-v1";
const DATA_CACHE = "resonare-data-v1";
const MEDIA_CACHE = "resonare-media-v1";
const ALL_CACHES = new Set([SHELL_CACHE, DATA_CACHE, MEDIA_CACHE]);

const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !ALL_CACHES.has(k)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function isReadOnlyBookApi(pathname) {
  return (
    pathname === "/api/books" ||
    pathname === "/api/series" ||
    pathname === "/api/flags" ||
    /^\/api\/books\/[^/]+\/read$/.test(pathname) ||
    /^\/api\/books\/[^/]+\/comments$/.test(pathname)
  );
}

function isContentAddressedImage(pathname) {
  return /^\/api\/chapter-scenes\/[^/]+\/image\/[^/]+$/.test(pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("range")) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache auth, costs, or streaming audio range endpoints
  if (
    url.pathname.startsWith("/api/auth/") ||
    url.pathname.startsWith("/api/costs") ||
    url.pathname.includes("/audio/")
  ) {
    return;
  }

  // Immutable Vite hashed assets & static icons: cache-first
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/favicon.svg"
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      }),
    );
    return;
  }

  // Content-addressed scene illustrations: cache-first
  if (isContentAddressedImage(url.pathname)) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      }),
    );
    return;
  }

  // Read-only book/series API: network-first with offline cache fallback
  if (isReadOnlyBookApi(url.pathname)) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const cached = await cache.match(req);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: "Offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
      }),
    );
    return;
  }

  // App navigation: network-first so fresh HTML & dynamic OG meta load online, cached shell offline
  if (req.mode === "navigate") {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) cache.put("/", fresh.clone());
          return fresh;
        } catch {
          return (await cache.match(req)) || (await cache.match("/")) || Response.error();
        }
      }),
    );
  }
});
