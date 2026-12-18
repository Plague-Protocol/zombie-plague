// Games waiting to be sent: a night played with no connection (or one the server could not take just then) is kept on
// this device and sent when the connection is back, oldest first, so the server replays them in the order they were
// played. The server checks a late game exactly as it checks one sent straight away.
// IndexedDB, not localStorage: a night's log is tens to hundreds of KB, and localStorage holds about 5 MB in all.
import type { RunResult } from '../seams/progress';

const DB = 'zp-runs', STORE = 'runs';
/** The most kept on one device: past this the oldest makes way (weeks of play with no connection at all). */
export const QUEUE_MAX = 20;

export interface Queued {
  id: string;
  /** Whose game it is (the signed-in address): it is only ever sent for them. */
  owner: string;
  /** When it ended (on this device's clock), for the order they go up in. */
  at: number;
  result: RunResult;
  /** A ghost it raced (a "beat my score" link). */
  race?: string;
}

let opening: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); } // no IndexedDB (some private windows): nothing is kept, as before
  });
  return opening;
}

/** One transaction: `ok` once it has committed, with what the request (if any) gave back. */
function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<{ ok: boolean; value: T | null }> {
  return db().then((d) => d ? new Promise((resolve) => {
    try {
      const tx = d.transaction(STORE, mode), req = f(tx.objectStore(STORE));
      tx.oncomplete = () => resolve({ ok: true, value: req ? req.result : null });
      tx.onerror = tx.onabort = () => resolve({ ok: false, value: null });
    } catch { resolve({ ok: false, value: null }); }
  }) : { ok: false, value: null });
}

const norm = (a: string) => a.toLowerCase();

/** Everything waiting for this account, oldest first. */
export async function waiting(owner: string): Promise<Queued[]> {
  const all = (await run<Queued[]>('readonly', (s) => s.getAll() as IDBRequest<Queued[]>)).value ?? [];
  return all.filter((q) => q.owner === norm(owner)).sort((a, b) => a.at - b.at);
}

/** Keep a finished game to send. Returns its id (null: this device cannot keep it). */
export async function keep(owner: string, result: RunResult, race?: string): Promise<string | null> {
  const q: Queued = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, owner: norm(owner), at: Date.now(), result, ...(race ? { race } : {}) };
  const had = await waiting(owner);
  for (const old of had.slice(0, Math.max(0, had.length - QUEUE_MAX + 1))) await drop(old.id);
  return (await run('readwrite', (s) => { s.put(q); })).ok ? q.id : null;
}

/** Sent (or turned away for good): no longer waiting. */
export async function drop(id: string): Promise<void> {
  await run('readwrite', (s) => { s.delete(id); });
}
