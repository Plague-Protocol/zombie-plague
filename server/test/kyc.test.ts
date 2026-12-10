// Identity checks with Didit: starting one, its signed webhooks, duplicates, and an admin's call on a held one.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Auth, makeSignatureChecker } from '../src/auth.ts';
import { ContentRegistry } from '../src/content.ts';
import { buildApp } from '../src/http.ts';
import { registerAdmin } from '../src/admin.ts';
import { Hub } from '../src/rooms.ts';
import { canonical, httpDidit, isVerified, outcomeOf, webhookSigned, type Didit } from '../src/kyc.ts';
import { MemoryStore } from '../src/store.ts';
import { CONTENT_DIR, SECRET, wallet } from './helpers.ts';

const HOOK_SECRET = 'the-webhook-secret';
const NOW = new Date('2026-12-10T12:00:00Z');
const nowS = Math.floor(NOW.getTime() / 1000);

async function server(on = true) {
  const store = new MemoryStore();
  const made: string[] = [];
  let n = 0, open: string | null = null; // Didit hands back the unfinished session for the same player
  const didit: Didit = {
    async createSession(vendorData) {
      made.push(vendorData);
      if (!open) open = `sess-${++n}`;
      return { sessionId: open, url: `https://verify.didit.me/session/${open}` };
    },
  };
  const app = await buildApp({
    store, auth: new Auth(SECRET, makeSignatureChecker()), content: ContentRegistry.fromDir(CONTENT_DIR), origins: [], now: () => NOW,
    ...(on ? { kyc: { didit, config: { webhookSecret: HOOK_SECRET } } } : {}),
  });
  const boss = wallet();
  registerAdmin(app, { store, auth: new Auth(SECRET, makeSignatureChecker()), hub: new Hub({ contentVersion: () => 1 }), chains: {}, admins: [boss.account.address.toLowerCase()], startedAt: Date.now(), db: 'memory', content: () => 1 });
  const me = await wallet().signIn(app);
  const bossToken = (await boss.signIn(app)).body.token;
  return {
    app, store, made, id: me.body.account.id,
    auth: { authorization: `Bearer ${me.body.token}` }, boss: { authorization: `Bearer ${bossToken}` },
    /** Didit closed the session (expired, declined for good...): the next start gets a new one. */
    finish() { open = null; },
  };
}
type S = Awaited<ReturnType<typeof server>>;

/** A webhook as Didit sends it: the raw JSON, X-Signature over its bytes, X-Timestamp now. */
function send(app: S['app'], body: object, o: { secret?: string; ts?: number; v2Only?: boolean } = {}) {
  const raw = JSON.stringify(body);
  const sig = createHmac('sha256', o.secret ?? HOOK_SECRET).update(o.v2Only ? canonical(body) : raw).digest('hex');
  return app.inject({
    method: 'POST', url: '/hooks/didit', payload: raw,
    headers: { 'content-type': 'application/json', 'x-timestamp': String(o.ts ?? nowS), [o.v2Only ? 'x-signature-v2' : 'x-signature']: sig },
  });
}
const event = (s: S, status: string, o: { session?: string; at?: number; decision?: object } = {}) => ({
  event_id: `ev-${Math.random()}`, webhook_type: 'status.updated', timestamp: nowS, created_at: o.at ?? nowS,
  session_id: o.session ?? 'sess-1', status, vendor_data: s.id, ...(o.decision ? { decision: o.decision } : {}),
});
const start = (s: S) => s.app.inject({ method: 'POST', url: '/verify/start', headers: s.auth });
const status = async (s: S) => (await s.store.verification(s.id))?.status;

