// The cities after Port Halden: each chapter is a district of its own kind (woods, lakeside, estate, labs, an army-held
// city, freight yards), with its own number of missions and its own way out, and a night in one replays the same.
import { describe, expect, it } from 'vitest';
import { chapterCount, chapterDepth, chapterSteps, cities, cityDef, selfSlot, validate, content } from '../../core/content';
import { createGame, currentTask, finalChapter, nextChapter, step, type GameState } from '../../core/state';
import { cellOf, distanceField, PITCH, STREET, UNREACHABLE, WATER_ROW } from '../../core/map';
import { hashState, quantize, Recorder, replay, STEP } from '../../core/replay';
import { createRng, next } from '../../core/rng';
import { doTask } from './helpers';
import { botInput } from './bot';
import type { Input, Vec2 } from '../../core/types';

const DT = 1 / 30;
const IDLE: Input = { dx: 0, dy: 0 };

/** A city's chapter, as you would reach it (with the night's own seed for that chapter). */
function chapterOf(city: string, chapter: number, night: number): GameState {
  let g = createGame(night, undefined, { city });
  while (g.chapter < chapter) { g.phase = 'cleared'; g = nextChapter(g); }
  return g;
}

describe('cities', () => {
  it('the content has five cities, each opening onto its own run of chapters', () => {
    expect(validate(content())).toEqual([]);
    expect(cities().map((c) => c.id)).toEqual(['halden', 'redwater', 'kessington', 'dustwater', 'ashmoor']);
    expect(cities().map((c) => c.chapters.length)).toEqual([3, 4, 2, 3, 3]);
    // Port Halden is as it always was: two missions a chapter, its difficulty the chapter
    for (let k = 0; k < 3; k++) { expect(chapterSteps(k, 'halden').count).toBe(2); expect(chapterDepth(k, 'halden')).toBe(k); }
    // and each city keeps its own last selves (Port Halden's slots unchanged)
    expect([selfSlot(undefined, 2), selfSlot('halden', 1), selfSlot('redwater', 0), selfSlot('kessington', 1), selfSlot('dustwater', 0), selfSlot('ashmoor', 2)]).toEqual([2, 1, 8, 17, 24, 34]);
    // each city is harder than the one before it
    const threats = cities().map((c) => c.threat ?? 0);
    threats.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(threats[i]!));
  });

  it('every chapter deals the missions it says, all of them reachable, and ends the city on its last', () => {
    for (const c of cities()) {
      for (let ch = 0; ch < c.chapters.length; ch++) {
        for (let night = 1; night <= 6; night++) {
          const g = chapterOf(c.id, ch, night * 101 + ch);
          expect(g.city ?? 'halden').toBe(c.id);
          expect(finalChapter(g)).toBe(ch === c.chapters.length - 1);
          const firsts = new Set(content().groups.map((gr) => gr[0]!.id)); // each mission starts with its group's first step
          expect(g.tasks.filter((t) => firsts.has(t.id)).length, `${c.id} ${ch + 1}`).toBe(chapterSteps(ch, c.id).count);
          const f = distanceField(g.map, g.player.pos);
          for (const t of g.tasks) for (const p of [t.pos, ...(t.parts ?? [])]) expect(f[cellOf(g.map, p)], `${c.id} ${ch + 1} ${t.id}`).not.toBe(UNREACHABLE);
          expect(f[cellOf(g.map, g.safehouse)]).not.toBe(UNREACHABLE);
          if (c.chapters[ch]!.exit === 'boat' && !finalChapter(g)) { // on a jetty (the lake's own, where the map says)
            if (g.map.exits) expect(g.map.exits.some((e) => Math.abs(e.x - g.safehouse.x) < 3 && Math.abs(e.y - g.safehouse.y) < 3)).toBe(true);
            else expect(g.safehouse.y).toBeGreaterThan(STREET + WATER_ROW * PITCH);
          }
        }
      }
    }
  });

  it('the new districts are built of their own things', () => {
    const kinds = (city: string, ch: number) => new Set(chapterOf(city, ch, 7).map.buildings.map((b) => b.kind));
    expect(kinds('redwater', 0).has('logs')).toBe(true); // the woods' sawmill
    expect(kinds('redwater', 3).has('lab')).toBe(true);
    // Redwater Research: the security fence, the labs round the quad, the yard's tanks, the landing ground (the only way out)
    expect(kinds('redwater', 3).has('fence') && kinds('redwater', 3).has('tank') && kinds('redwater', 3).has('house')).toBe(true);
    expect(chapterOf('redwater', 3, 7).map.decor.some((d) => d.kind === 'helipad') && chapterOf('redwater', 3, 7).map.exits?.length === 1).toBe(true);
    expect(kinds('kessington', 0).has('tent')).toBe(true); // the army's posts
    // the red zone: the square and its town hall, the army's walls across the city, the football ground, the boulevards
    expect(kinds('kessington', 0).has('townhall') && kinds('kessington', 0).has('twall') && kinds('kessington', 0).has('lookout')).toBe(true);
    expect(chapterOf('kessington', 0, 7).map.paths?.some((p) => p.kind === 'boulevard')).toBe(true);
    // the freight yards: trains on the sidings, the depot's engine shed, the terminal's stacks, the helicopter's pad
    expect(kinds('kessington', 1).has('boxcar') && kinds('kessington', 1).has('engineshed') && kinds('kessington', 1).has('container') && kinds('kessington', 1).has('signalbox')).toBe(true);
    expect(chapterOf('kessington', 1, 7).map.decor.some((d) => d.kind === 'helipad') && chapterOf('kessington', 1, 7).map.exits?.length === 1).toBe(true);
    // the lakeside: the shore road round the lake, the marina's boathouses and jetties, cabins and the lodge in the trees
    expect(kinds('redwater', 1).has('boathouse') && kinds('redwater', 1).has('water') && kinds('redwater', 1).has('tree') && kinds('redwater', 1).has('house')).toBe(true);
    expect(chapterOf('redwater', 1, 7).map.decor.filter((d) => d.kind === 'pier').length).toBeGreaterThan(3);
    expect(chapterOf('redwater', 1, 7).map.exits!.length).toBeGreaterThan(3);
    // Pinecrest: villas behind hedges, pools, the drive and its closes' turning circles, the gatehouse, the clubhouse's courts
    expect(chapterOf('redwater', 2, 7).map.decor.some((d) => d.kind === 'pool')).toBe(true); // the estate
    expect(kinds('redwater', 2).has('house') && kinds('redwater', 2).has('hedge') && kinds('redwater', 2).has('gatehouse')).toBe(true);
    expect(chapterOf('redwater', 2, 7).map.decor.filter((d) => d.kind === 'turning').length).toBeGreaterThan(3);
    expect(chapterOf('redwater', 2, 7).map.paths?.some((p) => p.kind === 'drive')).toBe(true);
    // Port Halden's downtown: glass towers, the El on its columns with a train on it, the subway's entrances along the
    // avenues (the way out one of them), the harbour and the ferry at its terminal
    expect(kinds('halden', 0).has('tower') && kinds('halden', 0).has('pillar') && kinds('halden', 0).has('kiosk') && kinds('halden', 0).has('ferry')).toBe(true);
    expect(chapterOf('halden', 0, 7).map.decor.some((d) => d.kind === 'elevated') && chapterOf('halden', 0, 7).map.decor.some((d) => d.kind === 'eltrain')).toBe(true);
    expect(chapterOf('halden', 0, 7).map.exits!.length).toBeGreaterThan(3);
    // Port Halden's docks: the piers with their transit sheds and portal cranes, ships alongside, the dry dock, the
    // lighthouse, the fish market; the army's wall of containers along the top, its gates the way out
    expect(kinds('halden', 1).has('ship') && kinds('halden', 1).has('shed') && kinds('halden', 1).has('leg') && kinds('halden', 1).has('drydock') && kinds('halden', 1).has('fishmarket')).toBe(true);
    expect(chapterOf('halden', 1, 7).map.decor.some((d) => d.kind === 'portal') && chapterOf('halden', 1, 7).map.exits!.length === 3).toBe(true);
    // Port Halden's edge: semis in the suburbs, the bypass, the retail park, the farm, hedgerows, the caravan park on the
    // cliffs, the sea; three landing fields on the clifftop, the way out one of them
    expect(kinds('halden', 2).has('house') && kinds('halden', 2).has('hedge') && kinds('halden', 2).has('caravan') && kinds('halden', 2).has('barn') && kinds('halden', 2).has('water')).toBe(true);
    expect(chapterOf('halden', 2, 7).map.decor.filter((d) => d.kind === 'helipad').length === 3 && chapterOf('halden', 2, 7).map.exits!.length === 3).toBe(true);
    // Dustwater: a highway town of false fronts in the desert (cactus, mesas), pump jacks and tanks on the oil field,
    // salt and boulders on the flats
    expect(kinds('dustwater', 0).has('front') && kinds('dustwater', 0).has('cactus') && kinds('dustwater', 0).has('mesa')).toBe(true);
    expect(chapterOf('dustwater', 0, 7).map.paths?.some((p) => p.kind === 'road')).toBe(true);
    expect(kinds('dustwater', 1).has('jack') && kinds('dustwater', 1).has('tank') && kinds('dustwater', 1).has('derrick') && kinds('dustwater', 1).has('pipe')).toBe(true);
    expect(kinds('dustwater', 2).has('rock') && kinds('dustwater', 2).has('saltheap') && kinds('dustwater', 2).has('pond')).toBe(true);
    expect(chapterOf('dustwater', 2, 7).map.decor.some((d) => d.kind === 'crust')).toBe(true);
    // Ashmoor: floodwater in the streets, burnt shells and craters, the army's last camp among the ruins
    expect(chapterOf('ashmoor', 0, 7).map.decor.filter((d) => d.kind === 'flood').length).toBeGreaterThan(20);
    expect(kinds('ashmoor', 0).has('church') && kinds('ashmoor', 0).has('house') && kinds('ashmoor', 0).has('rowboat')).toBe(true);
    expect(chapterOf('ashmoor', 0, 7).map.decor.some((d) => d.kind === 'bridge') && chapterOf('ashmoor', 0, 7).map.paths?.some((p) => p.kind === 'lane')).toBe(true);
    expect(kinds('ashmoor', 1).has('ruin') && kinds('ashmoor', 1).has('gasholder') && kinds('ashmoor', 1).has('tram')).toBe(true);
    expect(chapterOf('ashmoor', 1, 7).map.decor.some((d) => d.kind === 'scraped') && chapterOf('ashmoor', 1, 7).map.exits?.length === 3).toBe(true);
    expect(kinds('ashmoor', 2).has('ruin') && kinds('ashmoor', 2).has('tent') && kinds('ashmoor', 2).has('heap') && kinds('ashmoor', 2).has('lab')).toBe(true);
    expect(chapterOf('ashmoor', 2, 7).map.decor.some((d) => d.kind === 'helipad') && chapterOf('ashmoor', 2, 7).map.exits?.length === 1).toBe(true);
    // every one still has houses to search and somewhere to go in
    for (const [city, ch] of [['halden', 0], ['halden', 1], ['halden', 2], ['redwater', 1], ['redwater', 2], ['redwater', 3], ['kessington', 0], ['kessington', 1], ['dustwater', 0], ['dustwater', 1], ['dustwater', 2], ['ashmoor', 0], ['ashmoor', 1], ['ashmoor', 2]] as const) {
      const g = chapterOf(city, ch, 7);
      expect(g.houses.length, `${city} ${ch + 1} houses`).toBeGreaterThan(2);
      expect(g.map.interiors.length, `${city} ${ch + 1} interiors`).toBeGreaterThan(0);
    }
  });

  it('a whole city can be played through, chapter by chapter, to its own ending', () => {
    for (const c of cities()) {
      let g = createGame(4242, undefined, { city: c.id });
      for (let ch = 0; ch < chapterCount(c.id); ch++) {
        g.zombies = [];
        for (let k = 0, t = currentTask(g); t && k < 20; t = currentTask(g), k++) { doTask(g, t); g.zombies = []; }
        g.player.pos = { ...g.safehouse };
        step(g, IDLE, DT);
        if (ch < chapterCount(c.id) - 1) { expect(g.phase, `${c.id} ${ch + 1}`).toBe('cleared'); g = nextChapter(g); }
      }
      expect(g.phase).not.toBe('playing');
      expect(g.city ?? 'halden').toBe(c.id);
      expect(cityDef(c.id).chapters.length).toBe(g.chapter + 1);
    }
  });

  it('a night in another city replays to the same end, and its log says which city', () => {
    const g = createGame(99, undefined, { city: 'redwater' });
    const rec = new Recorder(99, content().version, undefined, undefined, 'redwater');
    rec.begin(0, null);
    const r = createRng(5);
    let dx = 0, dy = 0;
    for (let i = 0; i < 20 / STEP && g.phase === 'playing'; i++) {
      if (i % 50 === 0) { const a = next(r) * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); }
      const input = quantize({ dx, dy, fire: next(r) < 0.3 });
      step(g, input, STEP);
      rec.step(input);
    }
    const log = JSON.parse(JSON.stringify(rec.log()));
    expect(log.city).toBe('redwater');
    expect(hashState(replay(log))).toBe(hashState(g));
    // and a Port Halden log has no city in it (logs from before there were cities read the same)
    expect(new Recorder(1, 3, undefined, undefined, 'halden').log().city).toBeUndefined();
  });

  it('the bot can get out of the new cities\' chapters', () => {
    for (const c of cities()) {
      for (let ch = 0; ch < c.chapters.length; ch++) {
        let wins = 0, timeouts = 0;
        const N = Number(process.env.BOT_N ?? 6);
        for (let n = 1; n <= N; n++) {
          const g = chapterOf(c.id, ch, n * 7919 + ch);
          const field = { target: null as Vec2 | null, f: null as Int16Array | null };
          for (let i = 0; i < 30 * 60 * 10 && g.phase === 'playing'; i++) step(g, botInput(g, field), DT);
          if (g.phase === 'won' || g.phase === 'cleared') wins++;
          else if (g.lossReason === 'time') timeouts++;
        }
        process.stdout.write(`bot, ${c.id} chapter ${ch + 1}: ${wins}/${N} out, ${timeouts} timeouts\n`);
        expect(timeouts, `${c.id} ${ch + 1}`).toBeLessThan(2);
        expect(wins, `${c.id} ${ch + 1}`).toBeGreaterThan(0);
      }
    }
  }, 300_000);
});
