const V = "dhevia-v2";
const SHELL = ["./", "index.html", "style.css", "app.js", "supabase-config.js", "manifest.json", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET") return;
  const cdn = u.hostname === "cdn.jsdelivr.net" && u.pathname.includes("supabase-js");
  if (u.origin !== location.origin && !cdn) return; // Supabase dan API kurs selalu lewat jaringan
  const save = (res) => { if (res.ok || res.type === "opaque") { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); } return res; };
  if (cdn) return e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then(save)));
  // File aplikasi: jaringan dulu agar pembaruan langsung terlihat, cache jika offline
  e.respondWith(fetch(r).then(save).catch(() => caches.match(r).then((hit) => hit || caches.match("index.html"))));
});
