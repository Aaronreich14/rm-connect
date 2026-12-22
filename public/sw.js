// R&M CONNECT Service Worker
// Bewusst zurückhaltend: Es werden KEINE Seiten oder Daten zwischengespeichert,
// damit auf geteilten oder verlorenen Geräten keine Personal- oder Kundendaten
// liegen bleiben. Zwischengespeichert werden nur die Offline-Seite mit ihren
// Programmdateien (zum Stempeln ohne Verbindung) und Icons.
const CACHE = "rm-connect-shell-v2";
const SHELL = ["/offline", "/icons/icon-192.png", "/brand/original/rm-unternehmensgruppe.jpeg"];

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  // Programmdateien der Offline-Seite (unveränderlich, ohne personenbezogene Daten)
  const html = await (await cache.match("/offline")).text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)]+/g) ?? [])];
  await Promise.all(assets.map((a) => cache.add(a).catch(() => undefined)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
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
  if (SHELL.includes(url.pathname) || url.pathname.startsWith("/_next/static/")) {
    // Netz zuerst; ohne Verbindung die gespeicherte Fassung (nur was vorab gespeichert wurde).
    event.respondWith(fetch(request).catch(() => caches.match(request).then((hit) => hit || Response.error())));
  }
});
