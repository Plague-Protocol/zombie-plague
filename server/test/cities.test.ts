// The cities an account has got out of: kept on the account, in order, so a new phone opens the same ones.
import { describe, expect, it } from 'vitest';
import { makeServer, wallet } from './helpers.ts';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('cities on the account', () => {
  it('keeps the cities got out of, opening each in order only', async () => {
    const s = await makeServer();
    const { token, account } = (await wallet().signIn(s.app)).body;
    const get = async () => (await s.app.inject({ method: 'GET', url: '/cities', headers: bearer(token) })).json() as { done: string[] };
    const post = (city: string) => s.app.inject({ method: 'POST', url: '/cities', headers: bearer(token), payload: { city } });
    expect((await s.app.inject({ method: 'GET', url: '/cities' })).statusCode).toBe(401);
    expect((await get()).done).toEqual([]);
    expect((await post('redwater')).statusCode).toBe(409); // Port Halden first
    expect((await post('atlantis')).statusCode).toBe(400);
    expect((await post('halden')).json()).toEqual({ done: ['halden'] });
    expect((await post('halden')).statusCode).toBe(200); // again: nothing changes
    expect((await post('kessington')).statusCode).toBe(409); // Redwater before it
    expect((await post('redwater')).json()).toEqual({ done: ['halden', 'redwater'] });
    expect((await get()).done).toEqual(['halden', 'redwater']);
    // another account has its own
    const other = (await wallet().signIn(s.app)).body.token;
    expect(((await s.app.inject({ method: 'GET', url: '/cities', headers: bearer(other) })).json() as { done: string[] }).done).toEqual([]);
    expect(await s.store.citiesDone(account.id)).toEqual(['halden', 'redwater']);
  });

  it('the store keeps each city once', async () => {
    const s = await makeServer();
    const { account } = (await wallet().signIn(s.app)).body;
    expect(await s.store.addCityDone(account.id, 'halden')).toBe(true);
    expect(await s.store.addCityDone(account.id, 'halden')).toBe(false);
  });
});
