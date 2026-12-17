const CACHE_NAME = "dhevia-wealth-shell-v10";
const APP_SHELL = ["./", "./index.html", "./style.css", "./app.js", "./manifest.json", "./icon-192.png", "./icon-512.png", "./icon-maskable-192.png", "./icon-maskable-512.png", "./favicon.svg"];

self.addEventListener("install", (event) => {
  // satu file yang hilang tidak boleh menggagalkan pemasangan service worker
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.allSettled(APP_SHELL.map((u) => cache.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request, url = new URL(request.url);
  // Supabase/auth/API dan permintaan non-GET selalu langsung ke jaringan
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  event.respondWith(
    fetch(request).then((response) => {
      // hanya respons sukses (200) yang disimpan; 404 tidak pernah masuk cache
      if (response && response.ok && response.type === "basic") { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)); }
      return response;
    }).catch(() => caches.match(request).then((cached) => cached || (request.mode === "navigate" ? caches.match("./index.html") : Response.error())))
  );
});
