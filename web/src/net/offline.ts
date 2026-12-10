// Play offline: the game saved on this device, to play with no connection (public/sw.js serves it from here).
// Nothing is downloaded until the player asks (data costs money): "Save for offline" fetches what /offline.json lists into
// one cache. After that, each visit online brings the saved copy up to date, fetching only the files that changed.
// On iPhone the Home Screen app keeps its own copy, apart from Safari's: it is saved from wherever the game is played.

const CACHE = 'zp-offline';
const MANIFEST = '/__zp/offline-manifest';

type Entry = [path: string, hash: string, bytes: number];
interface List { version: string; files: Entry[] }

/** The browser can keep a saved copy (a service worker and the Cache API; not in a private window on some phones). */
export const offlineSupported = (): boolean => 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;

/** Start the service worker (once a page has loaded; it does nothing until a copy is saved). */
export function registerOffline(): void {
  if (!offlineSupported() || !import.meta.env.PROD) return;
  const go = () => void navigator.serviceWorker.register('/sw.js').catch(() => { /* no offline play, nothing else changes */ });
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
}

/** What was saved, by path and hash, and whether the copy is whole (null: nothing saved). */
async function savedList(): Promise<{ complete: boolean; files: Map<string, string> } | null> {
  if (!offlineSupported()) return null;
  try {
    const r = await (await caches.open(CACHE)).match(MANIFEST);
    if (!r) return null;
    const m = await r.json() as { complete: boolean; files: Entry[] };
    return { complete: m.complete, files: new Map(m.files.map(([p, h]) => [p, h])) };
  } catch { return null; }
}
const writeList = (cache: Cache, complete: boolean, files: Entry[]) => cache.put(MANIFEST, new Response(JSON.stringify({ complete, files })));

/** Is a whole copy saved on this device? */
export async function isSaved(): Promise<boolean> { return (await savedList())?.complete === true; }

/** How much a save would download now (the whole game the first time; what changed after). Null: not reachable. */
export async function toDownload(): Promise<{ bytes: number; total: number } | null> {
  const list = await fetchList();
  if (!list) return null;
  const have = await savedList();
  return { bytes: list.files.filter(([p, h]) => have?.files.get(p) !== h).reduce((a, f) => a + f[2], 0), total: list.files.reduce((a, f) => a + f[2], 0) };
}

async function fetchList(): Promise<List | null> {
  try {
    const r = await fetch('/offline.json', { cache: 'no-cache' });
    return r.ok ? await r.json() as List : null;
  } catch { return null; }
}

let running: Promise<boolean> | null = null;
/**
 * Save the game on this device, or bring the saved copy up to date: only files that are new or changed are fetched, a
 * few at a time. `progress` hears the bytes done of those to fetch. Stopped half way (closed, or the connection went),
 * it carries on from where it was next time. True once the copy is whole.
 */
export function saveOffline(progress?: (done: number, of: number) => void): Promise<boolean> {
  running ??= (async () => {
    if (!offlineSupported()) return false;
    const list = await fetchList();
    if (!list) return false;
    void navigator.storage?.persist?.().catch(() => false); // ask the browser not to clear it when space runs low
    const cache = await caches.open(CACHE);
    const prev = await savedList(), have = prev?.files ?? new Map<string, string>();
    const want = list.files.filter(([p, h]) => have.get(p) !== h);
    const of = want.reduce((a, f) => a + f[2], 0);
    let done = 0;
    progress?.(0, of);
    const queue = want.filter(([p]) => p !== '/'), page = want.find(([p]) => p === '/');
    const one = async ([p, h, n]: Entry) => {
      const r = await fetch(p, { cache: /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css|wasm)$/.test(p) ? 'default' : 'no-cache' });
      if (!r.ok) throw new Error(`${p}: ${r.status}`);
      await cache.put(p, r);
      have.set(p, h);
      done += n;
      progress?.(done, of);
    };
    const worker = async () => { for (let f = queue.shift(); f; f = queue.shift()) await one(f); };
    try {
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (page) await one(page); // the page last: it is only offline once everything it asks for is
    } catch {
      // keep what came: written down, so the next try fetches only the rest
      await writeList(cache, prev?.complete ?? false, [...have].map(([p, h]): Entry => [p, h, 0])).catch(() => {});
      return false;
    }
    // what the game no longer uses goes
    const keep = new Set(list.files.map(([p]) => p));
    for (const req of await cache.keys()) {
      const p = new URL(req.url).pathname;
      if (p !== MANIFEST && !keep.has(p)) await cache.delete(req);
    }
    await writeList(cache, true, list.files);
    return true;
  })().finally(() => { running = null; });
  return running;
}

/** Saved, and online: bring the copy up to date in the background (only what changed is fetched). */
export async function refreshOffline(): Promise<void> {
  if (!navigator.onLine || !(await savedList())) return;
  await saveOffline();
}

/** Take the saved copy off this device. */
export async function forgetOffline(): Promise<void> {
  if (offlineSupported()) await caches.delete(CACHE).catch(() => false);
}
