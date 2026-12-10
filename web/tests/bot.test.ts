import { describe, expect, it } from 'vitest';
import { createGame, currentTask, equip, escortGroup, interactionFor, leaveBehind, requiredDone, solvePuzzle, step, taskTarget, withVehiclesBlocked, type GameState } from '../../core/state';
import { answerFor } from './helpers';
import { cellOf, distanceField } from '../../core/map';
import { CHAPTERS } from '../../core/config';
import type { Input, Vec2, WeaponKind } from '../../core/types';

const DT = 1 / 30;

/** Walks the shortest street route to the current objective (no dodging). */
export function botInput(g: GameState, field: { target: Vec2 | null; f: Int16Array | null; took?: WeaponKind }): Input {
  const t = currentTask(g);
  for (const m of [...escortGroup(g)]) if (m.bitten) leaveBehind(g, m); // like a person who looks them over: the bitten are left
  const target = requiredDone(g) || !t ? g.safehouse : taskTarget(g, t);
  const it = interactionFor(g);
  // a gun in the street: take it (TAKE), then hold it (SWAP), as a person who finds one would
  if (field.took && g.arsenal.owned.includes(field.took)) { equip(g, field.took); field.took = undefined; }
  if (it?.kind === 'weapon') { field.took = it.weapon; return { dx: 0, dy: 0, action: true }; }
  if (it?.kind === 'task' && t && it.taskId === t.id) {
    if (t.kind === 'puzzle') { solvePuzzle(g, t.id, answerFor(t)); return { dx: 0, dy: 0 }; } // (the page is instant for a bot)
    return { dx: 0, dy: 0, action: true };
  }
  // a clear step: stand your ground at it and shoot (aim assist picks them)
  if (t?.kind === 'clear' && t.targets && Math.hypot(t.pos.x - g.player.pos.x, t.pos.y - g.player.pos.y) < 4) return { dx: 0, dy: 0, fire: true };
  if (g.hold.taskId) return { dx: 0, dy: 0 };
  // like a person: shoot what gets close (aim assist picks it), reload when empty, keep walking
  const near = g.zombies.some((z) => z.action !== 'dead' && z.action !== 'rise' && z.action !== 'dormant' && Math.hypot(z.pos.x - g.player.pos.x, z.pos.y - g.player.pos.y) < 7);
  const fire = near && g.player.vehicleId === null;
  if (!field.target || field.target.x !== target.x || field.target.y !== target.y) { field.target = target; field.f = withVehiclesBlocked(g, () => distanceField(g.map, target)); }
  const f = field.f!;
  const cols = g.map.cols;
  const c = cellOf(g.map, g.player.pos);
  let best = f[c] as number, bc = c;
  for (const n of [c - 1, c + 1, c - cols, c + cols]) {
    if (n >= 0 && n < f.length && (f[n] as number) < best) { best = f[n] as number; bc = n; }
  }
  if (bc === c) return { dx: target.x - g.player.pos.x, dy: target.y - g.player.pos.y, fire };
  return { dx: (bc % cols) + 0.5 - g.player.pos.x, dy: Math.floor(bc / cols) + 0.5 - g.player.pos.y, fire };
}

describe('tuning sanity (route-following bot that shoots what gets close, no dodging, no optional tasks)', () => {
  it('can win a good share of seeds, proving the clock is feasible', () => {
    let wins = 0, timeouts = 0, caught = 0, slack = 0;
    const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      const g = createGame(seed);
      const field = { target: null as Vec2 | null, f: null as Int16Array | null };
      for (let i = 0; i < 30 * 60 * 8 && g.phase === 'playing'; i++) step(g, botInput(g, field), DT);
      if (g.phase === 'won' || g.phase === 'cleared') { wins++; slack += g.remaining / g.timeLimit; }
      else if (g.lossReason === 'time') timeouts++;
      else caught++;
    }
    process.stdout.write(`bot: ${wins}/${N} won, ${timeouts} timeouts, ${caught} caught, avg slack ${(slack / Math.max(1, wins)).toFixed(2)}` + "\n");
    expect(timeouts).toBeLessThan(N * 0.1); // the clock itself must be beatable
    expect(wins).toBeGreaterThan(N * 0.3);
  }, 120_000);

  it('story mode is clearly gentler: the same bot wins more, and runs out of time less', () => {
    const run = (story: boolean) => {
      let wins = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const g = createGame(seed * 7919, undefined, { chapter: CHAPTERS - 1, ...(story ? { story: true } : {}) });
        const field = { target: null as Vec2 | null, f: null as Int16Array | null };
        for (let i = 0; i < 30 * 60 * 12 && g.phase === 'playing'; i++) step(g, botInput(g, field), DT);
        if (g.phase === 'won') wins++;
      }
      return wins;
    };
    const normal = run(false), story = run(true);
    process.stdout.write(`bot, last chapter: normal ${normal}/30, story ${story}/30` + "\n");
    expect(story).toBeGreaterThan(normal + 3);
  }, 240_000);

  it('the last chapter (runners in the crowd, bigger waves) is still beatable', () => {
    let wins = 0, timeouts = 0;
    const N = 20;
    for (let seed = 1; seed <= N; seed++) {
      const g = createGame(seed * 7919, undefined, { chapter: CHAPTERS - 1 });
      const field = { target: null as Vec2 | null, f: null as Int16Array | null };
      for (let i = 0; i < 30 * 60 * 8 && g.phase === 'playing'; i++) step(g, botInput(g, field), DT);
      if (g.phase === 'won') wins++;
      else if (g.lossReason === 'time') timeouts++;
    }
    process.stdout.write(`bot, last chapter: ${wins}/${N} won, ${timeouts} timeouts` + "\n");
    expect(timeouts).toBeLessThan(N * 0.1);
    expect(wins).toBeGreaterThan(N * 0.2); // a bot that never dodges or fights; people do both
  }, 120_000);
});
