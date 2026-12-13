// Sponsors' prize boxes: only on a night with a pool live, placed the same way every time, and a box counts only if the
// replay shows it was reached. A night without them is exactly the night it always was.
import { describe, expect, it } from 'vitest';
import { createGame, nextChapter, restartChapter, step, withVehiclesBlocked, type GameState } from '../../core/state';
import { hashState, quantize, Recorder, replayChapters, STEP } from '../../core/replay';
import { content } from '../../core/content';
import { cellOf, distanceField } from '../../core/map';
import { SPONSOR_BOXES_MAX, SPONSOR_FROM_START } from '../../core/config';
import type { Input, Vec2 } from '../../core/types';

const boxes = (g: GameState) => g.pickups.filter((p) => p.kind === 'sponsor');

/** Walk the street route to `to`, shooting what gets close. */
function toward(g: GameState, to: Vec2, f: Int16Array): Input {
  const cols = g.map.cols, c = cellOf(g.map, g.player.pos);
  let best = f[c] as number, bc = c;
  for (const n of [c - 1, c + 1, c - cols, c + cols]) if (n >= 0 && n < f.length && (f[n] as number) < best) { best = f[n] as number; bc = n; }
  const fire = g.zombies.some((z) => z.action !== 'dead' && z.action !== 'dormant' && Math.hypot(z.pos.x - g.player.pos.x, z.pos.y - g.player.pos.y) < 7);
  return bc === c ? { dx: to.x - g.player.pos.x, dy: to.y - g.player.pos.y, fire } : { dx: (bc % cols) + 0.5 - g.player.pos.x, dy: Math.floor(bc / cols) + 0.5 - g.player.pos.y, fire };
}

describe('sponsor prize boxes', () => {
  it('none without a pool, and the night is unchanged', () => {
    const a = createGame(41), b = createGame(41, undefined, { sponsor: 0 });
    expect(boxes(a)).toEqual([]);
    expect(hashState(a)).toBe(hashState(b));
    expect(a.pickups).toEqual(createGame(41, undefined, { sponsor: 2 }).pickups.filter((p) => p.kind !== 'sponsor'));
  });

  it('as many as the pool says, at most three, on the pavement away from the start; the same every time', () => {
    const g = createGame(77, undefined, { sponsor: 2 });
    expect(boxes(g)).toHaveLength(2);
    for (const p of boxes(g)) {
      expect(g.map.reach[cellOf(g.map, p.pos)]).toBe(1);
      expect(Math.hypot(p.pos.x - g.player.pos.x, p.pos.y - g.player.pos.y)).toBeGreaterThan(SPONSOR_FROM_START - 4);
    }
    expect(boxes(createGame(77, undefined, { sponsor: 2 }))).toEqual(boxes(g));
    expect(boxes(createGame(77, undefined, { sponsor: 9 }))).toHaveLength(SPONSOR_BOXES_MAX);
    expect(new Set(g.pickups.map((p) => p.id)).size).toBe(g.pickups.length);
  });

  it('never in story, training or room nights; carried to the next chapter and a retry', () => {
    expect(boxes(createGame(5, undefined, { sponsor: 2, story: true }))).toEqual([]);
    expect(boxes(createGame(5, undefined, { sponsor: 2, training: true }))).toEqual([]);
    const g = createGame(5, undefined, { sponsor: 2 });
    g.phase = 'cleared';
    expect(boxes(nextChapter(g))).toHaveLength(2);
    expect(boxes(restartChapter(createGame(5, undefined, { sponsor: 1 })))).toHaveLength(1);
  });

  it('a box reached is counted by the replay, and only then', () => {
    const night = 2024;
    const g = createGame(night, undefined, { sponsor: 1 });
    const rec = new Recorder(night, content().version, undefined, undefined, undefined, 1);
    rec.begin(0, null);
    const box = boxes(g)[0]!;
    const f = withVehiclesBlocked(g, () => distanceField(g.map, box.pos));
    let got = false;
    for (let i = 0; i < 30 * 60 * 4 && g.phase === 'playing' && !got; i++) {
      const input = quantize(toward(g, box.pos, f));
      step(g, input, STEP); rec.step(input);
      got = g.events.some((e) => e.type === 'pickup' && e.kind === 'sponsor');
    }
    expect(got).toBe(true);
    const log = rec.log();
    expect(log.sponsor).toBe(1);
    expect(replayChapters(log).stats.boxes).toBe(1);
    // the same steps with no boxes on the night: nothing found
    expect(replayChapters({ ...log, sponsor: undefined }).stats.boxes ?? 0).toBe(0);
  });
});
