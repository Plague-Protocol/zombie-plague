import { describe, expect, it } from 'vitest';
import { createGame, step } from '../../core/state';
import { CHAPTERS } from '../../core/config';
import type { Vec2 } from '../../core/types';
import { botInput } from './bot';

const DT = 1 / 30;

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
  }, 240_000); // (slow when the whole suite runs at once)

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
  }, 240_000);
});
