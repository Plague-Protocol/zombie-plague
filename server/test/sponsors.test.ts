// Sponsors' prize pools: boxes found in checked nights draw prizes from the pool (never past it, nor past a player's day),
// a ladder is paid to the top of its board once, and only an admin makes and changes them.
import { describe, expect, it } from 'vitest';
import { makeServer, wallet } from './helpers.ts';
import { registerAdmin } from '../src/admin.ts';
import { Hub } from '../src/rooms.ts';
import { MemoryStore, type NewSponsorPool } from '../src/store.ts';
import { drawPrize, liveSponsor, payBoxes, settleLadder, sponsorRefusal } from '../src/sponsors.ts';
import { nightOf } from '../src/content.ts';
import type { NightLog, RunStats } from '../../core/replay.ts';

const now = new Date('2026-12-13T12:00:00Z');
const boxPool = (o: Partial<NewSponsorPool> = {}): NewSponsorPool => ({
  sponsor: 'Mama Put', title: 'Find the boxes', url: null, symbol: 'USDT', totalCents: 1000, mode: 'boxes', boxes: 2, minCents: 10, maxCents: 50, dailyCapCents: 0,
  board: 'week', shares: [], startsAt: new Date(now.getTime() - 3600_000), endsAt: new Date(now.getTime() + 86400_000), ...o,
});
const log = (sponsor: number | undefined, chapters = 1) => ({ v: 1, content: 1, night: 1, chapters: Array.from({ length: chapters }, () => ({ husk: null, runs: [], commands: [] })), ...(sponsor ? { sponsor } : {}) }) as NightLog;
const stats = (boxes: number) => ({ cleared: 0, kills: 0, bites: 0, shots: 0, hits: 0, rescues: 0, optional: 0, doses: 0, lostEscorts: 0, husks: 0, boxes }) as RunStats;

describe('sponsor pools', () => {
  it('a box draws a prize within the range, once per box of a run', async () => {
    const st = new MemoryStore();
    const a = await st.upsertAccount('0x1111111111111111111111111111111111111111');
    await st.addSponsorPool(boxPool());
    const won = await payBoxes(st, a.id, 'run1', log(2), stats(2), now);
    expect(won).toHaveLength(2);
    for (const w of won) { expect(w.cents).toBeGreaterThanOrEqual(10); expect(w.cents).toBeLessThanOrEqual(50); expect(w.symbol).toBe('USDT'); }
    expect(await payBoxes(st, a.id, 'run1', log(2), stats(2), now)).toEqual([]); // the same run again: nothing more
    expect((await st.sponsorBalance(a.id))[0]!.cents).toBe(won.reduce((x, w) => x + w.cents, 0));
  });

  it('never more boxes than the night held, nor a count no pool used, nor past the pool or the day', async () => {
    const st = new MemoryStore();
    const a = await st.upsertAccount('0x2222222222222222222222222222222222222222');
    await st.addSponsorPool(boxPool({ totalCents: 60, minCents: 25, maxCents: 25, dailyCapCents: 0 }));
    expect(await payBoxes(st, a.id, 'r0', log(3), stats(3), now)).toEqual([]); // no pool puts 3 boxes in a night
    expect((await payBoxes(st, a.id, 'r1', log(2), stats(9), now)).length).toBe(2); // two at most, in one chapter
    const last = await payBoxes(st, a.id, 'r2', log(2), stats(2), now);
    expect(last.map((w) => w.cents)).toEqual([10]); // what was left
    expect(await payBoxes(st, a.id, 'r3', log(2), stats(2), now)).toEqual([]); // spent
    // the store stamps each prize with its own clock: held to the test's day, or the day's cap counts against the real date
    let clock = now;
    const st2 = new MemoryStore(), b = await st2.upsertAccount('0x3333333333333333333333333333333333333333');
    st2.now = () => clock;
    await st2.addSponsorPool(boxPool({ minCents: 30, maxCents: 30, dailyCapCents: 50 }));
    expect((await payBoxes(st2, b.id, 'r1', log(2), stats(2), now)).map((w) => w.cents)).toEqual([30, 20]);
    expect(await payBoxes(st2, b.id, 'r2', log(2), stats(2), now)).toEqual([]);
    clock = new Date(now.getTime() + 86400_000);
    expect((await payBoxes(st2, b.id, 'r3', log(2), stats(1), clock)).map((w) => w.cents)).toEqual([30]); // a new day
  });

  it('an ended pool pays for a few hours more, then not', async () => {
    const st = new MemoryStore(), a = await st.upsertAccount('0x4444444444444444444444444444444444444444');
    await st.addSponsorPool(boxPool({ endsAt: new Date(now.getTime() - 3600_000) }));
    expect(await liveSponsor(st, now)).toBeNull();
    expect(await payBoxes(st, a.id, 'r1', log(2), stats(1), now)).toHaveLength(1);
    expect(await payBoxes(st, a.id, 'r2', log(2), stats(1), new Date(now.getTime() + 5 * 3600_000))).toEqual([]);
  });

  it('tells tonight’s nights how many boxes, and refuses a count the game never places', async () => {
    const st = new MemoryStore();
    expect(await liveSponsor(st, now)).toBeNull();
    const p = await st.addSponsorPool(boxPool());
    expect(await liveSponsor(st, now)).toEqual({ id: p.id, name: 'Mama Put', boxes: 2, symbol: 'USDT' });
    expect(sponsorRefusal(log(2))).toBeNull();
    expect(sponsorRefusal({ ...log(2), sponsor: 4 })).toMatch(/not a night log/);
    expect(sponsorRefusal({ ...log(2), sponsor: 1.5 })).toMatch(/not a night log/);
    expect(drawPrize({ minCents: 5, maxCents: 5 })).toBe(5);
  });

  it('a ladder pays the top of its board by share, once', async () => {
    const st = new MemoryStore();
    const ids = [];
    for (const [i, score] of [500, 900, 700].entries()) {
      const a = await st.upsertAccount(`0x${String(i + 5).repeat(40)}`);
      ids.push(a.id);
      await st.addRun({ accountId: a.id, night: nightOf(now), content: 1, chapter: 0, outcome: 'lost', lossReason: 'time', secondsLeft: 0, kills: 0, hash: 'h', replayOk: true, score, stats: null, log: Buffer.from('') });
    }
    const p = await st.addSponsorPool(boxPool({ mode: 'ladder', boxes: 0, totalCents: 1000, shares: [50, 30], board: 'night', endsAt: new Date(now.getTime() + 60_000) }));
    const paid = await settleLadder(st, p, new Date(now.getTime() + 120_000));
    expect(paid.map((x) => x.cents)).toEqual([500, 300]);
    expect((await st.sponsorBalance(ids[1]!))[0]!.cents).toBe(500);
    expect((await st.sponsorBalance(ids[2]!))[0]!.cents).toBe(300);
    const again = (await st.sponsorPools({ limit: 5 }))[0]!;
    expect(await settleLadder(st, again)).toEqual([]);
    expect(await st.sponsorOwed()).toEqual([{ symbol: 'USDT', cents: 800, players: 2 }]);
  });
});

