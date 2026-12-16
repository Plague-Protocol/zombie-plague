// Room to grow: chapters can go deeper than the first cities' 0 to 2, and cities can carry more threat. The tuning
// tables hold an entry for every depth, the deeper ones are never easier, and the first cities are unchanged.
import { describe, expect, it } from 'vitest';
import { chapterDepth, cities, cityThreat, content, MAX_CHAPTERS, MAX_DEPTH, MAX_THREAT, setContent, SLOT_MAX, slotOf, validate } from '../../core/content';
import {
  BITTEN_CHANCE, BURST, CHAPTER_RUNNERS, CHAPTER_WAVES, DORMANT, FALLEN, GUARD_CHANCE, GUARD_MOST, GUARDS, LASHERS, SCREAM_RUNNERS, SCREAMERS,
  STALKERS, SWARM, CRAWLERS, THREAT_GUARD, THREAT_RUNNERS,
} from '../../core/config';
import { createGame, step } from '../../core/state';

const TABLES: Record<string, readonly number[]> = {
  SWARM, GUARD_CHANCE, GUARDS, CHAPTER_RUNNERS, CHAPTER_WAVES, SCREAMERS, SCREAM_RUNNERS, STALKERS, DORMANT, CRAWLERS, LASHERS, BITTEN_CHANCE,
  BURST: BURST.map((b) => b.walker + b.runner), FALLEN_FROM: FALLEN.map((f) => f.from), FALLEN_TO: FALLEN.map((f) => f.to),
};

describe('deeper chapters and higher threat', () => {
  it('every by-depth table has an entry for each depth, and past depth 2 none gets easier', () => {
    for (const [name, t] of Object.entries(TABLES)) {
      expect(t.length, name).toBe(MAX_DEPTH + 1);
      for (let d = 3; d <= MAX_DEPTH; d++) expect(t[d]!, `${name} at ${d}`).toBeGreaterThanOrEqual(t[d - 1]!);
      expect(t[MAX_DEPTH]!, `${name} deepest vs 2`).toBeGreaterThanOrEqual(t[2]!);
    }
  });

  it('shares stay shares at the top: some steps are unguarded, not every resting one runs', () => {
    expect(Math.min(GUARD_MOST, GUARD_CHANCE[MAX_DEPTH] + THREAT_GUARD * MAX_THREAT)).toBeLessThan(1);
    expect(CHAPTER_RUNNERS[MAX_DEPTH] + THREAT_RUNNERS * MAX_THREAT).toBeLessThan(1);
    expect(FALLEN[MAX_DEPTH].to).toBeLessThan(1);
  });

  it('the first cities keep the depths and threat they always had', () => {
    expect([0, 1, 2].map((k) => chapterDepth(k, 'halden'))).toEqual([0, 1, 2]);
    for (const c of cities().slice(0, 3)) { // Port Halden, Redwater, Kessington (the later ones go deeper)
      expect(cityThreat(c.id)).toBeLessThanOrEqual(2);
      for (let k = 0; k < c.chapters.length; k++) expect(chapterDepth(k, c.id)).toBeLessThanOrEqual(2);
    }
  });

  it('a later city can set deeper chapters and a higher threat, and a night there starts', () => {
    const base = content(), last = cities(base).at(-1)!;
    const deep = { ...last, id: 'deepcity', name: 'Deep City', threat: MAX_THREAT, chapters: last.chapters.map((ch, i) => ({ ...ch, depth: MAX_DEPTH - i })) };
    expect(validate({ ...base, cities: [...cities(base), deep] })).toEqual([]);
    expect(validate({ ...base, cities: [...cities(base), { ...deep, threat: MAX_THREAT + 1 }] }).join()).toMatch(/threat/);
    expect(validate({ ...base, cities: [...cities(base), { ...deep, chapters: [{ ...deep.chapters[0]!, depth: MAX_DEPTH + 1 }] }] }).join()).toMatch(/depth/);
    expect(validate({ ...base, cities: [...cities(base), { ...deep, chapters: [{ ...deep.chapters[0]!, depth: 2.5 }] }] }).join()).toMatch(/depth/);
  });

  it('a night at the deepest depth and highest threat plays, with more of them than the deepest first-city chapter', () => {
    const base = content(), last = cities(base).at(-1)!;
    const deep = { ...last, id: 'deepcity', name: 'Deep City', threat: MAX_THREAT, chapters: last.chapters.map((ch) => ({ ...ch, depth: MAX_DEPTH })) };
    const count = (g: ReturnType<typeof createGame>) => g.zombies.length;
    const was = count(createGame(7, undefined, { city: last.id, chapter: last.chapters.length - 1 }));
    setContent({ ...base, cities: [...cities(base), deep] });
    try {
      let g = createGame(7, undefined, { city: 'deepcity' });
      expect(g.depth).toBe(MAX_DEPTH); expect(g.threat).toBe(MAX_THREAT);
      expect(count(g)).toBeGreaterThan(was);
      for (let k = 0; k < 30 * 20; k++) g = step(g, { dx: 0, dy: 0 }, 1 / 30);
      expect(['playing', 'lost']).toContain(g.phase);
    } finally { setContent(base); }
  });
});

describe('more chapters a city', () => {
  it('up to twelve chapters, and a thirteenth is refused', () => {
    expect(MAX_CHAPTERS).toBe(12);
    const base = content(), last = cities(base).at(-1)!;
    const long = { ...last, id: 'longcity', chapters: Array.from({ length: MAX_CHAPTERS }, (_, k) => ({ ...last.chapters[k % last.chapters.length]! })) };
    expect(validate({ ...base, cities: [...cities(base), long] })).toEqual([]);
    expect(validate({ ...base, cities: [...cities(base), { ...long, chapters: [...long.chapters, long.chapters[0]!] }] }).join()).toMatch(/chapters/);
  });

  it('the slots saved so far stay where they were, and every slot of every chapter of 125 cities is its own', () => {
    expect([slotOf(0, 2), slotOf(0, 1), slotOf(1, 0), slotOf(2, 1), slotOf(3, 7)]).toEqual([2, 1, 8, 17, 31]);
    const seen = new Set<number>();
    for (let i = 0; i < 125; i++) for (let ch = 0; ch < MAX_CHAPTERS; ch++) {
      const s = slotOf(i, ch);
      expect(seen.has(s), `${i}:${ch}`).toBe(false); seen.add(s);
      expect(s).toBeLessThanOrEqual(SLOT_MAX);
    }
  });
});
