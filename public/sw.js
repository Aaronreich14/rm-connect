// R&M CONNECT Service Worker
// Bewusst zurückhaltend: Es werden KEINE Seiten oder Daten zwischengespeichert,
// damit auf geteilten oder verlorenen Geräten keine Personal- oder Kundendaten
// liegen bleiben. Zwischengespeichert werden nur die Offline-Seite und Icons.
// Offline-Stempeln mit Warteschlange folgt mit der Zeiterfassung (Phase 3).
const CACHE = "rm-connect-shell-v1";
const SHELL = ["/offline", "/icons/icon-192.png", "/brand/original/rm-unternehmensgruppe.jpeg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline")));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
  }
});