describe('sponsor pools on the admin page', () => {
  async function world() {
    const s = await makeServer();
    const boss = wallet(), player = wallet();
    registerAdmin(s.app, { store: s.store, auth: s.auth, hub: new Hub({ contentVersion: () => 1 }), chains: {}, admins: [boss.account.address.toLowerCase()], startedAt: Date.now(), db: 'memory', content: () => 1 });
    const bt = (await boss.signIn(s.app)).body.token, pt = (await player.signIn(s.app)).body.token;
    const as = (t: string) => (method: 'GET' | 'POST', url: string, payload?: unknown) => s.app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${t}` } });
    return { s, admin: as(bt), me: as(pt) };
  }
  const body = { sponsor: 'Mama Put', title: 'Boxes all week', symbol: 'USDT', totalCents: 5000, mode: 'boxes', boxes: 2, minCents: 5, maxCents: 100, dailyCapCents: 200, endsAt: new Date(Date.now() + 7 * 86400_000).toISOString() };

  it('only an admin makes one; it shows on tonight’s night and the public list', async () => {
    const w = await world();
    expect((await w.me('POST', '/admin/sponsors', body)).statusCode).toBe(403);
    const r = await w.admin('POST', '/admin/sponsors', body);
    expect(r.statusCode).toBe(200);
    expect((await w.s.app.inject({ method: 'GET', url: '/night/today' })).json().sponsor).toMatchObject({ name: 'Mama Put', boxes: 2, symbol: 'USDT' });
    expect((await w.s.app.inject({ method: 'GET', url: '/sponsors' })).json()[0]).toMatchObject({ sponsor: 'Mama Put', totalCents: 5000, paidCents: 0, live: true });
    const list = (await w.admin('GET', '/admin/sponsors')).json();
    expect(list.pools).toHaveLength(1);
    expect(list.live.name).toBe('Mama Put');
  });

  it('refuses one that cannot work, and a ladder paid before it ends', async () => {
    const w = await world();
    expect((await w.admin('POST', '/admin/sponsors', { ...body, boxes: 0 })).json().error).toMatch(/1 to 3 boxes/);
    expect((await w.admin('POST', '/admin/sponsors', { ...body, minCents: 50, maxCents: 10 })).json().error).toMatch(/smallest/);
    expect((await w.admin('POST', '/admin/sponsors', { ...body, maxCents: 9000 })).json().error).toMatch(/whole pool/);
    expect((await w.admin('POST', '/admin/sponsors', { ...body, mode: 'ladder', shares: [] })).json().error).toMatch(/share/);
    expect((await w.admin('POST', '/admin/sponsors', { ...body, mode: 'ladder', shares: [60, 50] })).json().error).toMatch(/100%/);
    const lad = (await w.admin('POST', '/admin/sponsors', { ...body, mode: 'ladder', board: 'week', shares: [60, 40] })).json();
    expect(lad.boxes).toBe(0);
    expect((await w.admin('POST', `/admin/sponsors/${lad.id}/settle`)).json().error).toMatch(/not ended/);
    expect((await w.admin('POST', `/admin/sponsors/${lad.id}/end`)).json().ended).toBe(true);
    expect((await w.admin('POST', `/admin/sponsors/${lad.id}/settle`)).statusCode).toBe(200);
    expect((await w.admin('POST', `/admin/sponsors/${lad.id}/settle`)).statusCode).toBe(409);
  });

  it('changes one, never below what it has paid', async () => {
    const w = await world();
    const p = (await w.admin('POST', '/admin/sponsors', body)).json();
    const a = await w.s.store.upsertAccount('0x9999999999999999999999999999999999999999');
    await w.s.store.awardSponsor({ poolId: p.id, accountId: a.id, want: 300, kind: 'box', ref: 'x' });
    expect((await w.admin('POST', `/admin/sponsors/${p.id}`, { totalCents: 200 })).json().error).toMatch(/already paid/);
    expect((await w.admin('POST', `/admin/sponsors/${p.id}`, { totalCents: 8000, title: 'More boxes' })).json()).toMatchObject({ totalCents: 8000, title: 'More boxes', paidCents: 300 });
  });
});
