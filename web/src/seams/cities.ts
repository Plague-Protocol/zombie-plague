import { account, apiBase } from '../net/account';

// The cities, as the site shows them before the game has loaded (the game's own words for each are in the task
// content, web/public/content/tasks.json: keep the ids, names and chapter counts here in step with it), and how far
// this device has got: a city opens once the one before it has been got out of.

export interface CityCard { id: string; name: string; blurb: string; chapters: number; /** how much harder than Port Halden, 0 to MAX_THREAT (the content's threat) */ threat: number }

export const CITY_CARDS: readonly CityCard[] = [
  { id: 'halden', name: 'Port Halden', blurb: 'Where it started. A harbour city: downtown, the docks, the edge of town.', chapters: 3, threat: 0 },
  { id: 'redwater', name: 'Redwater', blurb: 'A town in the pines. Woods, the lake, a gated estate, and the lab where the cure is.', chapters: 4, threat: 1 },
  { id: 'kessington', name: 'Kessington', blurb: 'A city the army walled in. The red zone, then the freight yards.', chapters: 2, threat: 2 },
  { id: 'dustwater', name: 'Dustwater', blurb: 'An oil town in the desert. The dust town, the oil field, then the salt flats.', chapters: 3, threat: 3 },
  { id: 'ashmoor', name: 'Ashmoor', blurb: 'Where the plague began. The drowned quarter, the burnt mile, then ground zero.', chapters: 3, threat: 4 },
];

const DONE_KEY = 'zp.cities';
const PICK_KEY = 'zp.city';

/** The cities this device has got out of. */
export function citiesDone(): string[] {
  try { const v = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}

function keep(done: string[]): void {
  try { localStorage.setItem(DONE_KEY, JSON.stringify(done)); } catch { /* not kept: it opens for this page only */ }
}

/** Got out of a city: the next one opens. True if that was the first time. Signed in, the account keeps it too. */
export function markCityDone(id: string): boolean {
  const done = citiesDone();
  if (done.includes(id)) return false;
  keep([...done, id]);
  void tell(id);
  return true;
}

/** Tell the server a city is done (it keeps them on the account, in order). The cities it now has, or null. */
async function tell(id: string): Promise<string[] | null> {
  const me = account();
  if (!me) return null;
  try {
    const r = await fetch(`${apiBase()}/cities`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${me.token}` }, body: JSON.stringify({ city: id }), signal: AbortSignal.timeout(8000) });
    const j = (await r.json().catch(() => null)) as { done?: string[] } | null;
    return Array.isArray(j?.done) ? j!.done : null;
  } catch { return null; }
}

let syncing: Promise<boolean> | null = null;
/**
 * Signed in: bring this device and the account together. What the account has got out of opens here; what this device
 * got out of before signing in (or offline) goes up to the account, in order. True if anything new opened here.
 */
export function syncCities(): Promise<boolean> {
  const me = account();
  if (!me) return Promise.resolve(false);
  return (syncing ??= (async () => {
    try {
      const r = await fetch(`${apiBase()}/cities`, { headers: { authorization: `Bearer ${me.token}` }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return false;
      let theirs = ((await r.json()) as { done?: string[] }).done ?? [];
      const mine = citiesDone();
      for (const c of CITY_CARDS) if (mine.includes(c.id) && !theirs.includes(c.id)) theirs = (await tell(c.id)) ?? theirs;
      const both = CITY_CARDS.map((c) => c.id).filter((id) => mine.includes(id) || theirs.includes(id));
      const fresh = both.some((id) => !mine.includes(id));
      if (fresh) keep(both);
      return fresh;
    } catch { return false; } finally { syncing = null; }
  })());
}

/** Open to play: the first city always, each other once the one before it is done. */
export function cityOpen(id: string): boolean {
  const i = CITY_CARDS.findIndex((c) => c.id === id);
  if (i <= 0) return i === 0;
  return citiesDone().includes(CITY_CARDS[i - 1]!.id);
}

/** The city after this one, if there is one. */
export function nextCity(id: string): CityCard | null {
  const i = CITY_CARDS.findIndex((c) => c.id === id);
  return i >= 0 ? CITY_CARDS[i + 1] ?? null : null;
}

/** The city picked on the Play page (one still open; otherwise the first). */
export function pickedCity(): string {
  let id: string | null = null;
  try { id = localStorage.getItem(PICK_KEY); } catch { /* the first */ }
  return id && cityOpen(id) ? id : CITY_CARDS[0]!.id;
}

export function pickCity(id: string): void {
  if (!cityOpen(id)) return;
  try { localStorage.setItem(PICK_KEY, id); } catch { /* for this page */ }
}