describe('identity checks (Didit)', () => {
  it('starts a check with only the account id sent to Didit, and the same open session comes back', async () => {
    const s = await server();
    const r = await start(s);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ url: 'https://verify.didit.me/session/sess-1' });
    expect(s.made).toEqual([s.id]);
    expect((await s.app.inject({ method: 'GET', url: '/verify', headers: s.auth })).json()).toMatchObject({ on: true, status: 'started' });
    expect((await start(s)).json().url).toMatch(/sess-1$/);
    expect((await s.store.verification(s.id))?.sessionId).toBe('sess-1');
  });

  it('needs a signed-in player, and says when checks are off', async () => {
    const s = await server(false);
    expect((await s.app.inject({ method: 'POST', url: '/verify/start' })).statusCode).toBe(401);
    expect((await start(s)).statusCode).toBe(503);
    expect((await s.app.inject({ method: 'GET', url: '/verify', headers: s.auth })).json()).toMatchObject({ on: false, status: 'none' });
    expect((await send(s.app, event(s, 'Approved'))).statusCode).toBe(503);
  });

  it('an approval verifies the account, and /me says so; nothing more to start', async () => {
    const s = await server();
    await start(s);
    await send(s.app, event(s, 'In Progress', { at: nowS + 10 }));
    expect(await status(s)).toBe('started');
    await send(s.app, event(s, 'In Review', { at: nowS + 20 }));
    expect(await status(s)).toBe('pending');
    expect((await start(s)).statusCode).toBe(409);
    await send(s.app, event(s, 'Approved', { at: nowS + 30, decision: { id_verifications: [{ status: 'Approved', warnings: [] }] } }));
    expect(await isVerified(s.store, s.id)).toBe(true);
    expect((await s.app.inject({ method: 'GET', url: '/me', headers: s.auth })).json().verification).toBe('verified');
    expect((await start(s)).json()).toEqual({ error: 'verified' });
  });

  it('an approval with the face of someone already verified is not a verification', async () => {
    const s = await server();
    await start(s);
    await send(s.app, event(s, 'Approved', { at: nowS + 30, decision: { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: 'x' } }] }] } }));
    expect(await status(s)).toBe('rejected');
    const r = await start(s);
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: 'rejected', labels: ['DUPLICATED_FACE'] });
  });

  it('a possible duplicate is held for an admin, whose call stands', async () => {
    const s = await server();
    await start(s);
    await send(s.app, event(s, 'Approved', { at: nowS + 30, decision: { face_matches: [{ warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] }] } }));
    expect(await status(s)).toBe('pending');
    expect((await s.app.inject({ method: 'POST', url: `/admin/verifications/${s.id}`, headers: s.auth, payload: { status: 'verified' } })).statusCode).toBe(403);
    expect((await s.app.inject({ method: 'POST', url: `/admin/verifications/${s.id}`, headers: s.boss, payload: { status: 'verified' } })).statusCode).toBe(200);
    expect(await isVerified(s.store, s.id)).toBe(true);
    const list = (await s.app.inject({ method: 'GET', url: '/admin/verifications', headers: s.boss })).json();
    expect(list[0]).toMatchObject({ accountId: s.id, status: 'verified', sessionId: 'sess-1' });
    // the original event again, late: the admin's call stands
    await send(s.app, event(s, 'Approved', { at: nowS + 30, decision: { face_matches: [{ warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] }] } }));
    expect(await status(s)).toBe('verified');
  });

  it('declined or abandoned: may try again in a new session, and the old one no longer counts', async () => {
    const s = await server();
    await start(s);
    await send(s.app, event(s, 'Declined', { at: nowS + 30, decision: { id_verifications: [{ status: 'Declined', warnings: [{ risk: 'DOCUMENT_BLURRY' }] }] } }));
    expect((await s.app.inject({ method: 'GET', url: '/verify', headers: s.auth })).json()).toMatchObject({ status: 'retry', labels: ['DOCUMENT_BLURRY'] });
    s.finish();
    expect((await start(s)).json().url).toMatch(/sess-2$/);
    // a late word about the first session changes nothing
    expect((await send(s.app, event(s, 'Approved', { session: 'sess-1', at: nowS + 40 }))).json()).toMatchObject({ ignored: true });
    expect(await status(s)).toBe('started');
    await send(s.app, event(s, 'Approved', { session: 'sess-2', at: nowS + 50 }));
    expect(await isVerified(s.store, s.id)).toBe(true);
  });

  it('refuses a webhook not signed with the secret, changed on the way, or too old', async () => {
    const s = await server();
    await start(s);
    expect((await send(s.app, event(s, 'Approved'), { secret: 'someone-else' })).statusCode).toBe(401);
    const body = event(s, 'Declined'), raw = JSON.stringify(body);
    const sig = createHmac('sha256', HOOK_SECRET).update(raw).digest('hex');
    const forged = await s.app.inject({ method: 'POST', url: '/hooks/didit', payload: raw.replace('Declined', 'Approved'), headers: { 'content-type': 'application/json', 'x-timestamp': String(nowS), 'x-signature': sig } });
    expect(forged.statusCode).toBe(401);
    expect((await send(s.app, event(s, 'Approved'), { ts: nowS - 301 })).statusCode).toBe(401);
    expect(await status(s)).toBe('started');
    // the canonical-JSON signature will do as well
    expect((await send(s.app, event(s, 'Approved', { at: nowS + 5 }), { v2Only: true })).statusCode).toBe(200);
    expect(await isVerified(s.store, s.id)).toBe(true);
  });

  it('ignores a session for an account that never started one', async () => {
    const s = await server();
    expect((await send(s.app, event(s, 'Approved'))).json()).toMatchObject({ ignored: true });
    expect((await send(s.app, { ...event(s, 'Approved'), vendor_data: 'not-an-account' })).json()).toMatchObject({ ignored: true });
    expect(await s.store.verification(s.id)).toBeNull();
  });

  it('reads the outcome of each status', () => {
    const o = (status: string, decision?: object) => outcomeOf({ status, ...(decision ? { decision } : {}) } as never);
    expect(o('Not Started')?.status).toBe('started');
    expect(o('Resubmitted')?.status).toBe('started');
    expect(o('Expired')).toEqual({ status: 'retry', labels: ['EXPIRED'] });
    expect(o('Kyc Expired')).toEqual({ status: 'retry', labels: ['DOCUMENT_EXPIRED'] });
    expect(o('Declined', { aml: { warnings: [{ risk: 'FACE_IN_BLOCKLIST' }] } })?.status).toBe('rejected');
    expect(o('Something New')).toBeNull();
  });

  it('asks Didit for a session the way its API wants', async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, headers: init.headers as Record<string, string>, body: init.body as string };
      return new Response(JSON.stringify({ session_id: 's1', url: 'https://verify.didit.me/session/abc', status: 'Not Started' }), { status: 201 });
    }) as unknown as typeof fetch;
    const api = httpDidit({ apiKey: 'key', workflowId: 'wf', baseUrl: 'https://verification.didit.test', callback: 'https://zplague.xyz/?verified=1' }, fake);
    expect(await api.createSession('acc-1')).toEqual({ sessionId: 's1', url: 'https://verify.didit.me/session/abc' });
    const x = seen!;
    expect(x.url).toBe('https://verification.didit.test/v3/session/');
    expect(x.headers['x-api-key']).toBe('key');
    expect(JSON.parse(x.body)).toEqual({ workflow_id: 'wf', vendor_data: 'acc-1', callback: 'https://zplague.xyz/?verified=1' });
    expect(webhookSigned('s', Buffer.from('{}'), {}, nowS)).toBe(false);
    expect(canonical({ b: 1, a: { d: 'é', c: [2, 1] } })).toBe('{"a":{"c":[2,1],"d":"é"},"b":1}');
  });
});
