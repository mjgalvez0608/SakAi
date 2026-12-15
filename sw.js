// sw.js: makes SakAi work offline after the first open.
// The app shell is cached on install. Map tiles need internet and are not cached. The AI files (about 30 MB) are cached the first
// time they are used, so after one scan everything works without internet.
const VERSION = 'sakai-v9';
const SHELL = [
  './', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/storage.js', 'js/feedback.js', 'js/scanner.js', 'js/sources.js', 'js/tracker.js',
  'js/detector.js', 'js/ocr.js', 'js/matcher.js', 'js/phrases.js', 'js/tilt.js', 'js/ride.js', 'js/geo.js',
  'js/safety.js', 'js/voice.js', 'js/power.js', 'js/loader.js', 'js/icons.js', 'js/activity.js', 'js/dashboard.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/fonts/atkinson-hyperlegible-latin-400-normal.woff2',
  'vendor/fonts/atkinson-hyperlegible-latin-700-normal.woff2', 'js/auth.js', 'js/config.js', 'js/notify.js', 'media/loader.webm', 'media/loader.mp4', 'media/loader-poster.jpg', 'js/i18n.js', 'js/lang-en.js', 'js/places.js', 'js/ridemap.js',
  'demo/jeep-cubao.jpg', 'demo/jeep-quiapo.jpg', 'demo/jeep-sm-north.jpg', 'demo/jeep-divisoria.jpg', 'demo/tricycle-bagbag.jpg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isVendor = url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    // Big AI files never change: cache first. App files: network first, cache when offline.
    if (hit && isVendor) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      if (e.request.mode === 'navigate') return cache.match('index.html');
      throw err;
    }
  })());
});
