// Offline support. Pages load network-first so a new version shows up on the next
// launch; hashed assets and icons are cache-first since their URLs never change.
// __BUILD_ID__ is stamped in at build time so this file changes with every deploy:
// that byte change is what makes an installed app notice the update.
const CACHE = 'solitaire-__BUILD_ID__';
const CORE = ['./', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (req.mode === 'navigate') {
        try {
          // Bypass the HTTP cache (GitHub Pages sets max-age=600) so a deploy shows up on the next launch.
          const res = await fetch(req, { cache: 'no-cache' });
          if (res.ok) cache.put('./', res.clone());
          return res;
        } catch {
          return (await cache.match('./')) || Response.error();
        }
      }
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }),
  );
});
