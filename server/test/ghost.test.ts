// Ghosts: a checked run's route, written down as it is checked, to race on the same night.
import { describe, expect, it } from 'vitest';
import { ghostPoints, GHOST_EVERY, replayChapters, STEP, type GhostTrack } from '../../core/replay.ts';
import { nightOf } from '../src/content.ts';
import { idleNight, makeServer, wallet } from './helpers.ts';

describe('ghosts', () => {
  it('a checked run has a ghost: its route, four times a second, ending where the replay ended', async () => {
    const t = new Date('2026-12-10T12:00:00Z');
    const s = await makeServer({ now: () => t });
    const me = await wallet().signIn(s.app);
    const claim = idleNight(nightOf(t));
    const up = await s.app.inject({ method: 'POST', url: '/runs', headers: { authorization: `Bearer ${me.body.token}` }, payload: { result: claim } });
    const run = up.json() as { replayOk: boolean; id: string };
    expect(run.replayOk).toBe(true);
    expect(run.id).toMatch(/^[0-9a-f-]{36}$/);

    // anyone may look (no sign-in): whose it is, how it went, and the route
    const meta = (await s.app.inject({ method: 'GET', url: `/ghost/${run.id}?meta=1` })).json();
    expect(meta).toMatchObject({ run: run.id, night: nightOf(t), tonight: true });
    expect(meta.track).toBeUndefined();
    const g = (await s.app.inject({ method: 'GET', url: `/ghost/${run.id}` })).json() as { track: GhostTrack };
    const ch = g.track.chapters[0]!;
    const steps = claim.replay.chapters[0]!.runs.reduce((n, v, i) => (i % 4 === 0 ? n + v : n), 0);
    const pts = ghostPoints(ch.pts);
    expect(pts.length).toBe(Math.floor(steps / GHOST_EVERY) + 1);
    expect(ch.end).toBe('lost');
    const final = replayChapters(claim.replay).final.player.pos;
    const last = pts[pts.length - 1]!;
    expect(Math.hypot(last.x - final.x, last.y - final.y)).toBeLessThan(0.5 + 5.5 * GHOST_EVERY * STEP); // within a quarter second's walk

    // tonight's board points at it, so it can be raced from there
    const board = (await s.app.inject({ method: 'GET', url: '/leaderboard?board=night' })).json();
    expect(board.rows[0].detail.run).toBe(run.id);
  }, 60_000);

  it('no ghost for a run that is not there, or a bad id', async () => {
    const s = await makeServer();
    expect((await s.app.inject({ method: 'GET', url: '/ghost/00000000-0000-0000-0000-000000000000' })).statusCode).toBe(404);
    expect((await s.app.inject({ method: 'GET', url: '/ghost/nope' })).statusCode).toBe(400);
  });
});
