// Offline support. Each build installs as a complete, self-consistent set: the page plus every
// file it needs, fetched past the HTTP cache. The page itself is still loaded network-first, so
// a new deploy shows up on the next launch; hashed files never change, so they come from cache.
// __BUILD_ID__ and __FILES__ are stamped in at build time. The id changes this file with every
// deploy, which is what makes an installed app notice the update.
const CACHE = 'solitaire-__BUILD_ID__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('solitaire-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(req.mode === 'navigate' ? page(req) : file(req));
});

/** Network first, but don't keep a player waiting on a bad connection: the saved copy is fine. */
async function page(req) {
  const saved = await (await caches.open(CACHE)).match('./');
  const fresh = fetch(req, { cache: 'no-cache' });
  if (!saved) return fresh;
  const slow = new Promise((resolve) => setTimeout(resolve, 3000, saved));
  return Promise.race([fresh.then((r) => (r.ok ? r : saved)), slow]).catch(() => saved);
}

async function file(req) {
  return (await (await caches.open(CACHE)).match(req)) || fetch(req);
}
