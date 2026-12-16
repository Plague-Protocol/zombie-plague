import { describe, expect, it } from 'vitest';
import { idleNight, makeServer, wallet } from './helpers.ts';
import { REFERRAL } from '../../core/armoury.ts';
import { afterGame } from '../src/referrals.ts';

describe('referrals', () => {
  it('a challenge link brings a new player in; after their third checked game both are paid, once', async () => {
    const s = await makeServer();
    const a = await wallet().signIn(s.app), b = await wallet().signIn(s.app);
    const authA = { authorization: `Bearer ${a.body.token}` }, authB = { authorization: `Bearer ${b.body.token}` };
    const run = (auth: Record<string, string>, seed: number, race?: string) => s.app.inject({ method: 'POST', url: '/runs', headers: auth, payload: { result: idleNight(seed), ...(race ? { race } : {}) } });
    const mine = (await run(authA, 11)).json() as { id: string };
    expect(mine.id).toBeTruthy();
    // who sent it, before signing in
    expect((await s.app.inject({ method: 'GET', url: `/referral/who?ref=${mine.id}` })).json()).toMatchObject({ reward: REFERRAL.reward, welcome: REFERRAL.welcome });
    // not your own link; then the friend claims it, once
    expect((await s.app.inject({ method: 'POST', url: '/referral/claim', headers: authA, payload: { ref: mine.id } })).statusCode).toBe(409);
    expect((await s.app.inject({ method: 'POST', url: '/referral/claim', headers: authB, payload: { ref: mine.id } })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'POST', url: '/referral/claim', headers: authB, payload: { ref: a.body.account.id } })).statusCode).toBe(409);
    // the friend's games: nothing until the third
    for (let i = 1; i < REFERRAL.games; i++) expect((await run(authB, 20 + i)).json().referral).toBeUndefined();
    expect((await run(authB, 30)).json().referral).toEqual({ welcome: REFERRAL.welcome });
    expect((await run(authB, 31)).json().referral).toBeUndefined();
    const ledger = async (id: string) => (await s.store.ledgerOf(id, 50)).map((x) => [x.reason, x.delta]);
    expect(await ledger(a.body.account.id)).toContainEqual(['referral', REFERRAL.reward]);
    expect(await ledger(b.body.account.id)).toContainEqual(['welcome', REFERRAL.welcome]);
    const card = (await s.app.inject({ method: 'GET', url: '/referrals', headers: authA })).json();
    expect(card).toMatchObject({ joined: 1, qualified: 1, earned: REFERRAL.reward, monthLeft: REFERRAL.perMonth - 1 });
    expect(card.friends[0]).toMatchObject({ games: REFERRAL.games, paid: true, rewarded: true });
    // beating the referrer's ghost: a bonus for both, once
    expect(await afterGame(s.store, b.body.account.id, 999999, mine.id, new Date())).toEqual({ beat: REFERRAL.beat });
    expect(await afterGame(s.store, b.body.account.id, 999999, mine.id, new Date())).toEqual({});
    expect(await ledger(a.body.account.id)).toContainEqual(['beatghost', REFERRAL.beat]);
  }, 60_000);
});
