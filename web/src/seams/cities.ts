// The cities, as the site shows them before the game has loaded (the game's own words for each are in the task
// content, web/public/content/tasks.json: keep the ids, names and chapter counts here in step with it), and how far
// this device has got: a city opens once the one before it has been got out of.

export interface CityCard { id: string; name: string; blurb: string; chapters: number }

export const CITY_CARDS: readonly CityCard[] = [
  { id: 'halden', name: 'Port Halden', blurb: 'Where it started. A harbour city: downtown, the docks, the edge of town.', chapters: 3 },
  { id: 'redwater', name: 'Redwater', blurb: 'A town in the pines. Woods, the lake, a gated estate, and the lab where the cure is.', chapters: 4 },
  { id: 'kessington', name: 'Kessington', blurb: 'A city the army walled in. The red zone, then the freight yards.', chapters: 2 },
];

const DONE_KEY = 'zp.cities';
const PICK_KEY = 'zp.city';

/** The cities this device has got out of. */
export function citiesDone(): string[] {
  try { const v = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}

/** Got out of a city: the next one opens. True if that was the first time. */
export function markCityDone(id: string): boolean {
  const done = citiesDone();
  if (done.includes(id)) return false;
  try { localStorage.setItem(DONE_KEY, JSON.stringify([...done, id])); } catch { /* not kept: it opens for this page only */ }
  return true;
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
