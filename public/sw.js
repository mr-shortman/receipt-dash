// Service Worker: macht die App installierbar und hält die Oberfläche für schlechtes WLAN vor.
// Daten (/api/) werden nie zwischengespeichert: alles bleibt aktuell und auf dem Server.
const CACHE = "receipt-dash-v3";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Dateien mit Hash im Namen ändern sich nie: aus dem Cache
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(
      caches.match(e.request).then(
        (treffer) =>
          treffer ||
          fetch(e.request).then((antwort) => {
            const kopie = antwort.clone();
            void caches.open(CACHE).then((c) => c.put(e.request, kopie));
            return antwort;
          }),
      ),
    );
    return;
  }
  // Seiten: erst das Netz, ohne Netz die zuletzt geladene Oberfläche
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then((antwort) => {
          const kopie = antwort.clone();
          void caches.open(CACHE).then((c) => c.put("/", kopie));
          return antwort;
        })
        .catch(() => caches.match("/")),
    );
  }
});
