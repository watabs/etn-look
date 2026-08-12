const CACHE_NAME = 'etn-look-v0.2.0';
const APP_SHELL = ['./', './index.html', './css/style.css', './js/app.js', './js/colorMath.js', './js/exporter.js', './js/heic-worker.js', './js/imageLoader.js', './js/imageProcessor.js', './js/presets.js', './js/previewRenderer.js', './vendor/exifr-lite.umd.js', './vendor/heic-to.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request);
    if (cached) {
      event.waitUntil(fetch(event.request).then((response) => {
        if (response.ok) return cache.put(event.request, response.clone());
        return undefined;
      }).catch(() => undefined));
      return cached;
    }
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch (error) {
      if (event.request.mode === 'navigate') {
        return cache.match(new URL('./index.html', self.registration.scope));
      }
      throw error;
    }
  })());
});
