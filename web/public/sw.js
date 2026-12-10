// Play offline. Until the player saves the game (Play page, "Save for offline"), this does nothing but pass requests
// through. Once saved (the cache below, filled by web/src/net/offline.ts from /offline.json):
// - a file with a hash in its name never changes, so it comes from the saved copy;
// - any other saved file comes from the network when there is one (always fresh) and from the saved copy when not
//   (or when the network takes more than a few seconds);
// - a page (/, /play, ...) is the same single page: the network's, or the saved one offline.
// Video (asked for in ranges) and other sites (the API) are never touched.
const CACHE = 'zp-offline';
const HASHED = /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css|wasm)$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js' || url.pathname === '/offline.json') return;
  if (req.mode === 'navigate') {
    e.respondWith(fresh(req, '/'));
    return;
  }
  if (HASHED.test(url.pathname)) {
    e.respondWith(saved(url.pathname).then((r) => r ?? fetch(req)));
    return;
  }
  e.respondWith(fresh(req, url.pathname));
});

/** The network's copy; the saved one when there is no network, or it is too slow to wait for (a weak signal never fails). */
async function fresh(req, path) {
  const keep = await saved(path);
  if (!keep) return fetch(req);
  try {
    return await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 6000))]);
  } catch { return keep; }
}

async function saved(path) {
  try { return (await (await caches.open(CACHE)).match(path)) ?? null; } catch { return null; }
}
