// The admin page's players: finding one, their record, and taking ZP back that was granted by mistake.
import { describe, expect, it } from 'vitest';
import { makeServer, wallet } from './helpers.ts';
import { registerAdmin } from '../src/admin.ts';
import { Hub } from '../src/rooms.ts';

async function world() {
  const s = await makeServer();
  const boss = wallet(), player = wallet();
  registerAdmin(s.app, { store: s.store, auth: s.auth, hub: new Hub({ contentVersion: () => 1 }), chains: {}, admins: [boss.account.address.toLowerCase()], startedAt: Date.now(), db: 'memory', content: () => 1 });
  const bt = (await boss.signIn(s.app)).body.token, p = (await player.signIn(s.app)).body;
  const as = (t: string | null) => (method: 'GET' | 'POST', url: string, payload?: unknown) => s.app.inject({ method, url, payload: payload as never, headers: t ? { authorization: `Bearer ${t}` } : {} });
  await s.store.setName(p.account.id, 'Kunle');
  return { s, admin: as(bt), me: as(p.token), id: p.account.id as string, address: player.account.address.toLowerCase() };
}

describe('admin players', () => {
  it('finds a player by part of a name or the start of an address, and only for an admin', async () => {
    const w = await world();
    expect((await w.me('GET', '/admin/players?q=kun')).statusCode).toBe(403);
    expect((await w.admin('GET', '/admin/players?q=kun')).json().map((a: { id: string }) => a.id)).toEqual([w.id]);
    expect((await w.admin('GET', `/admin/players?q=${w.address.slice(0, 8)}`)).json()[0].id).toBe(w.id);
    expect((await w.admin('GET', '/admin/players?q=nobody')).json()).toEqual([]);
    expect((await w.admin('GET', '/admin/players')).json().length).toBe(2); // empty: the newest
  });

  it("shows a player's record, and a grant taken back never goes below nothing", async () => {
    const w = await world();
    expect((await w.admin('POST', '/admin/grant', { to: 'kunle', amount: 500, note: 'tester' })).json().balance).toBe(500);
    const back = await w.admin('POST', '/admin/grant', { to: 'kunle', amount: -200, note: 'too much' });
    expect(back.json().balance).toBe(300);
    expect((await w.admin('POST', '/admin/grant', { to: 'kunle', amount: -1000, note: 'all of it' })).statusCode).toBe(409);
    expect((await w.admin('POST', '/admin/grant', { to: 'kunle', amount: 0, note: 'nothing' })).statusCode).toBe(400);
    const r = (await w.admin('GET', `/admin/players/${w.id}`)).json();
    expect(r).toMatchObject({ name: 'Kunle', cash: 300, okRuns: 0, failed7d: 0, cities: [], verification: null, runs: [] });
    expect(r.ledger.map((x: { delta: number; reason: string }) => [x.delta, x.reason])).toEqual([[-200, 'revoke'], [500, 'grant']]);
    expect((await w.admin('GET', '/admin/players/nope')).statusCode).toBe(404);
    expect((await w.me('GET', `/admin/players/${w.id}`)).statusCode).toBe(403);
  });
});
