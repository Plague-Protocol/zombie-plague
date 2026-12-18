// Games played with no connection go up later, in order (web/src/main.ts sendGames). The server puts its own last
// selves into a night before checking it, so a night played before the one ahead of it was sent only checks if the
// device worked out the same last selves the server will have by then (web/src/net/selves.ts).
import { describe, expect, it } from 'vitest';
import { createGame, step, type GameState } from '../../core/state.ts';
import { content as currentContent, selfSlot } from '../../core/content.ts';
import { quantize, Recorder, STEP, type NightLog } from '../../core/replay.ts';
import type { Husk } from '../../core/types.ts';
import { applyEnds, endOf } from '../../web/src/net/selves.ts';
import type { Claim } from '../src/runs.ts';
import { makeServer, wallet } from './helpers.ts';

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

/** A night stood through until it ends, from the last self given: its claim and where it ended. */
function idle(seed: number, husk: Husk | null): { claim: Claim; end: GameState } {
  const g = createGame(seed, undefined, { husk });
  const rec = new Recorder(seed, currentContent().version);
  rec.begin(0, husk);
  const input = quantize({ dx: 0, dy: 0 });
  for (let i = 0; i < 20 * 60 * 60 && g.phase === 'playing'; i++) { step(g, input, STEP); rec.step(input); }
  if (g.phase === 'playing') throw new Error('the night did not end');
  const replay = JSON.parse(JSON.stringify(rec.log())) as NightLog;
  return { claim: { seed, chapter: 0, outcome: g.phase === 'won' ? 'won' : 'lost', lossReason: g.lossReason, secondsLeft: g.remaining, replay }, end: g };
}

describe('games played offline, sent later', () => {
  it('a second night played before the first was sent checks, from the last self the device worked out', async () => {
    const s = await makeServer();
    const w = wallet();
    const { body } = await w.signIn(s.app);
    const slot = selfSlot(undefined, 0);

    // offline: night one is lost (you are left waiting where it ended), and nothing reaches the server
    const mirror = new Map<number, Husk | null>();
    const one = idle(101, null);
    expect(one.end.phase).toBe('lost');
    applyEnds(mirror, [endOf(one.end)], (ch) => selfSlot(undefined, ch));
    expect(mirror.get(slot)).not.toBeNull();
    // still offline: night two starts with that last self in the street
    const two = idle(202, mirror.get(slot) ?? null);

    // back online: they go up oldest first, and both check
    const send = (c: Claim) => s.app.inject({ method: 'POST', url: '/runs', headers: bearer(body.token), payload: { result: c } });
    const self = async () => ((await s.app.inject({ method: 'GET', url: `/last-self?chapter=${slot}`, headers: bearer(body.token) })).json() as { husk: Husk | null }).husk;
    const r1 = (await send(one.claim)).json() as { replayOk: boolean; reason?: string };
    expect(r1).toMatchObject({ replayOk: true });
    // what the server will put into night two before checking it: exactly the last self night two was played with
    expect(await self()).toEqual(mirror.get(slot));
    const r2 = (await send(two.claim)).json() as { replayOk: boolean; reason?: string };
    expect(r2).toMatchObject({ replayOk: true });

    // and the device's last self is the server's
    applyEnds(mirror, [endOf(two.end)], (ch) => selfSlot(undefined, ch));
    expect(await self()).toEqual(mirror.get(slot));
  });
});
